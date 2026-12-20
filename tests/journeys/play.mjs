/* global document, window, getComputedStyle, innerWidth, innerHeight -- used inside the page (--explore, coverage) */
// Plays a journey map in Chrome: npm run journeys -- <desktop|phone> [options]
//   --only <id>        this state and those under it (several: comma-separated; a trailing * matches a prefix)
//   --only =<id>       (or =<prefix>*) these states alone, without those reached through them; the `=` goes on each
//                      name: "=a,=b" is a and b alone, "=a,b" is a alone and b with the states under it
//   --headed           shows the Chrome window
//   --shots            saves a picture of each state in .playwright-mcp/journeys/<map>/ (never committed)
//   --capture          also writes each state as a mockup board in .playwright-mcp/journeys/<map>/capture/ (implies --shots)
//   --list             prints the map as a tree, plays nothing
//   --explore <id>     reaches the state ("-": the app as it opens) and prints what a step can name there
//   --reuse-build      starts on the last build of the apps (after a change to the map, not to the app)
//   --coverage         measures what the run did not explore even with --only (always on a whole run); --no-coverage
//   --boards <canvas>  compares the screens with their boards. Opens only the ones that changed since they were last
//                      read (lib/readings.mjs); those unchanged are compared as last read. --dry names them with
//                      why; --reopen reads them again
//   --boards-from <folder>  with --boards: that canvas's boards as prepared there, before they are published
//   --boards-changed <folder>  a canvas's boards as prepared there, against the copy of --boards: what changed on them,
//                      and every other board of the three canvases showing the same part. Opens nothing
//   --changed [ref]    the states showing what a change of the UI touches; --staged: the next commit's. Names what it
//                      cannot place on a screen, which is not checked. Before and after a change: npm run change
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
  reviewPair,
  sideBySide,
} from './lib/boards.mjs';
import * as phonePieces from './lib/pieces.mjs';
import * as deskPieces from './lib/pieces-desktop.mjs';
import { changedFiles, sourceGraph, statesToReplay } from './lib/affected.mjs';
import {
  boardsShowing,
  loadBoards,
  namesOn,
  partsChanged,
  stylesChanged,
} from './lib/board-parts.mjs';
import { execFileSync } from 'node:child_process';
import { withBoardTimes } from './lib/live.mjs';
import {
  aboveThePage,
  changedSince,
  changedUnder,
  createBoardInputs,
  createInputs,
  createReadings,
  flatTexts,
  inWords,
} from './lib/readings.mjs';
import fr from '../../packages/core/src/i18n/fr.ts';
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
// A comparison with the boards always does: a build older than a source is made again all the same (lib/start.mjs).
let reuseBuild = args.includes('--reuse-build') || args.includes('--boards');
// --boards <canvas>: each state is compared with its board, in the local copy of that canvas (phone, landscape,
// desktop: `.boards/<canvas>/`, refreshed by scripts/boards-copy.mjs), or in a folder holding a canvas.json.
const boardsCopy = option('--boards');
const boardsDir =
  boardsCopy && boardsCopy in CANVASES ? path.join(BOARDS_DIR, boardsCopy, 'project') : boardsCopy;
