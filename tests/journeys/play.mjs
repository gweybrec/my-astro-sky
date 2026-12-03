/* global document, window, getComputedStyle, innerWidth, innerHeight -- used inside the page (--explore, coverage) */
// Plays a journey map in Chrome: npm run journeys -- <desktop|phone> [options]
//   --only <id>        this state and those under it (several: comma-separated; a trailing * matches a prefix)
//   --headed           shows the Chrome window
//   --shots            saves a picture of each state in .playwright-mcp/journeys/<map>/ (never committed)
//   --capture          also writes each state as a mockup board in .playwright-mcp/journeys/<map>/capture/ (implies --shots)
//   --list             prints the map as a tree, plays nothing
//   --explore <id>     reaches the state ("-": the app as it opens) and prints what a step can name there
//   --reuse-build      starts on the last build of the apps (after a change to the map, not to the app)
//   --coverage         measures what the run did not explore even with --only (always on a whole run); --no-coverage
//   --portrait         (phone) leaves out the states held sideways (`<id>~paysage`)
// Each state is reached from a fresh page of its scenario by playing the steps of the states above it, then its own,
// checking each expectation on the way. A state that changes the data (`changesData`) is played last and the scenario
// is reset after it. States marked `runsOn: 'electron' | 'device'` are not played: they are listed at the end, with
// why, as what must still be checked in the Electron app or on the phone.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchBrowser, openPage, PHONE_SIZES } from './lib/browser.mjs';
import { SetupError } from './lib/launch.mjs';
import { checkExpect, playStep, settle } from './lib/steps.mjs';
import { BUILD_DIR, repo, startScenario } from './lib/start.mjs';
import {
  codeNotRun,
  createCodeCoverage,
  createControlCoverage,
  sweepClose,
  sweepToggles,
} from './lib/coverage.mjs';
import { validateMap } from './lib/map.mjs';
import { captureBoard } from './lib/capture.mjs';

const args = process.argv.slice(2);
const mapName = args.find((a) => !a.startsWith('--')) ?? 'desktop';
const option = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const headed = args.includes('--headed');
// --capture: also writes each state as a mockup board (lib/capture.mjs), compared later with its picture.
const capture = args.includes('--capture');
const shots = args.includes('--shots') || capture;
// --reuse-build: start on the last build of the apps (after a change to the map only, not to the app).
let reuseBuild = args.includes('--reuse-build');

