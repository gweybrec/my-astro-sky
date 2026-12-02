// @vitest-environment node
/**
 * The phone's backend, assembled by `createPhoneBackend` on fakes of the plugin objects: the backend contract
 * passes on it, and the pieces specific to the phone (the share sheet, the archive limit, the key) work.
 */
import Database from 'better-sqlite3';
import { unzipSync } from 'fflate';
import { afterAll, describe, expect, it } from 'vitest';
import type { FileSource } from '@myastrosky/core/backend';
import { FULL_BACKUP_OPTIONS } from '@myastrosky/core/backup-selection';
import { initSchema } from '@myastrosky/core/db/schema';
import { createBetterSqliteDb } from '../../server/sqlite-adapter';
import { createFakeConnection } from '../helpers/fake-sqlite-connection';
import {
  createPhoneBackend,
  MAX_WHOLE_FILE_BYTES,
  SHARE_CANCELED,
} from '@myastrosky/backend-local/phone-backend';
import { describeBackendContract } from '../helpers/backend-contract';
import {
  buildFixtures,
  installFakeInternet,
  releaseFakeInternet,
} from '../helpers/contract-shared';
import { makePhoneContractSetup, makePhonePlatform } from '../helpers/phone-contract-backend';

installFakeInternet();
afterAll(() => releaseFakeInternet());

describeBackendContract('phone backend over fake plugins', makePhoneContractSetup);

/** A sky can only be shared with a photo in it: one placed photo. */
async function addPhoto(backend: Awaited<ReturnType<typeof createPhoneBackend>>): Promise<void> {
  const fixtures = await buildFixtures(async () => undefined);
  await backend.photos.upload(fixtures.jpeg(), {
    correspondences: JSON.stringify([
      { pointIndex: 0, photoX: 1, photoY: 2, starHip: 32349, starName: 'Sirius' },
      { pointIndex: 1, photoX: 20, photoY: 15, starHip: 27989, starName: '' },
    ]),
  });
}

