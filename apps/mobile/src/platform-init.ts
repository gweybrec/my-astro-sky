import { removeUserData } from '@myastrosky/core/platform/log-sanitize';
/**
 * What the phone app sets up before its first screen, in this order: the device storage, the language, the
 * backend, then the hooks the shared code calls (error reporter, log sink, device hints, gear catalogue, star search, constellation lines).
 * The saved colour theme is applied with the storage, so the first screen already has its colours.
 * Awaited by `main.ts` before the app is mounted. In a desktop browser (not a native platform) the same steps run
 * on the HTTP backend of the desktop's server and on `localStorage`, so a screen can be developed in a
 * phone-sized browser window.
 */
import { Capacitor } from '@capacitor/core';
import { configureI18n, getLang, t } from '@myastrosky/core/i18n/index';
import { configureStorage, storage } from '@myastrosky/core/platform/storage';
import { configureErrorReporter, reportError } from '@myastrosky/core/platform/error-hook';
import { configureLogSink, consoleLogSink } from '@myastrosky/core/platform/log';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { createErrorLog, type ErrorLog, type ErrorLogFilesystem } from './error-log';
import { configureDeviceHints } from '@myastrosky/core/platform/device-hints';
import { configureGearCatalogLoader } from '@myastrosky/core/platform/gear-loader';
import { configureStarSearch } from '@myastrosky/core/platform/star-search';
import { configureConstellationStyleLoader } from '@myastrosky/core/platform/constellation-style';
import type { KeyValueStore } from '@myastrosky/core/ports/key-value-store';
import { FULL_BACKUP_OPTIONS } from '@myastrosky/core/backup-selection';
import { setBackend } from '@myastrosky/app-state/backend';
import { createHttpBackend } from '@myastrosky/backend-http/http-backend';
import { createPreferencesStore } from '@myastrosky/backend-local/preferences-store';
import { applySavedTheme } from './app-theme';

/** The phone's error log; none in a browser, where errors go to the console only. */
let errorLog: ErrorLog | null = null;

/** The error log to share with a bug report, when there is one. */
export function phoneErrorLog(): ErrorLog | null {
  return errorLog;
}

/** The one place that decides which platform the app runs on. */
export const isNativePlatform = (): boolean => Capacitor.isNativePlatform();

/** The browser's localStorage, which can throw (private window, blocked site data). */
export function createLocalStorageStore(): KeyValueStore {
  return {
    get(key) {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, value);
      } catch {
        /* ignore */
      }
    },
    remove(key) {
      try {
        localStorage.removeItem(key);
      } catch {
        /* ignore */
      }
    },
  };
}

/**
 * Asks the WebView to keep its own storage when the phone runs low on space: it holds the encryption key of the
 * astrometry.net key and the photos waiting to be placed. Takes no space; the answer is not needed.
 */
export function requestPersistentStorage(
  manager: Pick<StorageManager, 'persist'> | undefined,
): void {
  void manager?.persist?.().catch(() => undefined);
}

async function createDeviceStorage(): Promise<KeyValueStore> {
  if (!isNativePlatform()) return createLocalStorageStore();
  const { Preferences } = await import('@capacitor/preferences');
  return createPreferencesStore(Preferences, (error) =>
    console.error('Preferences write failed', error),
  );
}

async function createBackend() {
  if (!isNativePlatform()) {
    return createHttpBackend({
      lang: getLang,
      saveFile: (name, blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.click();
        URL.revokeObjectURL(url);
      },
    });
  }
  const { createNativePhoneBackend } = await import('./phone-backend');
  return createNativePhoneBackend();
}

/**
 * After a database update failed at start-up (native only: the browser run's data is the server's): the full backup,
 * read from the database as the failed update left it, written to Documents/MyAstroSky. Answers the line that says
 * where it is.
 */
export async function saveBackupWithoutUpdates(): Promise<string> {
  const { createNativePhoneBackend } = await import('./phone-backend');
  const backend = await createNativePhoneBackend({ withoutUpdates: true });
  const photos = await backend.photos.listWithSizes();
  const saved = await backend.backup.exportToUser({ options: FULL_BACKUP_OPTIONS });
  return t('settings.exportDone', {
    n: String(photos.length),
    path: saved?.path ?? saved?.name ?? '',
  });
}

