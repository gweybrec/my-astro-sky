import {
  app,
  BrowserWindow,
  safeStorage,
  Menu,
  crashReporter,
  dialog,
  shell,
  protocol,
} from 'electron';
import path from 'path';
import { fileURLToPath } from 'url';
import net from 'net';
import fs from 'fs';
import { Readable } from 'stream';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { setupErrorLogging, logMainError, logCrash } from './error-logger.js';
import { shouldReloadAfterCrash } from './crash-reload-guard.js';
import { shouldOpenExternally } from './external-links.js';
import {
  createOpenedFileLinks,
  createPathBatcher,
  OPENED_FILE_SCHEME,
  photoPathsFromArgv,
  registerOpenWithCommands,
  squirrelEvent,
  squirrelStubExe,
  unregisterOpenWithCommands,
} from './open-with.js';
import { installLogger } from '../server/logger.js';
import { DEFAULT_SERVER_PORT, DESKTOP_APP_PORT, INSTANCE_HEADER } from '../server/ports.js';
import { msg, parseServerLang } from '../server/messages.js';
import { ipcMain } from 'electron';
import { configureLogSink, consoleLogSink, logInfo } from '@myastrosky/core/platform/log';
import { isDatabaseUpdateError } from '@myastrosky/core/db/schema';
import { backupFileName } from '@myastrosky/core/domain/backup';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Unpackaged (`npm run electron:dev`), the app would share the installed app's folder (named after
// productName): its encryption key, logs and single-instance lock. Give it a folder of its own, before
// anything reads that path.
if (!app.isPackaged) {
  app.setPath('userData', path.join(app.getPath('appData'), 'MyAstroSky-dev'));
  app.setPath('crashDumps', path.join(app.getPath('userData'), 'Crashpad'));
}

const SETTINGS_KEY_FILE = 'settings-encryption-key.bin';

function isValidKeyBase64(value: string): boolean {
  try {
    return Buffer.from(value, 'base64').length === 32;
  } catch {
    return false;
  }
}

function initSettingsEncryptionKey(): void {
  const existing = process.env.SETTINGS_ENCRYPTION_KEY?.trim();
  if (existing && isValidKeyBase64(existing)) return;

  if (!safeStorage.isEncryptionAvailable()) {
    console.warn(
      '[Security] safeStorage is unavailable; SETTINGS_ENCRYPTION_KEY was not provisioned.',
    );
    return;
  }

  const keyPath = path.join(app.getPath('userData'), SETTINGS_KEY_FILE);

  if (fs.existsSync(keyPath)) {
    try {
      const encryptedB64 = fs.readFileSync(keyPath, 'utf8').trim();
      if (encryptedB64.length > 0) {
        const decrypted = safeStorage.decryptString(Buffer.from(encryptedB64, 'base64')).trim();
        if (isValidKeyBase64(decrypted)) {
          process.env.SETTINGS_ENCRYPTION_KEY = decrypted;
          return;
        }
      }
    } catch {
      // Key file exists but can't be decrypted (wrong app identity, corrupted, or
      // leftover from a dev/test run). Delete it so we generate a fresh key below.
      console.warn('[Security] Existing key could not be decrypted; generating a new one.');
      try {
        fs.unlinkSync(keyPath);
      } catch {
        /* best effort */
      }
    }
  }

  try {
    const keyB64 = crypto.randomBytes(32).toString('base64');
    const encrypted = safeStorage.encryptString(keyB64);
    fs.writeFileSync(keyPath, encrypted.toString('base64'), { mode: 0o600 });
    if (process.platform !== 'win32') {
      try {
        fs.chmodSync(keyPath, 0o600);
      } catch {
        // Best effort only.
      }
    }
    process.env.SETTINGS_ENCRYPTION_KEY = keyB64;
  } catch (error) {
    console.warn('[Security] Failed to initialize settings encryption key:', error);
  }
}

/**
 * First TCP port >= start that is free on every address. The server listens on 127.0.0.1 only,
 * but a port another server holds on all addresses would still answer `localhost` for it.
 */
function findFreePort(start: number): Promise<number> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(start, () => {
      const port = (srv.address() as net.AddressInfo).port;
      srv.close(() => resolve(port));
    });
    srv.on('error', () => resolve(findFreePort(start + 1)));
  });
}

/**
 * Throws unless the server answering at `origin` is the one this launch started (it echoes the
 * start-up token), so the window never shows, or deletes, another server's data.
 */