// --boards-from <folder>: that canvas's boards as prepared there, before they are published.
const prepared = option('--boards-from');
const canvas = boardsDir ? loadCanvas(prepared ?? boardsDir) : null;
// Which version of the canvas the comparison reads: printed before and after the run.
const boardsVersion = (() => {
  if (!boardsCopy) return null;
  if (prepared) return `${boardsCopy}, as prepared in ${prepared}`;
  const copy = boardsCopy in CANVASES ? readCopy(boardsCopy) : null;
  return copy
    ? `${boardsCopy} version ${copy.version}, copied ${copy.taken.slice(0, 16).replace('T', ' ')}`
    : boardsDir;
})();
if (boardsVersion) console.log(`Boards: ${boardsVersion}`);
// The local copies of the canvases there are.
const copies = Object.fromEntries(
  Object.keys(CANVASES)
    .map((c) => [c, path.join(BOARDS_DIR, c, 'project')])
    .filter(([, dir]) => fs.existsSync(path.join(dir, 'canvas.json'))),
);
// --boards-changed <folder>: what changed on the boards prepared there, and the other boards showing the same parts.
const boardsChanged = option('--boards-changed');
if (boardsChanged) {
  if (!(boardsCopy in copies)) {
    console.error(
      '--boards-changed needs --boards <phone|landscape|desktop>, with a local copy of that canvas.',
    );
    process.exit(2);
  }
  const every = loadBoards(copies);
  const was = new Map(every.filter((b) => b.canvas === boardsCopy).map((b) => [b.file, b]));
  const now = loadBoards({ [boardsCopy]: boardsChanged });
  const changed = now.filter((b) => was.get(b.file)?.html !== b.html);
  // The canvas as it will be, and the two others as they are.
  const after = [...every.filter((b) => b.canvas !== boardsCopy), ...now];
  const told = (b) => `« ${b.title} » (${b.canvas}, ${b.file})`;
  const HOW = {
    before: 'still drawn as before',
    otherwise: 'drawn another way',
    without: 'without it',
    after: 'already so',
    key: 'the other app, the same text',
  };
  const list = (found) => {
    for (const [how, words] of Object.entries(HOW)) {
      const some = found.filter((f) => f.how === how);
      if (!some.length) continue;
      console.log(
        `    ${words} (${some.length}): ${some.map((f) => `« ${f.board.title} »`).join(', ')}`,
      );
    }
    if (!found.length) console.log('    on no other board');
  };
  console.log(`${changed.length} board(s) changed.`);
  // The same part changed on several boards is told once.
  const parts = new Map();
  for (const b of changed) {
    const old = was.get(b.file);
    if (!old) {
      console.log(`  new: ${told(b)}`);
      continue;
    }
    const { parts: found, untold } = partsChanged(old.html, b.html);
    for (const u of untold)
      console.log(`  ? ${told(b)}: ${u}; which other boards show it is not known`);
    if (!found.length && !untold.length) console.log(`  ${told(b)}: test data only`);
    for (const part of found) {
      const key = JSON.stringify([part.what, part.id, part.holder, part.looks]);
      parts.set(key, { part, on: [...(parts.get(key)?.on ?? []), b] });
    }
  }
  const WHAT = { order: 'in another order inside', words: 'other words in' };
  for (const { part, on } of parts.values()) {
    console.log(
      `\n  ${WHAT[part.what] ?? part.what} ${part.id}${part.holder && part.holder !== 'screen' ? ` (in ${part.holder})` : ''}, on ${on.map(told).join(', ')}`,
    );
    list(boardsShowing(part, on[0].app, after, (b) => on.includes(b)));
  }
  for (const { file, rules, untold } of stylesChanged(copies[boardsCopy], boardsChanged)) {
    for (const u of untold) console.log(`\n  ? ${file}: ${u}; which boards show it is not known`);
    for (const { name, on } of rules) {
      const showing = now.filter(on);
      console.log(`\n  the rule ${name} (${file}): ${showing.length} board(s) of this canvas`);
      for (const b of showing) console.log(`      ${told(b)}`);
    }
  }
  process.exit(0);
}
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

// Each app's screens are read with its own list of kinds.
const { checkPieces, readPieces, readScreen } = map.app === 'phone' ? phonePieces : deskPieces;

// What each state's board is drawn with, where there is a copy: it tells which components are on the screen.
const onBoard = new Map();
for (const b of loadBoards(
  Object.fromEntries(
    Object.entries(copies).filter(([c]) => (c === 'desktop') === (map.app === 'desktop')),
  ),
))
  onBoard.set(b.title, b);
