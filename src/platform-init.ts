import { configureI18n } from '@myastrosky/core/i18n/index';
import { configureStorage } from '@myastrosky/core/platform/storage';
import { configureErrorReporter } from '@myastrosky/core/platform/error-hook';
import { configureLogSink, consoleLogSink } from '@myastrosky/core/platform/log';
import { configureDeviceHints } from '@myastrosky/core/platform/device-hints';
import { configureGearCatalogLoader } from '@myastrosky/core/platform/gear-loader';
import { configureStarSearch } from '@myastrosky/core/platform/star-search';
import { configureConstellationStyleLoader } from '@myastrosky/core/platform/constellation-style';
import type { KeyValueStore } from '@myastrosky/core/ports/key-value-store';
import { createHttpBackend } from '@myastrosky/backend-http/http-backend';
import { setBackend } from '@myastrosky/app-state/backend';
import { getLang } from '@myastrosky/core/i18n/index';
import { reportUnknownRendererError } from './error-reporter';
import { downloadFromUrl, saveBlob } from './file-utils';

/**
 * The browser's localStorage, which can throw (private window, blocked site data). Reads and removals swallow it;
 * a write lets it through, so that a full storage reaches the caller's error report.
 */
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
      localStorage.setItem(key, value);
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

configureI18n({
  storedLang: () => localStorage.getItem('lang'),
  storeLang: (l) => localStorage.setItem('lang', l),
  preferredLanguages: () => navigator.languages,
  reload: () => location.reload(),
  onMissingKey: (k) => {
    if (import.meta.env.DEV) console.warn(`[i18n] Missing key: "${k}"`);
  },
});

configureStorage(createLocalStorageStore());
configureErrorReporter((context, error, details, ticket) => {
  reportUnknownRendererError(context, error, details, ticket);
});
// Debug and info messages print in development builds only.
configureLogSink(import.meta.env.DEV ? consoleLogSink : null);
configureDeviceHints(() => (typeof navigator !== 'undefined' ? navigator : {}));
// `src/api` is imported lazily so that start-up does not load it before a test's mock applies.
configureGearCatalogLoader(async (type) => (await import('./api')).getGearCatalog(type));
configureStarSearch(async (query, limit) => (await import('./api')).searchStarsAPI(query, limit));
// The constellation lines come from the desktop's star catalogue module, loaded lazily for the same reason.
configureConstellationStyleLoader(async (style) =>
  (await import('./star-catalog')).loadConstellationStyle(style),
);

// The desktop and the web build run on the HTTP backend; the phone installs its own at start-up.
setBackend(
  createHttpBackend({
    lang: getLang,
    // The desktop app says where the user saved it; a browser does not.
    saveFile: (name, blob) => saveBlob(blob, name),
    // A shared sky can weigh gigabytes: the browser downloads it itself, straight to disk.
    downloadUrl: (url, name) => downloadFromUrl(url, name),
  }),
);