async function checkOwnServer(origin: string, token: string): Promise<void> {
  const res = await fetch(`${origin}/api/config`);
  if (res.headers.get(INSTANCE_HEADER) !== token) {
    throw new Error(
      `Another program answers at ${origin}, not MyAstroSky's own server. ` +
        `Close it (for example a development server) and start MyAstroSky again.`,
    );
  }
}

// Tracks recent renderer-crash timestamps so auto-reload can give up on a crash loop.
let rendererCrashTimes: number[] = [];

/**
 * Log a renderer crash and auto-reload the window to recover. If the renderer keeps
 * crashing (a crash loop), stop reloading and offer the user a Reload/Quit dialog.
 */
function handleRendererGone(win: BrowserWindow, details: Electron.RenderProcessGoneDetails): void {
  logCrash('renderer_process_gone', new Error(`Renderer gone: ${details.reason}`), {
    reason: details.reason,
    exitCode: details.exitCode,
  });

  // A clean exit is not a crash (e.g. window closing normally).
  if (details.reason === 'clean-exit') return;
  if (win.isDestroyed()) return;

  const { reload, recentCrashes } = shouldReloadAfterCrash(rendererCrashTimes, Date.now());
  rendererCrashTimes = recentCrashes;

  if (reload) {
    win.webContents.reload();
    return;
  }

  // Crash loop: stop auto-reloading and let the user decide.
  const choice = dialog.showMessageBoxSync(win, {
    type: 'error',
    buttons: ['Reload', 'Quit'],
    defaultId: 0,
    cancelId: 1,
    title: 'MyAstroSky',
    message: 'MyAstroSky keeps crashing.',
    detail: 'The app window crashed repeatedly. You can try reloading once more, or quit.',
  });
  if (choice === 0) {
    rendererCrashTimes = [];
    win.webContents.reload();
  } else {
    app.quit();
  }
}

/**
 * A database update failed, so the server cannot start; the update was undone and the data is intact. Say so and
 * offer the full backup, read from the database without the updates, until the user saves one or quits.
 */
async function offerBackupAfterFailedUpdate(err: Error): Promise<void> {
  const lang = parseServerLang(app.getLocale());
  const text = msg.databaseUpdate;
  for (;;) {
    const choice = dialog.showMessageBoxSync({
      type: 'error',
      buttons: [text.saveBackup(lang), text.quit(lang)],
      defaultId: 0,
      cancelId: 1,
      title: 'MyAstroSky',
      message: text.message(lang),
      detail: text.detail(lang, err.message),
    });
    if (choice !== 0) return;
    const file = dialog.showSaveDialogSync({
      defaultPath: path.join(app.getPath('documents'), backupFileName(new Date())),
      filters: [{ name: 'ZIP', extensions: ['zip'] }],
    });
    if (!file) continue;
    try {
      const { saveBackupWithoutUpdates } = await import('../server/backup-without-updates.js');
      await saveBackupWithoutUpdates(file);
      dialog.showMessageBoxSync({
        type: 'info',
        title: 'MyAstroSky',
        message: text.saved(lang, file),
      });
      return;
    } catch (error) {
      const failure = error instanceof Error ? error : new Error(String(error));
      logMainError('backup_without_updates_failed', failure);
      dialog.showErrorBox('MyAstroSky', text.saveFailed(lang, failure.message));
    }
  }
}