const boardOf = (state) => {
  const b = onBoard.get(state.title);
  return b ? (b.on ??= namesOn(b.html)) : null;
};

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
// The screens a change shows on: those this run does not reach, for whatever reason, are not checked.
let concerned = [];
const only = option('--only');
const byChange = args.includes('--changed') || args.includes('--staged');
/** Some names, then how many more. */
const few = (list, n = 4) =>
  list.slice(0, n).join(', ') + (list.length > n ? ` and ${list.length - n} more` : '');
// --changed [ref]: the states a change can alter (lib/affected.mjs), against ref (HEAD by default: what is not committed
// yet); with --staged, the files staged for the next commit.
if (byChange) {
  const next = option('--changed');
  const ref = next && !next.startsWith('--') ? next : 'HEAD';
  const staged = args.includes('--staged');
  const show = (name) => {
    try {
      return execFileSync('git', ['show', name], { cwd: repo, encoding: 'utf8', stdio: 'pipe' });
    } catch {
      return null;
    }
  };
  const changed = changedFiles(repo, ref, { staged });
  const graph = sourceGraph(repo, map.app);
  const pick = statesToReplay({
    app: map.app,
    // Another path to a state (`also`) shows the same screen.
    states: states.filter((s) => !s.of),
    byId,
    changed,
    ...graph,
    read: staged
      ? (f) => (changed.includes(f) ? (show(`:${f}`) ?? '') : graph.read(f))
      : graph.read,
    before: (f) => show(`${ref}:${f}`),
    boardOf,
  });
  const on = new Map();
  for (const [id, names] of pick.by) for (const n of names) on.set(n, [...(on.get(n) ?? []), id]);
  console.log(`${pick.ids.length} screen(s) show what changed.`);
  for (const [name, ids] of on) console.log(`  ${name}: ${ids.length} (${few(ids)})`);
  if (pick.untold.length) {
    console.log(`Not known to be on any screen, NOT CHECKED (${pick.untold.length}):`);
    for (const u of pick.untold) console.log(`  ${u}`);
  }
  if (pick.logic.length)
    console.log(
      `Taken as logic, not followed to a screen: ${pick.logic.length} (${few(pick.logic)}).`,
    );
  if (pick.unknown.length && pick.ids.length + pick.untold.length)
    console.log(`Not looked at, they name no code: ${pick.unknown.length} (${few(pick.unknown)}).`);
  const reached = states
    .filter((s) => pick.by.has(s.id) && s.runsOn === 'chrome')
    .map((s) => ({ id: s.id, page: s.page, changed: pick.by.get(s.id) }));
  const elsewhere = pick.ids.length - reached.length;
  if (elsewhere) console.log(`Shown in Electron or on the phone only, not opened: ${elsewhere}.`);
  const open = reached.map((s) => s.id);
  concerned = open;
  if (!reached.length) process.exit(0);
  selected = states.filter((s) => open.includes(s.id));
}
if (only) {
  const wanted = only.split(',');
  // A state's other paths (`also`) come with it.
  const named = (s, names) =>
    [s.id, s.of, s.landscapeOf].some(
      (id) => id && names.some((w) => (w.endsWith('*') ? id.startsWith(w.slice(0, -1)) : id === w)),
    );
  // `=targets*`: the states of that name alone, without those of other parts of the app reached through them.
  const alone = wanted.filter((w) => w.startsWith('=')).map((w) => w.slice(1));
  const withNext = wanted.filter((w) => !w.startsWith('='));
  const matches = (s) => named(s, alone) || chain(s).some((c) => named(c, withNext));
  // The `=` is read name by name: a list with it on some names only ("=a,b") takes `b` with the states under it.
  if (alone.length && withNext.length)
    for (const w of withNext) {
      if (selected.some((s) => !named(s, [w]) && chain(s).some((c) => named(c, [w]))))
        console.log(
          `--only: "${w}" has no "=", so the states reached through it come too; write "=${w}" for it alone.`,
        );
    }
  selected = selected.filter(matches);
}