const mapPath = path.join(repo, 'tests/journeys/maps', `${mapName}.mjs`);
if (!fs.existsSync(mapPath)) {
  console.error(`No journey map ${mapPath}`);
  process.exit(2);
}
const map = await import(pathToFileURL(mapPath).href);
const { states, byId, problems } = validateMap(map);
if (problems.length) {
  console.error(`The map ${mapName} has problems:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}

const chain = (state) => {
  const list = [];
  for (let s = state; s; s = s.from ? byId.get(s.from) : null) list.unshift(s);
  return list;
};

// The browser storage a state needs: its own and that of the states above it (a state's `storage` may be a function
// of the scenario's seeded ids, for an entry that names one: the phone's chosen observatory).
const storageOf = (state, run) =>
  Object.assign(
    {},
    ...chain(state).map((c) =>
      typeof c.storage === 'function' ? c.storage(run.ids) : (c.storage ?? {}),
    ),
  );

if (args.includes('--list')) {
  const print = (parent, depth) => {
    for (const s of states.filter((x) => (x.from ?? null) === parent)) {
      const mark = s.runsOn !== 'chrome' ? ` [${s.runsOn}]` : '';
      console.log(`${'  '.repeat(depth)}${s.id}: ${s.title}${mark}`);
      print(s.id, depth + 1);
    }
  };
  print(null, 0);
  process.exit(0);
}

// --explore <id>: reaches the state (or the app as it opens, with "-") and prints what a step can name there.
const explore = option('--explore');
if (explore) {
  const target = explore === '-' ? null : byId.get(explore);
  if (explore !== '-' && !target) {
    console.error(`No state ${explore}`);
    process.exit(2);
  }
  const run = await startScenario(target?.scenario ?? option('--scenario') ?? 'demo', {
    reuseBuild,
    phone: map.app === 'phone',
  });
  const browser = await launchBrowser({ headed });
  try {
    const { page } = await openPage(browser, run, {
      phone: map.app === 'phone',
      size: map.app === 'phone' ? PHONE_SIZES[target?.orientation ?? 'portrait'] : undefined,
      storage: target ? storageOf(target, run) : undefined,
      geolocation: target?.geolocation,
      offline: target ? chain(target).some((c) => c.offline) : false,
    });
    if (map.ready) await checkExpect(page, map.ready, { timeout: 30_000 });
    for (const step of target ? chain(target) : []) {
      for (const s of step.steps ?? []) await playStep(page, s, { prepared: run.files });
      await checkExpect(page, step.expect);
    }
    await page.waitForTimeout(800);
    const shot = path.join(repo, '.playwright-mcp/journeys', `explore-${explore}.png`);
    fs.mkdirSync(path.dirname(shot), { recursive: true });
    await page.screenshot({ path: shot });
    const found = await page.evaluate(() => {
      const out = [];
      // The phone's Ionic elements are named by their host (their own parts are in a shadow root).
      const sel =
        'button, [role=button], a[href], input, select, textarea, [role=tab], [role=menuitem], [role=option], h1, h2, h3, label, ion-button, ion-tab-button, ion-item[button], ion-segment-button, ion-toggle, ion-checkbox, ion-radio, ion-select, ion-searchbar, ion-chip, ion-title, ion-back-button';
      for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        if (
          r.width === 0 ||
          r.height === 0 ||
          r.right < 0 ||
          r.left > innerWidth ||
          r.bottom < 0 ||
          r.top > innerHeight
        )
          continue;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none') continue;
        const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
        const parts = [el.tagName.toLowerCase() + (el.type ? `[${el.type}]` : '')];
        if (text) parts.push(`"${text}"`);
        for (const a of ['aria-label', 'title', 'placeholder'])
          if (el.getAttribute(a)) parts.push(`${a}="${el.getAttribute(a)}"`);
        // An Ionic host hands its aria-label to the native control in its shadow root.
        const inner = el.shadowRoot?.querySelector('[aria-label]');
        if (inner && !el.getAttribute('aria-label'))
          parts.push(`aria-label="${inner.getAttribute('aria-label')}"`);
        if (el.getAttribute('aria-pressed'))
          parts.push(`pressed=${el.getAttribute('aria-pressed')}`);
        if (el.disabled || el.getAttribute('aria-disabled') === 'true') parts.push('(disabled)');
        out.push(parts.join(' '));
      }
      return out;
    });
    console.log(found.join('\n'));
    console.log(`\npicture: ${shot}`);
  } finally {
    await browser.close();
    await run.stop();
  }
  process.exit(0);
}

let selected = states;
const only = option('--only');
if (only) {
  const wanted = only.split(',');
  // A state's other paths (`also`) come with it.
  const matches = (s) =>
    chain(s).some((c) =>
      [c.id, c.of, c.landscapeOf].some(
        (id) =>
          id && wanted.some((w) => (w.endsWith('*') ? id.startsWith(w.slice(0, -1)) : id === w)),
      ),
    );
  selected = states.filter(matches);
}

// --portrait (phone): leaves out the states played sideways, while building the map.
if (args.includes('--portrait')) selected = selected.filter((s) => !s.landscapeOf);
const playable = selected.filter((s) => s.runsOn === 'chrome');
const elsewhere = selected.filter((s) => s.runsOn !== 'chrome');
const byScenario = new Map();
for (const s of playable) {
  if (!byScenario.has(s.scenario)) byScenario.set(s.scenario, []);
  byScenario.get(s.scenario).push(s);
}

const shotsDir = path.join(repo, '.playwright-mcp/journeys', mapName);
fs.mkdirSync(shotsDir, { recursive: true });
const phone = map.app === 'phone';
// What the run did not explore (lib/coverage.mjs): on a whole run, or with --coverage; --no-coverage turns it off.
const measure = !args.includes('--no-coverage') && (!only || args.includes('--coverage'));
const controlCoverage = measure ? createControlCoverage() : null;
let codeCoverage = null;
const results = [];
let browser;
try {
  browser = await launchBrowser({ headed });
  for (const [scenarioName, list] of byScenario) {
    console.log(`\nScenario ${scenarioName} (${list.length} states)`);
    const run = await startScenario(scenarioName, { phone, reuseBuild, log: () => {} });
    // Every scenario's server serves the same build: its scripts are counted as one.
    if (measure && !codeCoverage)
      codeCoverage = createCodeCoverage(['http://127.0.0.1:', 'http://localhost:']);
    reuseBuild = true; // one build per run
    try {
      // Changing states last, each followed by a reset, so that the others see the scenario's own data.
      const ordered = [
        ...list.filter((s) => !chain(s).some((c) => c.changesData)),
        ...list.filter((s) => chain(s).some((c) => c.changesData)),
      ];
      for (const state of ordered) {
        const started = Date.now();
        const size = phone ? PHONE_SIZES[state.orientation ?? 'portrait'] : undefined;
        // One try: a fresh page, the steps from the app as it opens, a picture when asked.
        const attempt = async () => {
          const { page, context, serverFailures } = await openPage(browser, run, {
            phone,
            size,
            storage: storageOf(state, run),
            geolocation: state.geolocation,
            offline: chain(state).some((c) => c.offline),
            coverage: Boolean(codeCoverage),
          });
          const errors = [];
          page.on('pageerror', (e) => errors.push(String(e).split('\n')[0]));
          let failure = null;
          const usedHere = [];
          try {
            if (map.ready) await checkExpect(page, map.ready, { timeout: 30_000 });
            for (const step of chain(state)) {
              for (const s of step.steps ?? [])
                await playStep(page, s, {
                  onUse: (key) => usedHere.push(key),
                  prepared: run.files,
                });
              await checkExpect(page, step.expect);
            }
            // The controls this state shows; the ones its steps used count only once the state is reached.
            if (controlCoverage) {
              // A sheet still sliding in is not "shown" yet: its controls are listed once nothing moves.
              await settle(page);
              controlCoverage.see(
                state.of ?? state.id,
                await page.evaluate(() => window.__journeys?.controls() ?? []),
              );
              for (const key of usedHere) controlCoverage.use(key);
            }
            // Another path to a state (`also`) shows the same screen: no picture of its own.
            if (shots && !state.of) {
              // Out of the way of the tooltips that follow the mouse, unless the state is a hover or a gesture held.
              const last = (state.steps ?? []).at(-1) ?? {};
              if (last.hover === undefined && !last.hoverMap && !last.hold)
                await page.mouse.move(1, 1);
              // Sheets and pages slide in (Ionic): the picture waits until nothing moves.
              await settle(page);
              await page.screenshot({ path: path.join(shotsDir, `${state.id}.png`) });
              if (capture)
                await captureBoard(page, {
                  dir: path.join(shotsDir, 'capture'),
                  id: state.id,
                  title: state.title,
                  pageId: state.page,
                  size: page.viewportSize(),
                });
            }
            // A gesture caught half-way is let go before anything else is touched.
            if ((state.steps ?? []).at(-1)?.hold) await page.mouse.up();
            // After the picture: the toggles of this state, tried once each over the run. A state that changes the
            // data is left alone, its toggles would act on data the next states do not expect.
            if (controlCoverage && !chain(state).some((c) => c.changesData)) {
              await sweepToggles(page, controlCoverage, state.id).catch(() => {});
              // Last on the page: one close button, which must lead back to a screen on the way here (the one just
              // before, or further back when it closes a whole window: "Annuler" of a dialog's sub-state).
              const before = chain(state).slice(0, -1).reverse();
              if (before.length)
                await sweepClose(page, controlCoverage, state.of ?? state.id, async () => {
                  let last;
                  for (const [i, s] of before.entries()) {
                    try {
                      return await checkExpect(page, s.expect, { timeout: i ? 1_000 : 4_000 });
                    } catch (err) {
                      last ??= err;
                    }
                  }
                  throw last;
                }).catch(() => {});
            }
          } catch (err) {
            failure = err.message;
            if (serverFailures.length)
              failure += `
    server calls that failed: ${serverFailures.slice(0, 5).join(' | ')}`;
            if (shots)
              await page
                .screenshot({ path: path.join(shotsDir, `${state.id}.FAILED.png`) })
                .catch(() => {});
          }
          if (codeCoverage) codeCoverage.add(await page.coverage.stopJSCoverage().catch(() => []));
          await context.close();
          return { failure, errors };
        };
        // A state that fails is tried once more on a fresh page: one that then passes is reported as unsteady.
        let { failure: error, errors: pageErrors } = await attempt();
        let unsteady = false;
        if (error && !chain(state).some((c) => c.changesData)) {
          const second = await attempt();
          if (!second.failure) {
            // Why the first try failed: what to make deterministic.
            unsteady = error;
            error = null;
            pageErrors = second.errors;
          }
        }
        const seconds = ((Date.now() - started) / 1000).toFixed(1);
        results.push({ state, error, pageErrors, unsteady });
        const mark = error ? '✗' : unsteady ? '~' : '✓';
        const note = unsteady ? ` passed on the 2nd try; 1st: ${unsteady}` : '';
        console.log(`${mark} ${state.id} (${seconds} s)${note}${error ? `\n    ${error}` : ''}`);
        for (const e of pageErrors) console.log(`    page error: ${e}`);
        if (chain(state).some((c) => c.changesData)) await run.reset();
      }
      const refused = run
        .serverOutput()
        .split('\n')
        .filter((l) => l.includes('outside request refused'));
      for (const line of new Set(refused)) console.log(`    server: ${line.trim()}`);
    } finally {
      await run.stop();
    }
  }
} catch (err) {
  console.error(err instanceof SetupError ? err.message : err);
  process.exitCode = err instanceof SetupError ? 2 : 1;
} finally {
  await browser?.close();
}

if (controlCoverage && results.length) {
  const depth = (id) => (byId.get(id) ? chain(byId.get(id)).length : 99);
  const controls = controlCoverage.summary(depth);
  const dist = path.join(BUILD_DIR, phone ? 'phone' : 'desktop');
  const code = codeCoverage ? await codeNotRun(codeCoverage, dist, repo) : [];
  const lines = code.reduce((n, f) => n + f.lines, 0);
  const ran = code.reduce((n, f) => n + f.ran, 0);
  fs.writeFileSync(
    path.join(shotsDir, 'coverage.json'),
    JSON.stringify(
      { partial: Boolean(only), at: new Date().toISOString(), controls, code },
      null,
      1,
    ),
  );
  console.log(
    `\nCoverage${only ? ' (part of the map only)' : ''}: ${controls.used} / ${controls.total} controls used by a step; ` +
      `${ran} / ${lines} lines of src/ and packages/ ran (${lines ? Math.round((100 * ran) / lines) : 0} %).`,
  );
  console.log(`Details: npm run journeys:report -- ${mapName}`);
}

const failed = results.filter((r) => r.error);
console.log(`\n${results.length - failed.length} / ${results.length} states reached in Chrome.`);
const unsteady = results.filter((r) => r.unsteady).map((r) => r.state.id);
if (unsteady.length) console.log(`Unsteady (passed on the 2nd try): ${unsteady.join(', ')}`);
if (elsewhere.length) {
  console.log(
    `\nNot played in Chrome (${elsewhere.length}): check them in the Electron app or on the phone.`,
  );
  for (const s of elsewhere) console.log(`  [${s.runsOn}] ${s.id}: ${s.title}: ${s.why}`);
}
if (failed.length) process.exitCode = 1;