async function main() {
  // Start the native crash reporter as early as possible so Crashpad captures crashes in
  // all processes. Local only — minidumps are written to app.getPath('crashDumps') and
  // never uploaded (matches the app's privacy-first, offline design).
  crashReporter.start({
    productName: 'MyAstroSky',
    companyName: 'MyAstroSky',
    submitURL: '',
    uploadToServer: false,
    compress: true,
  });

  await app.whenReady();

  // Debug and info messages print in development runs only, not in the packaged app.
  configureLogSink(app.isPackaged ? null : consoleLogSink);
  logInfo('MyAstroSky', `app version=${__APP_VERSION__} build=${__APP_BUILD_TIMESTAMP__}`);

  setupErrorLogging();
  installLogger(logMainError);
  initSettingsEncryptionKey();

  // The installed app always uses its reserved port (its browser storage belongs to that origin);
  // when the port is taken, the server fails to start and the start-up dialog says so.
  const port = app.isPackaged ? DESKTOP_APP_PORT : await findFreePort(DEFAULT_SERVER_PORT + 1);
  process.env.PORT = String(port);
  const instanceToken = crypto.randomBytes(16).toString('hex');
  process.env.MYASTROSKY_INSTANCE_TOKEN = instanceToken;

  if (app.isPackaged) {
    process.env.NODE_ENV = 'production';

    // User-writable data: DB and uploaded photos live in the OS user-data directory,
    // not inside the asar archive (which is read-only).
    const userData = app.getPath('userData');
    const uploadsDir = path.join(userData, 'uploads');
    if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

    process.env.UPLOADS_DIR = uploadsDir;
    process.env.DB_PATH = path.join(userData, 'data.db');

    // Read-only app assets bundled in the asar.
    // Vite copies public/data/* into dist/data/ at build time, so all catalog
    // files are available under dist/ — no separate public/data/ copy needed.
    const appPath = app.getAppPath();
    const distDataDir = path.join(appPath, 'dist', 'data');
    process.env.DIST_DIR = path.join(appPath, 'dist');
    process.env.PUBLIC_DATA_DIR = distDataDir;
    process.env.STAR_CATALOG_PATH = path.join(distDataDir, 'stars.14.json');
    process.env.RESOURCES_DIR = path.join(appPath, 'resources');
    // Next to the asar, not in it: the solver is a program to run.
    process.env.SOLVER_DIR = path.join(process.resourcesPath, 'solver');
  } else {
    // Unpackaged (`npm run electron:dev`): the server code runs from .vite/build, where its own defaults
    // ("one folder up") would look inside .vite/. Use the development data and files of the repository.
    const root = app.getAppPath();
    process.env.DB_PATH ??= path.join(root, 'data.db');
    process.env.UPLOADS_DIR ??= path.join(root, 'uploads');
    process.env.RESOURCES_DIR ??= path.join(root, 'resources');
    process.env.SOLVER_DIR ??= path.join(root, 'build', 'solver');
    process.env.DIST_DIR ??= path.join(root, 'dist');
    process.env.PUBLIC_DATA_DIR ??= path.join(root, 'public', 'data');
  }

  // Dynamic import AFTER env vars are set — static ESM imports are hoisted and
  // would execute before this function body runs.
  const { serverStarted } = await import('../server/index.js');
  await serverStarted;

  await checkOwnServer(`http://localhost:${port}`, instanceToken);

  // Remove the navigation menu.
  Menu.setApplicationMenu(null);

  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    title: 'MyAstroSky',
    icon: path.join(__dirname, '../../public/icon.png'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  mainWindow = win;
  // A file the page hands over (a backup) is saved where the user picks in the save dialog; the page is told where,
  // to say it, or that it was not saved (dialog closed, failure).
  win.webContents.session.on('will-download', (_event, item) => {
    item.once('done', (_doneEvent, state) => {
      if (win.isDestroyed()) return;
      win.webContents.send('download:done', {
        name: item.getFilename(),
        path: state === 'completed' ? item.getSavePath() : null,
      });
    });
  });
  // A reload (crash recovery) drops the page's listener; files opened meanwhile wait until it asks again.
  win.webContents.on('did-start-loading', () => {
    rendererTakesFiles = false;
  });

  // Native renderer crashes (white screen) can't be caught by JS in the renderer — handle
  // them here: log to the crash stream and auto-reload to recover.
  win.webContents.on('render-process-gone', (_event, details) => {
    handleRendererGone(win, details);
  });
  win.webContents.on('unresponsive', () => {
    logCrash('window_unresponsive', new Error('Renderer window became unresponsive'));
  });

  // target="_blank" links (e.g. "Voir sur TNS", credits) open in the user's default
  // browser, never in a bare in-app window.
  const appOrigin = `http://localhost:${port}`;
  serveOpenedFiles(appOrigin);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (shouldOpenExternally(url, appOrigin)) {
      shell.openExternal(url).catch((err) => logMainError('open_external_failed', err));
    }
    return { action: 'deny' };
  });

  win.loadURL(appOrigin);
  win.maximize();

  // Dev tools if needed for debugging. Never enable in production builds.
  // win.webContents.openDevTools();
}

ipcMain.handle('get-location', async () => {
  const res = await fetch('http://ip-api.com/json/');
  const data = await res.json();
  if (data.status !== 'success') throw new Error('Location failed');
  return { latitude: data.lat, longitude: data.lon };
});

app.on('window-all-closed', () => app.quit());

// ── "Open with MyAstroSky" ──────────────────────────────────────────────────────────────────

let mainWindow: BrowserWindow | null = null;
/** Photo files opened before the page asked for them (at launch, or while it reloads). */
let waitingPaths: string[] = [];
/** The page has asked for the opened files once, so later ones are pushed to it. */
let rendererTakesFiles = false;

/** A file opened with "Open with MyAstroSky": its name and the one-time link the page reads it through. */
interface OpenedFile {
  name: string;
  url: string;
}