// --portrait (phone): leaves out the states played sideways, while building the map.
if (args.includes('--portrait')) selected = selected.filter((s) => !s.landscapeOf);

// The states a canvas draws: the landscape one those held sideways, the phone one the others.
const onCanvas = (s) =>
  !!canvas &&
  !s.of &&
  (boardsCopy === 'landscape' ? !!s.landscapeOf : boardsCopy === 'phone' ? !s.landscapeOf : true);
// What the last comparison read of each screen and board, and what each was read from (lib/readings.mjs).
const readings =
  canvas && boardsCopy in CANVASES
    ? createReadings(path.join(BOARDS_DIR, boardsCopy, 'readings'))
    : null;
const READERS =
  map.app === 'phone'
    ? [
        'tests/journeys/lib/pieces.mjs',
        'tests/journeys/lib/piece-label.mjs',
        'packages/core/src/piece-kinds.ts',
      ]
    : deskPieces.READERS;
const texts = new Map();
const readRepo = (f) => {
  if (!texts.has(f))
    texts.set(f, deskPieces.readerText(f) ?? fs.readFileSync(path.join(repo, f), 'utf8'));
  return texts.get(f);
};
const inputsNow = new Map();
const inputsOf = readings
  ? createInputs({
      app: map.app,
      graph: sourceGraph(repo, map.app),
      states: states.filter((s) => !s.of),
      chain,
      exists: (f) => fs.existsSync(path.join(repo, f)),
      read: readRepo,
      texts: flatTexts(fr),
      readers: READERS,
      boardOf,
    })
  : null;