/** The five top-level tabs: a hardware back press there leaves the app, whatever the tab history holds. */
const TOP_LEVEL_PATHS = [
  '/tabs/sky',
  '/tabs/gallery',
  '/tabs/targets',
  '/tabs/plans',
  '/tabs/settings',
];

/** True when the back button must leave the app: a top-level tab is showing (sub-pages are left to the router). */
export function shouldExitOnBack(path: string): boolean {
  return TOP_LEVEL_PATHS.includes(path.replace(/\/+$/, ''));
}

interface BackRouter {
  currentRoute: { value: { path: string } };
}
type BackRegister = (priority: number, handler: (processNext: () => void) => void) => void;

/** Above Ionic's router (0) and below its overlays and menu (99, 100): runs only when nothing else took the press. */
const BACK_BUTTON_PRIORITY = 1;

/**
 * Native only. Ionic's own handler only walks the history back and Capacitor's App plugin listener bypasses its
 * default exit, so on a top-level tab (with no sheet or dialog open: those register above this priority) the app
 * has to leave by itself; elsewhere the press goes on to the router.
 */
export function installBackButton(router: BackRouter): void {
  if (!isNativePlatform()) return;
  document.addEventListener('ionBackButton', (event) => {
    const { register } = (event as CustomEvent<{ register: BackRegister }>).detail;
    register(BACK_BUTTON_PRIORITY, (processNext) => {
      if (shouldExitOnBack(router.currentRoute.value.path)) {
        void import('@capacitor/app').then(({ App }) => App.exitApp());
      } else {
        processNext();
      }
    });
  });
}

export async function initPlatform(): Promise<void> {
  // 1. The device storage, and the WebView's kept from being cleared; then the saved theme.
  configureStorage(await createDeviceStorage());
  if (isNativePlatform()) requestPersistentStorage(navigator.storage);
  applySavedTheme();

  // 2. The language: the stored one, else the phone's preferred languages; a change reloads the page.
  configureI18n({
    storedLang: () => storage().get('lang'),
    storeLang: (l) => storage().set('lang', l),
    preferredLanguages: () => navigator.languages,
    reload: () => location.reload(),
    onMissingKey: (k) => {
      if (import.meta.env.DEV) console.warn(`[i18n] Missing key: "${k}"`);
    },
  });

  document.documentElement.lang = getLang();

  // 3. The backend.
  setBackend(await createBackend());

  // 4. The hooks of the shared code, as the desktop's start-up sets them. An error goes to the console and, on the
  // phone, to its error log (`error-log.ts`), which the user shares from À propos.
  errorLog = isNativePlatform()
    ? createErrorLog({
        fs: Filesystem as unknown as ErrorLogFilesystem,
        directory: Directory.Data,
        version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '',
        platform: Capacitor.getPlatform(),
      })
    : null;
  configureErrorReporter((context, error, details, ticket) => {
    // The phone's system log keeps the console: the same cleaned text as the error log.
    const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
    console.error(`${context} [${ticket.code} ${ticket.ref}]`, removeUserData(text));
    void errorLog?.record(context, error, details, ticket);
  });
  // Debug and info messages print in development builds only.
  configureLogSink(import.meta.env.DEV ? consoleLogSink : null);
  configureDeviceHints(() => (typeof navigator !== 'undefined' ? navigator : {}));
  configureGearCatalogLoader(async (type) =>
    (await import('@myastrosky/app-state/api')).getGearCatalog(type),
  );
  configureStarSearch(async (query, limit) =>
    (await import('@myastrosky/app-state/api')).searchStarsAPI(query, limit),
  );
  configureConstellationStyleLoader(async (style) =>
    (await import('./catalogs')).loadConstellationStyle(style),
  );

  // 5. The photos of an import not saved yet, kept on the phone: the list is as it was when the app was left.
  await restoreImport(typeof indexedDB === 'undefined' ? undefined : indexedDB);
}

/** Keeps the import list in the WebView's database and reads it back; a failure leaves it empty, never stops start-up. */
export async function restoreImport(factory: IDBFactory | undefined): Promise<void> {
  if (!factory) return;
  const { configurePendingStore, createIndexedDbPendingStore, restorePendingPhotos } =
    await import('./pending-photos');
  configurePendingStore(createIndexedDbPendingStore(factory));
  try {
    await restorePendingPhotos();
  } catch (error) {
    reportError('platform-init.restoreImport', error);
  }
}
