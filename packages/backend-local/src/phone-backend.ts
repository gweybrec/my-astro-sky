import { reportError } from '@myastrosky/core/platform/error-hook';
/**
 * Assembles the whole backend of the phone: the adapters over the plugin objects the shell passes in, the
 * schema and the default categories (as `server/app.ts` does at start-up), the services, and the local
 * backend on top. Nothing here imports a Capacitor package: the shell hands over the real plugins.
 */
import type { Backend } from '@myastrosky/core/backend';
import { initSchema } from '@myastrosky/core/db/schema';
import type { ImageCodec } from '@myastrosky/core/ports/image-codec';
import { createServices } from '@myastrosky/core/services/create-services';
import { openZipRanges } from '@myastrosky/core/zip-ranges';
import type { BundleWriter } from '@myastrosky/core/ports/bundle';
import { createZipWriter } from '@myastrosky/core/zip-writer';
import { createBrowserImageCodec } from './browser-image-codec';
import { createBundledCatalogs } from './bundled-catalogs';
import {
  createCapacitorBlobStore,
  createFileSink,
  writeFileInPieces,
  ensureDirectory,
  type CapacitorFilesystem,
} from './capacitor-blob-store';
import { createCapacitorSqliteDb, type CapacitorSqliteConnection } from './capacitor-sqlite-db';
import { createFetchHttpClient, type FetchLike, type FetchResponseLike } from './fetch-http-client';
import { createLocalBackend } from './local-backend';
import {
  createWebCryptoSecretCodec,
  type SecretKeyStore,
  type WebCryptoLike,
} from './webcrypto-secret-codec';

/** The largest file the phone reads whole (a `.json` backup); a ZIP backup is read by pieces, with no limit. */
export const MAX_WHOLE_FILE_BYTES = 300 * 1024 * 1024;

/** The largest photo the phone imports or solves: the desktop's upload limit; a raw file is decoded whole in memory. */
export const MAX_PHOTO_BYTES = 200 * 1024 * 1024;

/** The method of `@capacitor/share` that `saveFile` uses. */
export interface CapacitorShare {
  share(options: { title?: string; url?: string; dialogTitle?: string }): Promise<unknown>;
}

/** What the Share plugin rejects with when the share sheet is closed without a choice: the user's choice, not a failure. */
export const SHARE_CANCELED = 'Share canceled';

/**
 * Hands a file to the user through the share sheet, which takes a file address: the file is written in the cache
 * directory's `exports/` folder, then shared. Closing the sheet without a choice is not a failure.
 * The earlier exports are removed first, not after the share: the receiving app may still read the file then.
 */
export async function shareFile(
  platform: SharePlatform,
  name: string,
  bytes: Uint8Array,
): Promise<void> {
  const { filesystem, directories } = platform;
  const path = await emptiedExportPath(platform, name);
  await writeFileInPieces(filesystem, directories.cache, path, bytes, platform.blobPieceBytes);
  await shareExport(platform, name, path);
}

/**
 * Hands a ZIP archive to the user like `shareFile`, written to its file as `write` adds its entries: the archive is
 * never held in memory, so its size is only limited by the phone's free space. When `write` fails the file is removed
 * and nothing is shared.
 */
export async function shareArchive(
  platform: SharePlatform,
  name: string,
  write: (writer: BundleWriter) => Promise<void>,
): Promise<void> {
  const path = await emptiedExportPath(platform, name);
  await writeArchive(platform, platform.directories.cache, path, write);
  await shareExport(platform, name, path);
}

/** Writes a ZIP archive to `path` as `write` adds its entries; the file is removed when `write` fails or is cancelled. */
async function writeArchive(
  platform: Pick<PhonePlatform, 'filesystem' | 'blobPieceBytes'>,
  directory: string,
  path: string,
  write: (writer: BundleWriter) => Promise<void>,
): Promise<void> {
  const { filesystem } = platform;
  const sink = createFileSink(filesystem, directory, path, platform.blobPieceBytes);
  try {
    const zip = createZipWriter(sink);
    await write(zip.writer);
    await zip.finish();
    await sink.close();
  } catch (error) {
    await filesystem.deleteFile({ path, directory }).catch(() => undefined);
    throw error;
  }
}

/**
 * The folder of the phone's public Documents where backups go. The Filesystem plugin reaches no Download folder on
 * Android 11 and later (the app's minimum); in Documents the app may create and read back its own files.
 */
export const BACKUP_FOLDER = 'MyAstroSky';

/**
 * Writes a backup archive into `Documents/MyAstroSky/`, where the user finds it with the Files app and where the
 * restore's file picker reads it back; answers where it is (`Documents/MyAstroSky/<name>`). Nothing is left when
 * `write` fails or is cancelled.
 */
export async function saveBackupArchive(
  platform: Pick<PhonePlatform, 'filesystem' | 'blobPieceBytes'> & {
    directories: Pick<PhonePlatform['directories'], 'documents'>;
  },
  name: string,
  write: (writer: BundleWriter) => Promise<void>,
): Promise<{ path: string }> {
  const { filesystem, directories } = platform;
  await ensureDirectory(filesystem, directories.documents, BACKUP_FOLDER);
  const path = `${BACKUP_FOLDER}/${name}`;
  await writeArchive(platform, directories.documents, path, write);
  return { path: `Documents/${path}` };
}

