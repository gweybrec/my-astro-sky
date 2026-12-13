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
import {
  compareScreens,
  createComponentSizes,
  loadCanvas,
  openBoard,
  readPage,
  reviewPair,
  sideBySide,
} from './lib/boards.mjs';
import { checkPieces, readPieces, readScreen } from './lib/pieces.mjs';
import { changedFiles, keysOfDiff, sourceGraph, statesToReplay } from './lib/affected.mjs';
import { execFileSync } from 'node:child_process';
import { withBoardTimes } from './lib/live.mjs';
import { BOARDS_DIR, CANVASES, readCopy } from '../../scripts/boards-copy.mjs';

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
// --boards <canvas>: each state is compared with its board, in the local copy of that canvas (phone, landscape,
// desktop: `.boards/<canvas>/`, refreshed by scripts/boards-copy.mjs), or in a folder holding a canvas.json.
const boardsCopy = option('--boards');
const boardsDir =
  boardsCopy && boardsCopy in CANVASES ? path.join(BOARDS_DIR, boardsCopy, 'project') : boardsCopy;
const canvas = boardsDir ? loadCanvas(boardsDir) : null;
// Which version of the canvas the comparison reads: printed before and after the run.
const boardsVersion = (() => {
  if (!boardsCopy) return null;
  const copy = boardsCopy in CANVASES ? readCopy(boardsCopy) : null;
  return copy
    ? `${boardsCopy} version ${copy.version}, copied ${copy.taken.slice(0, 16).replace('T', ' ')}`
    : boardsDir;
})();
if (boardsVersion) console.log(`Boards: ${boardsVersion}`);
// --boards-advisory: with --boards, the differences are counted per state but do not fail the run (the git hook,
// while the boards do not match the app yet).
const boardsAdvisory = args.includes('--boards-advisory');
// --board-shots <folder>: for each state that differs from its board, the app and the board side by side.
const boardShots = option('--board-shots');
// --pieces: each state's design-system marks are checked (lib/pieces.mjs): unmarked controls, unknown kinds, ids.
// Always with --boards: the comparison pairs pieces by their marks, so a piece the app leaves unmarked is never compared.
const pieces = args.includes('--pieces') || !!canvas;
// --pieces-dump <file>: each state's marked pieces written to a JSON file (lib/pieces.mjs, readPieces), which
// scripts/mark-boards.mjs reads to mark the boards with the same values and records.
const piecesDump = option('--pieces-dump');
const dumped = {};
// --screens-dump <file>: each state's screen as the comparison reads it (lib/pieces.mjs, readScreen), which
// scripts/align-boards.mjs reads to give the boards the app's data.
const screensDump = option('--screens-dump');
const screens = {};
// Every component's height on every screen, app and boards: one component must measure the same everywhere.
const componentSizes = canvas ? createComponentSizes() : null;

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
let only = option('--only');
// --changed [ref]: the states a change can alter (lib/affected.mjs), against ref (HEAD by default: what is not committed
// yet); with --staged, the files staged for the next commit.
if (args.includes('--changed') || args.includes('--staged')) {
  const next = option('--changed');
  const ref = next && !next.startsWith('--') ? next : 'HEAD';
  const staged = args.includes('--staged');
  const changed = changedFiles(repo, ref, { staged });
  // The keys a changed text file touches, from its diff.
  const keysOf = (f) =>
    keysOfDiff(
      execFileSync('git', ['diff', ...(staged ? ['--cached'] : []), '-U0', ref, '--', f], {
        cwd: repo,
        encoding: 'utf8',
      }),
    );
  const pick = statesToReplay({
    app: map.app,
    states: states.filter((s) => !s.of && !s.landscapeOf),
    byId,
    changed,
    keysOf,
    ...sourceGraph(repo, map.app),
  });
  console.log(
    pick.everything
      ? `Every state: shared style ${pick.why.join(', ')} changed.`
      : `${pick.ids.length} state(s) reached by the UI files among ${changed.length} changed file(s)` +
          (pick.unknown.length
            ? `; ${pick.unknown.length} state(s) name no code: not replayed.`
            : '.'),
  );
  if (!pick.ids.length) process.exit(0);
  only = pick.ids.join(',');
}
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
// --dry: prints the states the run would play, and stops.
if (args.includes('--dry')) {
  for (const s of selected) console.log(s.id);
  console.log(`${selected.length} state(s).`);
  process.exit(0);
}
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
// Board differences a script cannot settle (drawings, a rendering a few pixels apart): pictured side by side.
const reviewDir = path.join(repo, '.playwright-mcp/journeys/review', mapName);
fs.rmSync(reviewDir, { recursive: true, force: true });
const reviews = [];
const KIND_WORDS = {
  gap: '[écart]',
  mark: '[marque manquante]',
  data: '[données]',
  review: '[à revoir]',
};
let browser;
try {
  browser = await launchBrowser({ headed });
  for (const [scenarioName, list] of byScenario) {
    console.log(`\nScenario ${scenarioName} (${list.length} states)`);
    const run = await startScenario(scenarioName, {
      phone,
      reuseBuild,
      // Only why a kept build is built again: a run told to reuse it says why it takes longer.
      log: (line) => line.startsWith('the kept build') && console.log(line),
    });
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
          // A component that throws while it draws is caught by the app (reportError writes it to the console) and
          // leaves the screen half drawn, or not drawn at all: it fails the state.
          const crashes = [];
          page.on('console', (m) => {
            if (m.type() === 'error' && m.text().includes('vue_component_error'))
              crashes.push(m.text().split('\n')[0]);
          });
          let failure = null;
          let boardProblems = [];
          let pieceProblems = [];
          const usedHere = [];
          try {
            if (map.ready) await checkExpect(page, map.ready, { timeout: 30_000 });
            let reached = false;
            for (const step of chain(state)) {
              // A state reached on the way is used once nothing moves: a tap on a sheet still sliding in scrolls its
              // list by however far it had come, and the screen read at the end would change from run to run.
              if (reached) await settle(page);
              reached = true;
              for (const s of step.steps ?? [])
                await playStep(page, s, {
                  onUse: (key) => usedHere.push(key),
                  prepared: run.files,
                });
              await checkExpect(page, step.expect);
            }
            if (crashes.length) throw new Error(`a component failed to draw: ${crashes[0]}`);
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
            if (pieces) {
              await settle(page);
              pieceProblems = await checkPieces(page);
            }
            // Another path to a state (`also`) shows the same screen: its pieces are the state's own.
            if (piecesDump && !state.of) {
              await settle(page);
              dumped[state.id] = { title: state.title, pieces: await readPieces(page) };
            }
            if (screensDump && !state.of) {
              await settle(page);
              screens[state.id] = {
                title: state.title,
                ...(state.live ? { live: true } : {}),
                pieces: await readScreen(page),
              };
            }
            // The state against its board: the board its title names, less what the state declares it changes. Another
            // path to a state (`also`) reaches the same state with other data (another setup, other filters): its
            // expectations check that data; the board, drawn for the state's own path, is not compared.
            if (canvas && !state.of) {
              // Nothing hovers on a phone: the pointer left over a control after the last tap would draw its hover
              // colour on some runs only.
              await page.mouse.move(-1, -1);
              await settle(page);
              const board = canvas.byTitle.get(state.title);
              if (!board)
                boardProblems = [
                  { kind: 'gap', text: `aucune planche « ${state.title} » dans ${canvas.dir}` },
                ];
              else {
                const read = await readPage(page);
                const opened = await openBoard(browser, canvas, board).catch((err) => err);
                if (opened instanceof Error)
                  boardProblems = [{ kind: 'gap', text: opened.message }];
                else
                  try {
                    const drawn = await readPage(opened.page);
                    const shown = withBoardTimes(read, drawn, !!state.live);
                    boardProblems = compareScreens(shown, drawn, {
                      height: board.h,
                      detail: true,
                    });
                    // What a script cannot tell is pictured side by side, for a person or an agent to judge.
                    // The same difference on several states (the tab bar) is pictured once, with its states listed.
                    for (const d of boardProblems.filter((x) => x.kind === 'review')) {
                      const seen = reviews.find((r) => r.text === d.text);
                      if (seen) {
                        if (!seen.states.includes(state.id)) seen.states.push(state.id);
                        continue;
                      }
                      const picture = path.join(reviewDir, `${reviews.length + 1}.png`);
                      await reviewPair(page, opened.page, d.a, d.b, picture).catch(() => {});
                      reviews.push({
                        states: [state.id],
                        board: board.title,
                        text: d.text,
                        picture,
                      });
                    }
                    componentSizes.add(state.id, 'app', shown);
                    componentSizes.add(`« ${board.title} »`, 'planche', drawn);
                    if (boardShots && boardProblems.some((d) => d.kind !== 'review'))
                      await sideBySide(page, opened.page, path.join(boardShots, `${state.id}.png`));
                  } finally {
                    await opened.context.close();
                  }
              }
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
          return { failure, errors, boardProblems, pieceProblems };
        };
        // A state that fails is tried once more on a fresh page: one that then passes is reported as unsteady.
        let { failure: error, errors: pageErrors, boardProblems, pieceProblems } = await attempt();
        let unsteady = false;
        if (error && !chain(state).some((c) => c.changesData)) {
          const second = await attempt();
          if (!second.failure) {
            // Why the first try failed: what to make deterministic.
            unsteady = error;
            error = null;
            pageErrors = second.errors;
            boardProblems = second.boardProblems;
            pieceProblems = second.pieceProblems;
          }
        }
        const seconds = ((Date.now() - started) / 1000).toFixed(1);
        results.push({ state, error, pageErrors, unsteady, boardProblems, pieceProblems });
        const gaps = boardProblems.filter((d) => d.kind !== 'review');
        const toReview = boardProblems.filter((d) => d.kind === 'review');
        // Other data on the board (another object, another date) leaves the look in sync: listed, not a mismatch.
        const look = gaps.filter((d) => d.kind !== 'data');
        const mark = error ? '✗' : look.length || pieceProblems.length ? '≠' : unsteady ? '~' : '✓';
        const note = unsteady ? ` passed on the 2nd try; 1st: ${unsteady}` : '';
        console.log(`${mark} ${state.id} (${seconds} s)${note}${error ? `\n    ${error}` : ''}`);
        if (gaps.length)
          console.log(
            boardsAdvisory
              ? `    ≠ planche « ${state.title} » : ${gaps.length} différence(s)`
              : `    ≠ planche « ${state.title} » :\n      ${gaps
                  .map((d) =>
                    [
                      `${KIND_WORDS[d.kind]} ${d.text}`,
                      ...(d.follows ?? []).map((f) => `  ↳ ${f.text}`),
                    ].join('\n      '),
                  )
                  .join('\n      ')}`,
          );
        if (toReview.length)
          console.log(
            `    ? planche « ${state.title} » : ${toReview.length} à revoir côte à côte (${reviewDir})`,
          );
        if (pieceProblems.length)
          console.log(`    ≠ marques :\n      ${pieceProblems.join('\n      ')}`);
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
if (piecesDump) {
  fs.mkdirSync(path.dirname(path.resolve(piecesDump)), { recursive: true });
  fs.writeFileSync(piecesDump, JSON.stringify(dumped, null, 1));
  console.log(`Pieces of ${Object.keys(dumped).length} states written to ${piecesDump}`);
}
if (screensDump) {
  fs.mkdirSync(path.dirname(path.resolve(screensDump)), { recursive: true });
  fs.writeFileSync(screensDump, JSON.stringify(screens, null, 1));
  console.log(`Screens of ${Object.keys(screens).length} states written to ${screensDump}`);
}
// A state matches its board when no gap and no missing mark remain; what is to be reviewed side by side is apart, and
// so is the data the board shows (another object, another date): its look is in sync.
const offBoard = results.filter(
  (r) => !r.error && r.boardProblems.some((d) => d.kind === 'gap' || d.kind === 'mark'),
);
const unmarked = results.filter((r) => !r.error && r.pieceProblems.length);
if (pieces)
  console.log(
    `${results.length - failed.length - unmarked.length} / ${results.length - failed.length} states have every piece marked.`,
  );
const uneven = componentSizes ? componentSizes.report() : [];
if (uneven.length)
  console.log(
    `\nComposants de hauteurs différentes selon l'écran (${uneven.length}) :\n  ${uneven.join('\n  ')}`,
  );
if (canvas) {
  // Only a state's own path is compared with its board (another path brings other data).
  const compared = results.filter((r) => !r.error && !r.state.of);
  // The same difference on several states (a component drawn on every screen) is one difference.
  const grouped = new Map();
  // So is one size on several pieces of a kind (every row of a list 73 px high instead of 56): a rule of that component.
  const SIZE =
    /^(.*?)([\w-]+):[^ ]+(?: « [^»]* »)? : (\d+(?:\.\d+)?×\d+(?:\.\d+)? dans l'app, \S+ sur la planche)$/;
  for (const r of compared)
    for (const d of r.boardProblems) {
      const size = d.text.match(SIZE);
      // And one change of look (a colour, a border) on pieces of several states: one cause, the others under it.
      const look = d.info?.what === 'style' ? d.info.key : null;
      const key = size
        ? `${d.kind}|${size[2]}|${size[3]}`
        : look
          ? `${d.kind}|style|${look}`
          : `${d.kind}|${d.text}`;
      if (!grouped.has(key))
        grouped.set(key, {
          kind: d.kind,
          text: d.text,
          follows: (d.follows ?? []).map((f) => f.text),
          states: [],
          pieces: new Set(),
        });
      const g = grouped.get(key);
      if (look && d.text !== g.text && !g.follows.includes(d.text)) g.follows.push(d.text);
      for (const f of d.follows ?? []) if (!g.follows.includes(f.text)) g.follows.push(f.text);
      if (!g.states.includes(r.state.id)) g.states.push(r.state.id);
      g.pieces.add(d.text.split(' : ')[0].split(' « ')[0]);
      if (size && g.pieces.size > 1) g.text = `${size[2]} (${g.pieces.size} pièces) : ${size[3]}`;
    }
  const all = [...grouped.values()];
  if (all.length) {
    console.log(`\nDifférences, chacune une fois (${all.length}) :`);
    for (const kind of ['gap', 'mark', 'data', 'review'])
      for (const d of all.filter((x) => x.kind === kind))
        console.log(
          [
            `  ${KIND_WORDS[kind]} ${d.text}  [${d.states.length} état(s) : ${d.states.slice(0, 4).join(', ')}${d.states.length > 4 ? ', …' : ''}]`,
            ...d.follows.map((f) => `      ↳ ${f}`),
          ].join('\n'),
        );
  }
  const counted = (kind) => all.filter((x) => x.kind === kind).length;
  console.log(
    `${compared.length - offBoard.length} / ${compared.length} states match their board's look (${boardsVersion}); ` +
      `differences, each once: ${counted('gap')} gaps, ${counted('mark')} missing marks, ` +
      `${counted('data')} with other data on the board, ${counted('review')} to review side by side.`,
  );
  if (reviews.length) {
    fs.mkdirSync(reviewDir, { recursive: true });
    fs.writeFileSync(path.join(reviewDir, 'review.json'), JSON.stringify(reviews, null, 1));
    const md = [
      '# Side-by-side review',
      '',
      'For each picture (App on the left, Planche on the right): is it a real difference, or the same thing rendered slightly differently?',
      '',
      ...reviews.map(
        (r) =>
          `- [ ] « ${r.board} »${r.states.length > 1 ? ` (and ${r.states.length - 1} more states: ${r.states.slice(1).join(', ')})` : ''}: ${r.text} — [picture](${path.basename(r.picture)})`,
      ),
    ];
    fs.writeFileSync(path.join(reviewDir, 'review.md'), md.join('\n') + '\n');
    console.log(
      `To review side by side: ${reviews.length} pictures, listed in ${path.join(reviewDir, 'review.md')}`,
    );
  }
}
if (canvas && boardsAdvisory && (offBoard.length || uneven.length))
  console.log('Board differences are reported only (--boards-advisory): they do not fail the run.');
const boardsFail = !boardsAdvisory && (offBoard.length || uneven.length);
// Marks checked only because the boards are compared, in advice only (the commit hook): reported, as the boards are.
const marksAdvisory = boardsAdvisory && !args.includes('--pieces');
if (marksAdvisory && unmarked.length)
  console.log('Missing marks are reported only (--boards-advisory): they do not fail the run.');
if (failed.length || (unmarked.length && !marksAdvisory) || boardsFail) process.exitCode = 1;
