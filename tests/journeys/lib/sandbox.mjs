// Loaded before the desktop server of a journey (`node --import tsx --import <this file> server/index.ts`), when
// JOURNEY_SANDBOX=1. It changes nothing of the server's code; it only replaces, in that process:
//   - the clock: Date starts at JOURNEY_CLOCK (an ISO date) and runs on from there;
//   - fetch: an address on this machine goes through; any other is answered from the rules file JOURNEY_REPLAY
//     (see replay.mjs), else refused as if the network were down, and written to the log;
//   - the precise-clock check (NTP over UDP): answered here with the sandbox's own time (JOURNEY_NTP=offline: no
//     answer), so nothing leaves the machine;
//   - the limit of API calls a minute: emptied every second (a run opens hundreds of pages);
//   - the local solvers: a program named journeys-fake-astap or journeys-fake-solve-field is not started; it answers
//     its version, and a solve writes the WCS file JOURNEY_FAKE_WCS next to the picture, as the real ones do;
//   - the random ids (crypto.randomUUID, which the uuid package also calls): counted from 1, so a seed gives its records
//     the same ids on every run, and a board can name a row by its record;
//   - with JOURNEY_TIMER_SCALE (0.01): the server's waits of a second or more are that much shorter, so that what
//     takes minutes (following an astrometry.net solve until it gives up) takes seconds.
import childProcess from 'node:child_process';
import nodeCrypto from 'node:crypto';
import dgram from 'node:dgram';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import util from 'node:util';
import { loadReplay } from './replay.mjs';

/** True for the path of a fake solver (lib/sandbox.mjs answers it). */
export const isFakeSolver = (cmd) =>
  /^journeys-fake-(astap|solve-field)(\.exe)?$/i.test(path.basename(String(cmd)));

/**
 * What a fake solver answers to `args`: its version (ASTAP run with no argument, solve-field --version), or a solve:
 * the WCS file `wcs` copied as input.wcs next to the picture (ASTAP: after -f; solve-field: the first argument).
 */
export function fakeSolverAnswer(cmd, args, wcs) {
  const astap = /astap/i.test(path.basename(String(cmd)));
  if (!astap && args.includes('--version')) return { stdout: '0.97 (journeys)\n', stderr: '' };
  const picture = astap ? args[args.indexOf('-f') + 1] : args[0];
  if (!args.length || !picture) return { stdout: 'ASTAP (journeys) 2025.01\n', stderr: '' };
  if (!wcs) throw new Error('JOURNEY_FAKE_WCS is not set: the fake solver has no answer');
  fs.copyFileSync(wcs, path.join(path.dirname(picture), 'input.wcs'));
  return { stdout: 'Solution found (journeys)\n', stderr: '' };
}

/** `execFile` that answers a fake solver itself and passes anything else to `real`. */
export function sandboxExecFile(real, wcs) {
  function execFile(cmd, ...rest) {
    if (!isFakeSolver(cmd)) return real.call(this, cmd, ...rest);
    const args = Array.isArray(rest[0]) ? rest[0] : [];
    const callback = rest.find((r) => typeof r === 'function');
    const child = new EventEmitter();
    setImmediate(() => {
      try {
        const { stdout, stderr } = fakeSolverAnswer(cmd, args, wcs);
        callback?.(null, stdout, stderr);
        child.emit('exit', 0);
      } catch (err) {
        callback?.(err, '', String(err.message));
        child.emit('exit', 1);
      }
    });
    return child;
  }
  execFile[util.promisify.custom] = (cmd, args = [], opts) =>
    isFakeSolver(cmd)
      ? new Promise((resolve, reject) => {
          try {
            resolve(fakeSolverAnswer(cmd, args, wcs));
          } catch (err) {
            reject(err);
          }
        })
      : real[util.promisify.custom](cmd, args, opts);
  return execFile;
}

/** A function giving ids in the shape of a random UUID (version 4), counted from 1: 00000000-0000-4000-8000-000000000001. */
export function countedUuid() {
  let n = 0;
  return () => {
    n += 1;
    return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
  };
}

const RealDate = Date;

/** Makes `Date` start at `startMs` and run on from there (`new Date(x)` with an argument is untouched). */
export function installClock(startMs) {
  const offset = startMs - RealDate.now();
  class SandboxDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(RealDate.now() + offset);
      else super(...args);
    }
    static now() {
      return RealDate.now() + offset;
    }
  }
  globalThis.Date = SandboxDate;
  return () => {
    globalThis.Date = RealDate;
  };
}

