// Loaded before the desktop server of a journey (`node --import tsx --import <this file> server/index.ts`), when
// JOURNEY_SANDBOX=1. It changes nothing of the server's code; it only replaces, in that process:
//   - the clock: Date starts at JOURNEY_CLOCK (an ISO date) and runs on from there;
//   - fetch: an address on this machine goes through; any other is answered from the rules file JOURNEY_REPLAY
//     (see replay.mjs), else refused as if the network were down, and written to the log;
//   - the precise-clock check (NTP over UDP): answered here with the sandbox's own time (JOURNEY_NTP=offline: no
//     answer), so nothing leaves the machine.
import dgram from 'node:dgram';
import { EventEmitter } from 'node:events';
import { loadReplay } from './replay.mjs';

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
}
