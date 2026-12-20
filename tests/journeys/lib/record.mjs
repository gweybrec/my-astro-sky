/* global document -- used inside the page */
// Records screens of an app, several at once: what each shows (its pieces, lib/pieces.mjs), its picture, and the
// reason when it could not be reached. One version of the app against another (lib/change.mjs) needs the two recorded
// the same way; two recordings of one version are the same. The screens along one path are recorded in one page, the app
// opened once for them.
import fs from 'node:fs';
import path from 'node:path';
import { launchBrowser, openPage, PHONE_SIZES } from './browser.mjs';
import { changesOf } from './change.mjs';
import { startScenario } from './start.mjs';
import { checkExpect, playStep, settle } from './steps.mjs';
import * as phonePieces from './pieces.mjs';
import * as deskPieces from './pieces-desktop.mjs';

/** What a screen shows once it stays the same: two readings in a row alike, but for words that run (a clock). */
async function steady(page, readScreen) {
  let last = await readScreen(page);
  for (let i = 0; i < 8; i += 1) {
    await page.waitForTimeout(120);
    const next = await readScreen(page);
    const moved = changesOf(last, next).some((c) => c.what !== 'words');
    last = next;
    if (!moved) break;
  }
  return last;
}

/** Runs `work(item)` over a list, `size` at a time. */
export async function pool(list, size, work) {
  const todo = [...list];
  await Promise.all(
    Array.from({ length: Math.min(size, todo.length) }, async () => {
      while (todo.length) await work(todo.shift());
    }),
  );
}

/** What a page is opened with for a state: two states opened the same way can share a page. */
const openedWith = (state, chain) =>
  JSON.stringify([
    state.scenario,
    state.orientation ?? 'portrait',
    state.geolocation ?? null,
    chain(state).some((c) => c.offline),
    chain(state)
      .filter((c) => c.storage)
      .map((c) => c.id),
  ]);

/**
 * The paths that go through every state: [[state…]], each the states to record on the way, in order, the last one being
 * where the path ends. A state that ends on a gesture or a hover is only the end of a path, its trace would stay.
 */
export function pathsThrough(states, chain) {
  const base = (s) => s.landscapeOf ?? s.id;
  const left = new Map(states.map((s) => [s.id, s]));
  const at = new Map(states.map((s) => [`${base(s)}|${openedWith(s, chain)}`, s]));
  const passing = (s) => {
    const last = (s.steps ?? []).at(-1) ?? {};
    return last.hover === undefined && !last.hoverMap && !last.hold;
  };
  const paths = [];
  for (const end of [...states].sort((a, b) => chain(b).length - chain(a).length)) {
    if (!left.has(end.id)) continue;
    left.delete(end.id);
    const path = [end];
    for (const step of chain(end).slice(0, -1).reverse()) {
      const s = at.get(`${step.id}|${openedWith(end, chain)}`);
      if (!s || !left.has(s.id) || !passing(s)) continue;
      left.delete(s.id);
      path.unshift(s);
    }
    paths.push(path);
  }
  return paths;
}

/**
 * Records `states` of `map` into `out` (one `<id>.json` and `<id>.png` each). `root`, `buildDir`: the version of the app
 * and where it is built; `at`: how many screens at once; `read(page)`: more to read of each screen, kept as `more`;
 * `saved(id)`: called as soon as a screen's files are written.
 * Returns [{ id, ms, error }].
 */