/**
 * The page reads each opened file through a link and gets it streamed from disk. Sending the bytes over IPC
 * held whole files in both processes at once, and a single message cannot carry a large FITS stack.
 */
const openedFileLinks = createOpenedFileLinks();
protocol.registerSchemesAsPrivileged([
  {
    scheme: OPENED_FILE_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

function serveOpenedFiles(appOrigin: string): void {
  protocol.handle(OPENED_FILE_SCHEME, async (request) => {
    const headers = { 'Access-Control-Allow-Origin': appOrigin };
    const filePath = openedFileLinks.take(request.url);
    if (!filePath) return new Response(null, { status: 404, headers });
    try {
      const { size } = await fs.promises.stat(filePath);
      const body = Readable.toWeb(fs.createReadStream(filePath)) as ReadableStream<Uint8Array>;
      return new Response(body, { headers: { ...headers, 'Content-Length': String(size) } });
    } catch (err) {
      logMainError('open_with_read_failed', err instanceof Error ? err : new Error(String(err)));
      return new Response(null, { status: 404, headers });
    }
  });
}

async function describeOpenedFiles(paths: readonly string[]): Promise<OpenedFile[]> {
  const files: OpenedFile[] = [];
  for (const p of paths) {
    try {
      if (!(await fs.promises.stat(p)).isFile()) throw new Error('Opened path is not a file');
      files.push({ name: path.basename(p), url: openedFileLinks.add(p) });
    } catch (err) {
      logMainError('open_with_read_failed', err instanceof Error ? err : new Error(String(err)));
    }
  }
  return files;
}

const queueOpenedPaths = createPathBatcher((paths) => {
  const win = mainWindow;
  if (!win || win.isDestroyed() || !rendererTakesFiles) {
    waitingPaths.push(...paths);
    return;
  }
  void describeOpenedFiles(paths).then((files) => {
    if (files.length > 0 && !win.isDestroyed()) win.webContents.send('opened-files', files);
  });
});

ipcMain.handle('opened-files:take', async () => {
  rendererTakesFiles = true;
  const paths = waitingPaths;
  waitingPaths = [];
  return describeOpenedFiles(paths);
});

function focusMainWindow(): void {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.focus();
}

function runCommand(file: string, args: string[]): Promise<void> {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true }, () => resolve());
  });
}

/**
 * The Windows installer starts the app with `--squirrel-install`, `--squirrel-updated`, … and expects it to
 * do its setup and quit: shortcuts, and here the "Open with" entries in Explorer.
 */
async function handleSquirrelEvent(event: string): Promise<void> {
  const exeName = path.basename(process.execPath);
  const updateExe = path.resolve(path.dirname(process.execPath), '..', 'Update.exe');
  if (event === '--squirrel-install' || event === '--squirrel-updated') {
    await runCommand(updateExe, [`--createShortcut=${exeName}`]);
    for (const args of registerOpenWithCommands(squirrelStubExe(process.execPath))) {
      await runCommand('reg.exe', args);
    }
  } else if (event === '--squirrel-uninstall') {
    await runCommand(updateExe, [`--removeShortcut=${exeName}`]);
    for (const args of unregisterOpenWithCommands()) await runCommand('reg.exe', args);
  }
  app.quit();
}

const installerEvent = process.platform === 'win32' ? squirrelEvent(process.argv) : null;
if (installerEvent && installerEvent !== '--squirrel-firstrun') {
  void handleSquirrelEvent(installerEvent);
} else if (!app.requestSingleInstanceLock()) {
  // Already running: the running app receives this launch's files through 'second-instance'.
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    queueOpenedPaths(photoPathsFromArgv(argv));
    focusMainWindow();
  });
  // macOS sends opened files as events, also before the app is ready.
  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    queueOpenedPaths([filePath]);
  });
  queueOpenedPaths(photoPathsFromArgv(process.argv));
  startApp();
}

function startApp(): void {
  main().catch(async (error: unknown) => {
    console.error(error);
    const err = error instanceof Error ? error : new Error(String(error));
    try {
      logMainError('main_startup_failure', err);
    } catch {
      // Intentionally ignore to avoid recursive crashes.
    }
    try {
      // A failed launch otherwise shows no window and logs only to a console nobody
      // sees — this is the one visible signal the user gets that something went wrong.
      if (isDatabaseUpdateError(err)) await offerBackupAfterFailedUpdate(err);
      else dialog.showErrorBox('MyAstroSky failed to start', err.message);
    } catch {
      // Best effort — if the dialog itself can't be shown (e.g. no display), there's
      // nothing more we can surface; fall through to exit below.
    }
    app.exit(1);
  });
}
