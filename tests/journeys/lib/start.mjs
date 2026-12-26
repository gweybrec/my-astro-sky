// Starts a scenario: builds the desktop app (and the phone app when asked) into a temporary folder, starts the
// desktop server in the sandbox (fixed clock, recorded answers, no network) on a free port with a new database,
// seeds the scenario's data, and returns where to open it. `await stop()` ends every process and deletes the folder.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  freePort,
  killTree,
  makeTempFolder,
  removeFolder,
  SetupError,
  startNode,
  waitReady,
} from './launch.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const repo = path.resolve(here, '../../..');
const node = (...parts) => path.join(repo, ...parts);
export const scenariosDir = path.join(here, '../scenarios');
// The apps are built here, outside the repository, and kept: `reuseBuild` starts on the last build.
export const BUILD_DIR = path.join(os.tmpdir(), 'myastrosky-journeys-build');

/** The names of the scenarios (files of `scenarios/`). */
export function scenarioNames() {
  return fs
    .readdirSync(scenariosDir)
    .filter((f) => f.endsWith('.mjs'))
    .map((f) => f.slice(0, -4))
    .sort();
}

export async function loadScenario(name, root = repo) {
  if (!scenarioNames().includes(name))
    throw new SetupError(`No scenario "${name}". Scenarios: ${scenarioNames().join(', ')}.`);
  return import(pathToFileURL(path.join(root, 'tests/journeys/scenarios', `${name}.mjs`)).href);
}

// What a build is made from: the newer any of these files, the older the build.
const SOURCES = [
  'src',
  'packages',
  'public',
  'resources',
  'index.html',
  'vite.config.ts',
  'uno.config.ts',
  'apps/mobile/src',
  'apps/mobile/index.html',
  'apps/mobile/vite.config.ts',
];
const STAMP = '.journeys-build.json';

/** The newest change among the files under `entries` (node_modules left out). */
function newestChange(entries, root) {
  let newest = 0;
  const visit = (p) => {
    let st;
    try {
      st = fs.statSync(p);
    } catch {
      return;
    }
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(p)) if (name !== 'node_modules') visit(path.join(p, name));
    } else newest = Math.max(newest, st.mtimeMs);
  };
  for (const e of entries) visit(path.join(root, e));
  return newest;
}

/** Every file of a build folder with its size, relative to it. */
function filesOf(dir) {
  const out = {};
  const visit = (p) => {
    for (const name of fs.readdirSync(p)) {
      const full = path.join(p, name);
      const st = fs.statSync(full);
      if (st.isDirectory()) visit(full);
      else if (name !== STAMP) out[path.relative(dir, full).split(path.sep).join('/')] = st.size;
    }
  };
  if (fs.existsSync(dir)) visit(dir);
  return out;
}

/**
 * Why a kept build cannot be used, or null when it can: every file it was made with is still there at its size (the
 * system's clean-up of old temporary files removes some), and no source is newer than it.
 */
export function staleBuild(dir, root = repo) {
  let stamp;
  try {
    stamp = JSON.parse(fs.readFileSync(path.join(dir, STAMP), 'utf8'));
  } catch {
    return 'no record of the last build';
  }
  const now = filesOf(dir);
  const lost = Object.entries(stamp.files).filter(([f, size]) => now[f] !== size);
  if (lost.length) return `${lost.length} of its files missing or changed (${lost[0][0]}…)`;
  if (newestChange(SOURCES, root) > stamp.builtAt) return 'a source changed since';
  return null;
}

/**
 * Whether a kept build is used: asked for, and still whole and up to date (else said, and built again). 'as it is': the
 * run has just checked it, an edit made meanwhile does not count.
 */
function keep(reuseBuild, dir, label, log, root) {
  if (!reuseBuild) return false;
  if (reuseBuild === 'as it is') return true;
  const why = staleBuild(dir, root);
  if (why) log(`the kept build of ${label} is not used: ${why}; building it again`);
  return !why;
}

function build(args, label, root) {
  const builtAt = Date.now();
  const result = spawnSync(
    process.execPath,
    [node('node_modules/vite/bin/vite.js'), 'build', ...args],
    {
      cwd: root,
      stdio: 'pipe',
      windowsHide: true,
      encoding: 'utf8',
    },
  );
  if (result.status !== 0)
    throw new SetupError(
      `Building ${label} failed:\n${(result.stderr || result.stdout).slice(-1500)}`,
    );
  const dir = args[args.indexOf('--outDir') + 1];
  fs.writeFileSync(path.join(dir, STAMP), JSON.stringify({ builtAt, files: filesOf(dir) }));
}

/**
 * Starts the scenario `name`. Options: `phone` (also serve the phone app), `log(line)` for progress.
 * Returns `{ scenario, desktopUrl, phoneUrl, apiUrl, ids, storage, clock, stop }`.
 */