const boardInputsOf = readings ? createBoardInputs(canvas.dir, READERS, readRepo) : null;
const boardInputs = (state) => boardInputsOf(canvas.byTitle.get(state.title));
// Only what changed since the last comparison is opened; every screen asked for is compared, as last read.
const keeping = !!readings && !byChange && !shots && !args.includes('--coverage');
let scope = [];
if (keeping) {
  scope = selected.filter((s) => s.runsOn === 'chrome' && onCanvas(s));
  const keptInputs = new Map();
  for (const s of scope) {
    inputsNow.set(s.id, inputsOf(s));
    keptInputs.set(s.id, readings.get(s.id, 'app')?.inputs);
  }
  const reopen = args.includes('--reopen');
  const stale = scope
    .map((s) => ({
      id: s.id,
      page: s.page,
      // The steps are each state's own.
      changed: reopen
        ? null
        : (changedSince(inputsNow.get(s.id), keptInputs.get(s.id))?.map((c) =>
            c === 'way' ? `way:${s.id}` : c,
          ) ?? null),
    }))
    .filter((s) => !s.changed || s.changed.length);
  const open = stale.map((s) => s.id);
  const whyOf = new Map(
    stale.map((s) => [
      s.id,
      s.changed ? few(s.changed.map((c) => inWords(c.replace(/^way:.*/, 'way')))) : 'never read',
    ]),
  );
  if (reopen) for (const id of open) whyOf.set(id, 'asked for');
  console.log(
    `${scope.length} screens to compare: ${open.length} to open, ${scope.length - stale.length} unchanged since they were last read.`,
  );
  for (const id of open) console.log(`  ${id}: ${whyOf.get(id)}`);
  concerned = open;
  selected = scope.filter((s) => open.includes(s.id));
}
// --dry: prints the states the run would play, and stops.
if (args.includes('--dry')) {
  if (!keeping) for (const s of selected) console.log(s.id);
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
const measure =
  !args.includes('--no-coverage') &&
  ((!only && !byChange && !canvas) || args.includes('--coverage'));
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
/** A state's reading against its board's. `pages()`: the two screens, live or as pictured when they were read. */
async function compareReadings(state, board, { read, drawn }, pages) {
  const shown = withBoardTimes(read, drawn, !!state.live);
  const found = compareScreens(shown, drawn, { height: board.h, detail: true });
  // What a script cannot tell is pictured side by side, for a person or an agent to judge.
  // The same difference on several states (the tab bar) is pictured once, with its states listed.
  for (const d of found.filter((x) => x.kind === 'review')) {
    const seen = reviews.find((r) => r.text === d.text);
    if (seen) {
      if (!seen.states.includes(state.id)) seen.states.push(state.id);
      continue;
    }
    const picture = path.join(reviewDir, `${reviews.length + 1}.png`);
    const { app, drawing } = await pages();
    await reviewPair(app, drawing, d.a, d.b, picture).catch(() => {});
    reviews.push({ states: [state.id], board: board.title, text: d.text, picture });
  }
  componentSizes.add(state.id, 'app', shown);
  componentSizes.add(`« ${board.title} »`, 'planche', drawn);
  if (boardShots && found.some((d) => d.kind !== 'review')) {
    const { app, drawing } = await pages();
    await sideBySide(app, drawing, path.join(boardShots, `${state.id}.png`));
  }
  return found;
}
const noBoard = (state) => [
  { kind: 'gap', text: `aucune planche « ${state.title} » dans ${canvas.dir}` },
];
/** A board's reading, kept with what it was read from. */
async function readBoard(state, board, use = () => {}) {
  const opened = await openBoard(browser, canvas, board);
  try {
    // A message fades in when the board opens: read once shown (what turns for ever goes on).
    await opened.page.evaluate(() => {
      for (const a of document.getAnimations())
        if (Number.isFinite(a.effect?.getComputedTiming().endTime)) a.finish();
    });
    const drawn = await readScreen(opened.page);
    readings?.save(
      state.id,
      'board',
      { inputs: boardInputs(state), pieces: drawn },
      await opened.page.screenshot(),
    );
    await use(drawn, opened.page);
  } finally {
    await opened.context.close();
  }
}
/** What a state's line says: its differences with its board, its missing marks. */
function printProblems(state, boardProblems, pieceProblems) {
  const gaps = boardProblems.filter((d) => d.kind !== 'review');
  const toReview = boardProblems.filter((d) => d.kind === 'review');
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
  if (pieceProblems.length) console.log(`    ≠ marques :\n      ${pieceProblems.join('\n      ')}`);
}
// Other data on the board (another object, another date) leaves the look in sync: listed, not a mismatch.
const looksOff = (boardProblems, pieceProblems) =>
  pieceProblems.length > 0 || boardProblems.some((d) => d.kind === 'gap' || d.kind === 'mark');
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
            if (onCanvas(state)) {
              // Nothing hovers on a phone: the pointer left over a control after the last tap would draw its hover
              // colour on some runs only.
              await page.mouse.move(-1, -1);
              // Nor does the desktop's last click leave its frame on the button or list clicked: a board draws a screen
              // nobody is using. A field being typed in keeps it.
              if (!phone)
                await page.evaluate(() => {
                  if (document.activeElement?.matches('button, select'))
                    document.activeElement.blur();
                });
              await settle(page);
              const read = await readScreen(page);
              readings?.save(
                state.id,
                'app',
                {
                  inputs: inputsNow.get(state.id) ?? inputsOf(state),
                  title: state.title,
                  pieces: read,
                  unmarked: pieceProblems,
                  marked: await readPieces(page),
                },
                await page.screenshot(),
              );
              const board = canvas.byTitle.get(state.title);
              // Kept readings are compared at the end, all together.
              if (!keeping && !board) boardProblems = noBoard(state);
              else if (!keeping)
                await readBoard(state, board, async (drawn, drawing) => {
                  boardProblems = await compareReadings(state, board, { read, drawn }, () => ({
                    app: page,
                    drawing,
                  }));
                }).catch((err) => {
                  boardProblems = [{ kind: 'gap', text: err.message }];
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
        const off = !keeping && looksOff(boardProblems, pieceProblems);
        const mark = error ? '✗' : off ? '≠' : unsteady ? '~' : '✓';
        const note = unsteady ? ` passed on the 2nd try; 1st: ${unsteady}` : '';
        console.log(`${mark} ${state.id} (${seconds} s)${note}${error ? `\n    ${error}` : ''}`);
        if (!keeping) printProblems(state, boardProblems, pieceProblems);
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
  // Every screen asked for that is as it was when last read, opened now or not.
  if (keeping) {
    console.log('\nComparison');
    for (const state of scope) {
      const app = readings.get(state.id, 'app');
      let result = results.find((r) => r.state === state);
      if (!app || result?.error) continue;
      if (!result) results.push((result = { state, pageErrors: [], kept: true }));
      result.pieceProblems = app.unmarked;
      if (piecesDump) dumped[state.id] = { title: state.title, pieces: app.marked };
      if (screensDump)
        screens[state.id] = {
          title: state.title,
          ...(state.live ? { live: true } : {}),
          pieces: app.pieces,
        };
      const board = canvas.byTitle.get(state.title);
      if (!board) result.boardProblems = noBoard(state);
      else {
        const opened = [];
        // The two screens as they were pictured.
        const pictured = async (side) => {
          const context = await browser.newContext({ deviceScaleFactor: 1 });
          opened.push(context);
          const page = await context.newPage();
          const data = fs.readFileSync(readings.picture(state.id, side)).toString('base64');
          await page.setContent(
            `<body style="margin:0"><img style="display:block" src="data:image/png;base64,${data}">`,
          );
          const size = await page.evaluate(async () => {
            const img = document.querySelector('img');
            await img.decode();
            return { width: img.naturalWidth, height: img.naturalHeight };
          });
          await page.setViewportSize(size);
          return page;
        };
        let pages;
        try {
          const kept = readings.get(state.id, 'board');
          if (!kept || changedSince(boardInputs(state), kept.inputs).length)
            await readBoard(state, board);
          const drawn = readings.get(state.id, 'board').pieces;
          result.boardProblems = await compareReadings(
            state,
            board,
            changedUnder(inputsNow.get(state.id), app.inputs)
              ? { read: aboveThePage(app.pieces), drawn: aboveThePage(drawn) }
              : { read: app.pieces, drawn },
            async () =>
              (pages ??= { app: await pictured('app'), drawing: await pictured('board') }),
          );
        } catch (err) {
          result.boardProblems = [{ kind: 'gap', text: err.message }];
        } finally {
          for (const context of opened) await context.close();
        }
      }
      if (result.boardProblems.length || result.pieceProblems.length) {
        console.log(
          `${looksOff(result.boardProblems, result.pieceProblems) ? '≠' : '✓'} ${state.id}`,
        );
        printProblems(state, result.boardProblems, result.pieceProblems);
      }
    }
    const at = new Map(scope.map((s, i) => [s, i]));
    results.sort((a, b) => at.get(a.state) - at.get(b.state));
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
      { partial: Boolean(only) || byChange, at: new Date().toISOString(), controls, code },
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
const played = results.filter((r) => !r.kept);
console.log(`\n${played.length - failed.length} / ${played.length} states reached in Chrome.`);
const unsteady = results.filter((r) => r.unsteady).map((r) => r.state.id);
const reachedNow = new Set(played.filter((r) => !r.error).map((r) => r.state.id));
const notChecked = concerned.filter((id) => !reachedNow.has(id));
if (notChecked.length)
  console.log(`NOT CHECKED, not reached by this run: ${notChecked.length} (${few(notChecked)}).`);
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
  const compared = results.filter((r) => !r.error && onCanvas(r.state));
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
