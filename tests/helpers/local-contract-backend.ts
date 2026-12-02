/**
 * Builds the local backend on an in-memory database, for the backend contract: the real services, the
 * server's `sharp` codec (so thumbnails equal the HTTP run's), a blob store in memory, the star catalogues
 * and the built-in gear from the repository, and the outgoing network answered by the recorded files.
 */
import Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import { createLocalBackend } from '@myastrosky/backend-local/local-backend';
import { openZipRanges } from '@myastrosky/core/zip-ranges';
import { createZipWriter } from '@myastrosky/core/zip-writer';
import type { BundleWriter } from '@myastrosky/core/ports/bundle';
import { initSchema } from '@myastrosky/core/db/schema';
import type { SqlDb } from '@myastrosky/core/ports/sql-db';
import { createServices } from '@myastrosky/core/services/create-services';
import type { ContractSetup } from '@myastrosky/core/testing/backend-contract';
import { loadBuiltInGearCatalog } from '../../server/gear-catalog';
import { createFetchHttpClient } from '../../server/http-client';
import { createSharpImageCodec } from '../../server/image-codec';
import { createBetterSqliteDb } from '../../server/sqlite-adapter';
import { loadDeepCatalog } from '../../server/star-search';
import { buildFixtures, fileSource, resetFakeInternet } from './contract-shared';
import { memoryBlobStore } from './fake-image-io';

export interface LocalContractOptions {
  /** Wraps the database (the asynchronous or the counting one). */
  wrapDb?: (db: SqlDb) => SqlDb;
}

/** A backend with nothing stored, and the database under it. */
export async function makeLocalContractSetup(
  options: LocalContractOptions = {},
): Promise<ContractSetup & { db: SqlDb }> {
  const sqlite = new Database(':memory:');
  const db = (options.wrapDb ?? ((d) => d))(createBetterSqliteDb(sqlite));
  await initSchema(db);
  resetFakeInternet();

  const services = createServices({
    db,
    newId: uuidv4,
    secrets: {
      canEncrypt: () => false,
      encrypt: async (s) => s,
      decrypt: async (s) => s,
      isEncrypted: () => false,
    },
    env: () => undefined,
    platform: { isWindows: process.platform === 'win32' },
    gearCatalog: loadBuiltInGearCatalog(),
    images: createSharpImageCodec(),
    blobs: memoryBlobStore(),
    stars: loadDeepCatalog,
    http: createFetchHttpClient(),
    now: () => Date.now(),
  });

  const saved: { name: string; bytes: Uint8Array }[] = [];
  const keepArchive = async (name: string, write: (writer: BundleWriter) => Promise<void>) => {
    const pieces: Uint8Array[] = [];
    const zip = createZipWriter({ append: async (piece) => void pieces.push(piece) });
    await write(zip.writer);
    await zip.finish();
    saved.push({ name, bytes: new Uint8Array(Buffer.concat(pieces)) });
  };
  const backend = createLocalBackend({
    services,
    files: { url: (fileName) => `/uploads/${fileName}` },
    starCatalogUrl: '/data/stars-deep.json',
    openZip: openZipRanges,
    saveArchive: keepArchive,
    saveBackup: async (name, write) => {
      await keepArchive(name, write);
      return { path: `Documents/MyAstroSky/${name}` };
    },
    now: () => new Date(),
  });

  const fixtures = await buildFixtures(async () => {
    const last = saved[saved.length - 1];
    return last ? fileSource(last.name, last.bytes) : undefined;
  });
  return { backend, fixtures, db };
}