export async function record({
  map,
  states,
  chain,
  out,
  root,
  buildDir,
  at = 6,
  read,
  log = () => {},
  saved = () => {},
}) {
  const phone = map.app === 'phone';
  const { readScreen } = phone ? phonePieces : deskPieces;
  fs.mkdirSync(out, { recursive: true });
  const browsers = [];
  const runs = [];
  const results = [];
  // A fixed number of screens open at once, whatever the servers.
  let free = at;
  const waiting = [];
  const turn = async (work) => {
    if (free > 0) free -= 1;
    else await new Promise((go) => waiting.push(go));
    try {
      return await work();
    } finally {
      if (waiting.length) waiting.shift()();
      else free += 1;
    }
  };
  const browser = await launchBrowser();
  browsers.push(browser);
  const changes = (s) => chain(s).some((c) => c.changesData);
  const save = (state, { picture, ...got }, ms) => {
    const file = path.join(out, state.id);
    if (picture) fs.writeFileSync(`${file}.png`, picture);
    else fs.rmSync(`${file}.png`, { force: true });
    fs.writeFileSync(`${file}.json`, JSON.stringify({ title: state.title, ...got }));
    results.push({ id: state.id, ms, error: got.error });
    saved(state.id);
    log(`${got.error ? '✗' : '✓'} ${state.id}${got.error ? `: ${got.error}` : ''}`);
  };
  // Those not reached are tried once more at the end, alone, when nothing else keeps the computer busy.
  const missed = [];
  /** Goes to the end of a path, recording its states on the way. */
  const open = async (states, run, again = true) => {
    const end = states.at(-1);
    let started = Date.now();
    const wanted = new Map(states.map((s) => [s.landscapeOf ?? s.id, s]));
    const storage = Object.assign(
      {},
      ...chain(end).map((c) =>
        typeof c.storage === 'function' ? c.storage(run.ids) : (c.storage ?? {}),
      ),
    );
    let crashes = [];
    let opened;
    try {
      opened = await openPage(browser, run, {
        phone,
        size: phone ? PHONE_SIZES[end.orientation ?? 'portrait'] : undefined,
        storage,
        geolocation: end.geolocation,
        offline: chain(end).some((c) => c.offline),
      });
    } catch (err) {
      // The app itself did not open (the computer went to sleep).
      if (again) missed.push(...states);
      else for (const s of states) save(s, { error: err.message.split('\n')[0], crashes }, 0);
      return;
    }
    const { page, context, serverFailures } = opened;
    page.on('pageerror', (e) => crashes.push(String(e).split('\n')[0]));
    page.on('console', (m) => {
      if (m.type() === 'error' && m.text().includes('vue_component_error'))
        crashes.push(m.text().split('\n')[0]);
    });
    try {
      if (map.ready) await checkExpect(page, map.ready, { timeout: 30_000 });
      for (const [i, step] of chain(end).entries()) {
        if (i) await settle(page);
        for (const s of step.steps ?? []) await playStep(page, s, { prepared: run.files });
        await checkExpect(page, step.expect);
        const state = wanted.get(step.landscapeOf ?? step.id);
        if (!state) continue;
        const last = (state.steps ?? []).at(-1) ?? {};
        if (last.hover === undefined && !last.hoverMap && !last.hold)
          await page.mouse.move(phone ? -1 : 1, phone ? -1 : 1);
        if (!phone && state === end)
          await page.evaluate(() => {
            if (document.activeElement?.matches('button, select')) document.activeElement.blur();
          });
        await settle(page);
        const got = {
          pieces: await steady(page, readScreen),
          more: read ? await read(page) : undefined,
          picture: await page.screenshot(),
          crashes,
        };
        save(state, got, Date.now() - started);
        wanted.delete(step.landscapeOf ?? step.id);
        crashes = [];
        started = Date.now();
      }
    } catch (err) {
      const error = [err.message.split('\n')[0], ...serverFailures.slice(0, 2)].join(' | ');
      for (const s of wanted.values())
        if (again) missed.push(s);
        else save(s, { error, crashes }, Date.now() - started);
    } finally {
      await context.close();
    }
  };
  let built = false;
  const start = async (name) => {
    const reuseBuild = built ? 'as it is' : true;
    const run = await startScenario(name, { phone, reuseBuild, root, buildDir });
    built = true;
    runs.push(run);
    return run;
  };
  try {
    const byScenario = new Map();
    for (const s of states) byScenario.set(s.scenario, [...(byScenario.get(s.scenario) ?? []), s]);
    // The build first, once: every server serves it.
    const names = [...byScenario.keys()].sort(
      (a, b) => byScenario.get(b).length - byScenario.get(a).length,
    );
    const first = names.length ? await start(names[0]) : null;
    // Each set of data on its servers: one for the screens that only look, others for those that change the data, each
    // started again on new data after its screen.
    const jobs = names.flatMap((name, i) => {
      const list = byScenario.get(name);
      const looks = list.filter((s) => !changes(s));
      const alters = list.filter(changes);
      const lots = Math.min(3, Math.ceil(alters.length / 8));
      return [
        ...(looks.length || !i ? [{ name, list: looks, run: i ? null : first }] : []),
        ...Array.from({ length: lots }, (_, n) => ({
          name,
          alters: true,
          list: alters.filter((_s, k) => k % lots === n),
        })),
      ];
    });
    await pool(jobs, 5, async (job) => {
      if (!job.list.length) return;
      const run = job.run ?? (await start(job.name));
      if (job.alters)
        for (const [i, s] of job.list.entries()) {
          if (i) await run.reset();
          await turn(() => open([s], run));
        }
      else await Promise.all(pathsThrough(job.list, chain).map((p) => turn(() => open(p, run))));
      await run.stop();
      runs.splice(runs.indexOf(run), 1);
    });
    for (const name of new Set(missed.map((s) => s.scenario))) {
      const run = await start(name);
      let altered = false;
      for (const s of missed.filter((x) => x.scenario === name)) {
        if (altered) await run.reset();
        await open([s], run, false);
        altered = changes(s);
      }
      await run.stop();
      runs.splice(runs.indexOf(run), 1);
    }
  } finally {
    await Promise.all(runs.map((r) => r.stop()));
    for (const b of browsers) await b.close();
  }
  return results;
}