/** True for an address served by this machine. */
export function isLocalAddress(url) {
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

/** The `fetch` of the sandbox: local addresses go to `realFetch`, others to `replay`, else refused. */
export function sandboxFetch(realFetch, replay, log = (line) => process.stderr.write(`${line}\n`)) {
  return async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (isLocalAddress(url)) return realFetch(input, init);
    const method = (
      init.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')
    ).toUpperCase();
    const body = typeof init.body === 'string' ? init.body : undefined;
    const found = replay ? replay.answer({ method, url, body }) : null;
    if (!found) {
      log(`[journeys] outside request refused (no recorded answer): ${method} ${url}`);
      throw new TypeError('fetch failed', {
        cause: new Error('journeys sandbox: no recorded answer'),
      });
    }
    if (found.offline) {
      log(`[journeys] ${found.rule}: answered as offline`);
      throw new TypeError('fetch failed', { cause: new Error('journeys sandbox: offline') });
    }
    log(`[journeys] ${found.rule}: ${found.status} for ${method} ${url}`);
    return new Response(found.status === 204 || found.status === 304 ? null : found.body, {
      status: found.status,
      headers: found.headers,
    });
  };
}

/**
 * A server's reply to an NTP request, as if its clock were the sandbox's own: the request's time comes back as the
 * time received and sent, so the offset is 0.
 */
export function fakeNtpReply(request) {
  const reply = new Uint8Array(48);
  reply[0] = (0 << 6) | (4 << 3) | 4;
  reply[1] = 2;
  const sent = request.subarray(40, 48);
  reply.set(sent, 24);
  reply.set(sent, 32);
  reply.set(sent, 40);
  return reply;
}

/** Replaces `dgram.createSocket` so that an NTP request is answered here (or never, when `answer` is false). */
export function installNtp(answer) {
  const realCreate = dgram.createSocket;
  dgram.createSocket = () => {
    const socket = new EventEmitter();
    socket.close = () => {};
    socket.send = (message, _port, _host, callback) => {
      callback?.(null);
      if (answer)
        setTimeout(
          () => socket.emit('message', Buffer.from(fakeNtpReply(new Uint8Array(message)))),
          5,
        );
    };
    return socket;
  };
  return () => {
    dgram.createSocket = realCreate;
  };
}

if (process.env.JOURNEY_SANDBOX === '1') {
  if (process.env.JOURNEY_CLOCK) {
    const start = RealDate.parse(process.env.JOURNEY_CLOCK);
    if (Number.isNaN(start))
      throw new Error(`JOURNEY_CLOCK is not a date: ${process.env.JOURNEY_CLOCK}`);
    installClock(start);
  }
  const replay = process.env.JOURNEY_REPLAY ? loadReplay(process.env.JOURNEY_REPLAY) : null;
  globalThis.fetch = sandboxFetch(globalThis.fetch.bind(globalThis), replay);
  installNtp(process.env.JOURNEY_NTP !== 'offline');
  const scale = Number(process.env.JOURNEY_TIMER_SCALE);
  if (scale > 0 && scale < 1) {
    // Long waits only (polling delays, budgets): the short ones (a few ms of an answer) stay as they are.
    const realSetTimeout = globalThis.setTimeout;
    globalThis.setTimeout = (fn, ms, ...rest) =>
      realSetTimeout(fn, ms >= 1000 ? Math.max(10, ms * scale) : ms, ...rest);
  }
  // The server imports `execFile` by name: the module's own export is replaced, then synced to its named export.
  childProcess.execFile = sandboxExecFile(childProcess.execFile, process.env.JOURNEY_FAKE_WCS);
  // One counter for both: the global crypto (the uuid package) and node:crypto's named export (the server's own).
  const uuid = countedUuid();
  globalThis.crypto.randomUUID = uuid;
  nodeCrypto.randomUUID = uuid;
  syncBuiltinESMExports();
  // No limit of calls a minute: a run opens hundreds of fresh pages from one address. The server's own limiter is
  // emptied each second (the module the server has loaded, of the version it runs from: imported once it runs, the same instance).
  const limiter = pathToFileURL(path.resolve('server/routes/shared.ts')).href;
  setInterval(() => {
    import(limiter).then((m) => m.rateLimits.clear()).catch(() => {});
  }, 1000).unref();
}