describe('createPhoneBackend', () => {
  it('creates the schema and the default categories at start-up', async () => {
    const { platform } = await makePhonePlatform();
    const backend = await createPhoneBackend(platform);
    expect((await backend.poiCategories.list()).length).toBeGreaterThan(0);
  });

  it('withoutUpdates exports a database the updates have not reached, and writes nothing to it', async () => {
    const raw = new Database(':memory:');
    await initSchema(createBetterSqliteDb(raw));
    raw
      .prepare(
        "INSERT INTO photos (id, filename, original_name, width, height) VALUES ('p1', 'p1.jpg', 'M42.jpg', 40, 30)",
      )
      .run();
    raw.exec('ALTER TABLE photos DROP COLUMN quarter_turns');
    raw.prepare('UPDATE schema_version SET version = 14').run();
    const { platform, fake } = await makePhonePlatform();
    platform.sqliteConnection = createFakeConnection({ raw });

    const backend = await createPhoneBackend(platform, { withoutUpdates: true });
    const saved = await backend.backup.exportToUser({ options: FULL_BACKUP_OPTIONS });

    const zip = unzipSync(fake.files.get(`MyAstroSky/${saved!.name}`)!);
    const manifest = JSON.parse(new TextDecoder().decode(zip['manifest.json']));
    expect(manifest.photos).toMatchObject([{ id: 'p1', originalName: 'M42.jpg' }]);
    expect(Object.keys(zip)).toEqual(expect.arrayContaining(['plans.json', 'poi-categories.json']));
    expect(raw.prepare('SELECT version FROM schema_version').get()).toEqual({ version: 14 });
    expect(raw.prepare('SELECT COUNT(*) AS n FROM poi_categories').get()).toEqual({ n: 0 });
  });

  it('a backup goes to Documents/MyAstroSky, never through the share sheet, and answers where it is', async () => {
    const { platform, fake, shared } = await makePhonePlatform();
    const backend = await createPhoneBackend(platform);
    const saved = await backend.backup.exportToUser({ photos: true } as never);
    expect(shared).toEqual([]);
    expect(saved?.name).toMatch(/^sky-export-.*.zip$/);
    expect(saved?.path).toBe(`Documents/MyAstroSky/${saved?.name}`);
    const bytes = fake.files.get(`MyAstroSky/${saved!.name}`)!;
    expect(bytes.length).toBeGreaterThan(0);
    expect(fake.maxDataLength).toBeLessThanOrEqual(Math.ceil((1024 * 1024) / 3) * 4);
  });

  it('a shared sky is written in the cache directory and the share sheet opens on its address', async () => {
    const { platform, fake, shared } = await makePhonePlatform();
    const backend = await createPhoneBackend(platform);
    await addPhoto(backend);
    await backend.sharedSkies.exportToUser({ senderName: 'Paul', includeGear: true });
    expect(shared).toHaveLength(1);
    expect(shared[0].uri).toContain('/exports/');
    expect(fake.files.get(`exports/${shared[0].name}`)!.length).toBeGreaterThan(0);
  });

  it('sharing removes the earlier exports, keeping only the file it shares', async () => {
    const { platform, fake, shared } = await makePhonePlatform();
    const backend = await createPhoneBackend(platform);
    await addPhoto(backend);
    fake.files.set('exports/MyAstroSky-old.zip', new Uint8Array([1]));
    fake.files.set('uploads/kept.jpg', new Uint8Array([1]));
    await backend.sharedSkies.exportToUser({ senderName: 'Paul', includeGear: true });
    await backend.sharedSkies.exportToUser({ senderName: 'Paul', includeGear: true });
    const exports = [...fake.files.keys()].filter((path) => path.startsWith('exports/'));
    expect(exports).toEqual([`exports/${shared[1].name}`]);
    expect(fake.files.has('uploads/kept.jpg')).toBe(true);
  });

  it('an export that fails while it is written leaves no file and shares nothing', async () => {
    const { platform, fake, shared } = await makePhonePlatform();
    const backend = await createPhoneBackend(platform);
    fake.failOnWrite = 1;
    await expect(
      backend.backup.exportToUser({ options: { includeSetups: true } }),
    ).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
    expect([...fake.files.keys()].filter((path) => /^(exports|MyAstroSky)\//.test(path))).toEqual(
      [],
    );
    expect(shared).toEqual([]);
  });

  it('closing the share sheet without a choice is not a failure; another share error is', async () => {
    const { platform } = await makePhonePlatform();
    let rejection = new Error(SHARE_CANCELED);
    platform.share = { share: async () => Promise.reject(rejection) };
    const backend = await createPhoneBackend(platform);
    await addPhoto(backend);
    const share = () => backend.sharedSkies.exportToUser({ senderName: 'Paul', includeGear: true });
    await expect(share()).resolves.toBeUndefined();
    rejection = new Error('No app can open this file');
    await expect(share()).rejects.toThrow('No app can open this file');
  });

  it('restores a ZIP backup by pieces, never reading the whole file', async () => {
    const { platform, fake } = await makePhonePlatform();
    const backend = await createPhoneBackend(platform);
    const saved = await backend.backup.exportToUser({
      options: { includeSetups: true },
      ids: [],
    } as never);
    const bytes = fake.files.get(`MyAstroSky/${saved!.name}`)!;
    const file: FileSource = {
      name: saved!.name,
      size: bytes.length,
      read: async () => {
        throw new Error('the whole file was read');
      },
      readRange: async (start, end) => bytes.slice(start, end),
    };
    const preview = await backend.backup.preview(file);
    expect(preview.images).toEqual([]);
    await expect(backend.backup.restore(file, {} as never)).resolves.toMatchObject({
      imported: 0,
    });
  });

  it('refuses a file read whole above the limit with BACKUP_TOO_LARGE, before reading it', async () => {
    expect(MAX_WHOLE_FILE_BYTES).toBe(300 * 1024 * 1024);
    const backend = await createPhoneBackend((await makePhonePlatform()).platform);
    let reads = 0;
    const file: FileSource = {
      name: 'photos.json',
      size: MAX_WHOLE_FILE_BYTES + 1,
      read: async () => {
        reads++;
        return new Uint8Array();
      },
    };
    await expect(backend.backup.preview(file)).rejects.toMatchObject({
      kind: 'invalid',
      code: 'BACKUP_TOO_LARGE',
    });
    expect(reads).toBe(0);
  });
});