export async function startScenario(
  name,
  { phone = false, reuseBuild = false, log = () => {}, root = repo, buildDir = BUILD_DIR } = {},
) {
  const scenario = await loadScenario(name, root);
  const tmp = makeTempFolder('myastrosky-journeys-');
  const handles = [];
  // Windows keeps a killed process's files locked for a moment: the folder is removed again until it is gone.
  const stop = async () => {
    for (const h of handles.reverse()) killTree(h);
    for (let attempt = 0; attempt < 20 && fs.existsSync(tmp); attempt += 1) {
      removeFolder(tmp);
      if (fs.existsSync(tmp)) await new Promise((resolve) => setTimeout(resolve, 250));
    }
  };
  try {
    const desktopDist = path.join(buildDir, 'desktop');
    if (!keep(reuseBuild, desktopDist, 'the desktop app', log, root)) {
      log('building the desktop app…');
      // Hidden source maps (not named by the scripts): the code coverage maps the built code back to the sources.
      build(
        ['--outDir', desktopDist, '--emptyOutDir', '--sourcemap', 'hidden', '--logLevel', 'error'],
        'the desktop app',
        root,
      );
    }
    let phoneDist;
    if (phone) {
      log('building the phone app…');
      const copy = spawnSync(
        process.execPath,
        [path.join(root, 'apps/mobile/scripts/copy-bundled.mjs')],
        {
          cwd: root,
          stdio: 'pipe',
          windowsHide: true,
        },
      );
      if (copy.status !== 0) throw new SetupError('Copying the phone app’s bundled data failed.');
      phoneDist = path.join(buildDir, 'phone');
      if (!keep(reuseBuild, phoneDist, 'the phone app', log, root))
        build(
          [
            'apps/mobile',
            '--outDir',
            phoneDist,
            '--emptyOutDir',
            '--sourcemap',
            'hidden',
            '--logLevel',
            'error',
          ],
          'the phone app',
          root,
        );
    }

    const apiPort = await freePort();
    const replay = (scenario.replay ?? []).map((file) =>
      path.join(root, 'tests/journeys/replay', file),
    );
    const apiUrl = `http://127.0.0.1:${apiPort}`;
    // The server runs on a data folder of its own: a reset starts a new one on the same address.
    let generation = 0;
    let server = null;
    const startServer = async () => {
      generation += 1;
      const data = path.join(tmp, `data-${generation}`);
      fs.mkdirSync(data, { recursive: true });
      // Seiza and its star file, as in the published app, but empty: the sandbox answers for it. A scenario's `seiza`:
      // what it answers (lib/sandbox.mjs, `seizaAnswer`), or `absent` for a copy of the app without them.
      const solver = path.join(data, 'solver');
      fs.mkdirSync(solver);
      if (scenario.seiza !== 'absent')
        for (const file of ['seiza-solver', 'seiza-solver.exe', 'gaia-stars.bin'])
          fs.writeFileSync(path.join(solver, file), '');
      server = startNode({
        name: 'the desktop server',
        args: [
          '--import',
          'tsx',
          '--import',
          pathToFileURL(path.join(here, 'sandbox.mjs')).href,
          'server/index.ts',
        ],
        cwd: root,
        env: {
          PORT: String(apiPort),
          DB_PATH: path.join(data, 'data.db'),
          UPLOADS_DIR: path.join(data, 'uploads'),
          DIST_DIR: desktopDist,
          SOLVER_DIR: solver,
          JOURNEY_SEIZA: scenario.seiza ?? '',
          JOURNEY_SANDBOX: '1',
          JOURNEY_CLOCK: scenario.clock ?? '',
          JOURNEY_REPLAY: replay.join(path.delimiter),
          JOURNEY_NTP: scenario.ntp ?? 'answer',
          // A scenario's `timerScale` (0.01): the server's long waits made that much shorter.
          JOURNEY_TIMER_SCALE: String(scenario.timerScale ?? ''),
          // What the fake local solvers answer (a scenario sets their path: journeys-fake-astap / -solve-field).
          JOURNEY_FAKE_WCS: path.join(repo, 'tests/fixtures/solve-field/M1_CCD_siril.wcs'),
        },
      });
      handles.push(server);
      await waitReady(server, `${apiUrl}/api/plans`);
    };
    log(`starting the server (scenario "${name}", clock ${scenario.clock})…`);
    await startServer();

    let phoneUrl = null;
    if (phone) {
      const phonePort = await freePort();
      const phoneServer = startNode({
        name: 'the phone app',
        args: [
          node('node_modules/vite/bin/vite.js'),
          'preview',
          'apps/mobile',
          '--outDir',
          phoneDist,
          '--port',
          String(phonePort),
          '--strictPort',
        ],
        cwd: root,
        env: { MOBILE_API_TARGET: apiUrl },
      });
      handles.push(phoneServer);
      phoneUrl = `http://localhost:${phonePort}/`;
      await waitReady(phoneServer, phoneUrl);
    }

    log('seeding the data…');
    // `dir`: where a scenario writes the files a step gives to the page (a backup, a shared sky); deleted at stop.
    const seeded = (await scenario.seed({ base: apiUrl, dir: tmp })) ?? {};
    const run = {
      scenario: name,
      description: scenario.description,
      clock: scenario.clock,
      desktopUrl: `${apiUrl}/`,
      phoneUrl,
      apiUrl,
      ids: seeded.ids ?? {},
      storage: seeded.storage ?? {},
      files: seeded.files ?? {},
      serverOutput: () => server.output,
      stop,
      /** Starts the server again on new data and seeds it again (after a journey changed the data). */
      async reset() {
        killTree(server);
        handles.splice(handles.indexOf(server), 1);
        await startServer();
        const again = (await scenario.seed({ base: apiUrl, dir: tmp })) ?? {};
        run.ids = again.ids ?? {};
        run.storage = again.storage ?? {};
        run.files = again.files ?? {};
      },
    };
    return run;
  } catch (err) {
    await stop();
    throw err;
  }
}