/** What sharing a file needs of the platform. */
type SharePlatform = Pick<PhonePlatform, 'filesystem' | 'share' | 'blobPieceBytes'> & {
  directories: Pick<PhonePlatform['directories'], 'cache'>;
};

/** The path of the export `name` in the cache directory, once the earlier exports are removed. */
async function emptiedExportPath(platform: SharePlatform, name: string): Promise<string> {
  const { filesystem, directories } = platform;
  await ensureDirectory(filesystem, directories.cache, 'exports');
  const { files } = await filesystem.readdir({ path: 'exports', directory: directories.cache });
  for (const file of files) {
    await filesystem.deleteFile({ path: `exports/${file.name}`, directory: directories.cache });
  }
  return `exports/${name}`;
}

/** Opens the share sheet on a written export. */
async function shareExport(platform: SharePlatform, name: string, path: string): Promise<void> {
  const { uri } = await platform.filesystem.getUri({ path, directory: platform.directories.cache });
  try {
    await platform.share.share({ title: name, url: uri, dialogTitle: name });
  } catch (error) {
    if (!(error instanceof Error && error.message === SHARE_CANCELED)) throw error;
  }
}

/** The WebView's `fetch` (the one Capacitor patches), as far as the adapters use it. */
export type PlatformFetch = (
  url: string,
  init?: Parameters<FetchLike>[1],
) => Promise<FetchResponseLike & { ok: boolean; json(): Promise<unknown> }>;

export interface PhonePlatform {
  sqliteConnection: CapacitorSqliteConnection;
  filesystem: CapacitorFilesystem;
  /** `Capacitor.convertFileSrc`. */
  convertFileSrc: (uri: string) => string;
  share: CapacitorShare;
  fetch: PlatformFetch;
  crypto: WebCryptoLike;
  indexedDB: IDBFactory;
  /** Replaces the IndexedDB key store of the astrometry key (tests, where there is no IndexedDB). */
  keyStore?: SecretKeyStore;
  /** A new unique id (`crypto.randomUUID`). */
  newId: () => string;
  /** The clock, in milliseconds since the epoch. */
  now: () => number;
  /**
   * The Filesystem plugin's directories: a private one for pictures, the cache one for files to share, and the root of
   * the phone's public Documents folder, which holds the backups.
   */
  directories: { data: string; cache: string; documents: string };
  /** The app's own address, without a trailing slash (`''` for relative addresses): where `data/` and `gear/` are. */
  baseUrl: string;
  /** Bytes per piece when a file is written (default: the blob store's own). */
  blobPieceBytes?: number;
  /** Replaces the browser codec (the contract test passes the server's `sharp` one). */
  images?: ImageCodec;
}

/** The folder of picture files inside the data directory. */
const BLOB_FOLDER = 'uploads';

export interface PhoneBackendOptions {
  /**
   * Opens the database as it is, without its updates and without writing anything at start-up: for the full backup
   * the start-up error screen offers after a database update failed. Only that export is meant to run on it.
   */
  withoutUpdates?: boolean;
}

export async function createPhoneBackend(
  platform: PhonePlatform,
  options: PhoneBackendOptions = {},
): Promise<Backend> {
  const { filesystem, now, baseUrl, directories } = platform;

  const db = createCapacitorSqliteDb(platform.sqliteConnection);
  if (!options.withoutUpdates) await initSchema(db);

  const blobs = createCapacitorBlobStore({
    filesystem,
    convertFileSrc: platform.convertFileSrc,
    fetch: platform.fetch,
    directory: directories.data,
    folder: BLOB_FOLDER,
    pieceBytes: platform.blobPieceBytes,
  });
  await blobs.init();

  const catalogs = createBundledCatalogs({ fetch: platform.fetch, baseUrl });
  const services = createServices({
    db,
    newId: platform.newId,
    secrets: createWebCryptoSecretCodec({
      crypto: platform.crypto,
      indexedDB: platform.indexedDB,
      keyStore: platform.keyStore,
    }),
    env: () => undefined,
    platform: { isWindows: false },
    gearCatalog: await catalogs.gearCatalog(),
    images: platform.images ?? createBrowserImageCodec(),
    blobs,
    stars: catalogs.stars,
    http: createFetchHttpClient({ fetch: platform.fetch }),
    now,
    // Failures the services recover from (a poll, a fallback): kept in the phone's log, as the server's.
    log: (event, error, context) => {
      reportError(event, error, context);
    },
  });
  // First run: the default POI categories, before anything can list them.
  if (!options.withoutUpdates) await services.poiCategories.ensureDefaults();

  return createLocalBackend({
    services,
    files: { url: (fileName) => blobs.url(fileName) },
    starCatalogUrl: `${baseUrl}/data/stars.14.json`,
    openZip: openZipRanges,
    maxWholeFileBytes: MAX_WHOLE_FILE_BYTES,
    maxPhotoBytes: MAX_PHOTO_BYTES,
    saveArchive: (name, write) => shareArchive(platform, name, write),
    saveBackup: (name, write) => saveBackupArchive(platform, name, write),
    now: () => new Date(now()),
  });
}
