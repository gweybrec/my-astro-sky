// @vitest-environment node
/**
 * The observatory service on a private in-memory database.
 */
import Database from 'better-sqlite3';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { initSchema } from '@myastrosky/core/db/schema';
import { DomainError, isDomainError } from '@myastrosky/core/domain/errors';
import {
  createObservatoryService,
  type ObservatoryService,
} from '@myastrosky/core/services/observatories';
import type { SqlDb } from '@myastrosky/core/ports/sql-db';
import { createBetterSqliteDb } from '../../server/sqlite-adapter';
import { SQL_ADAPTERS } from '../helpers/sql-adapters';

const garden = { name: 'Jardin', lat: 48.58, lon: 7.75 };

describe.each(SQL_ADAPTERS)('ObservatoryService (%s)', (_adapter, wrap) => {
  let conn: Database.Database;
  let db: SqlDb;
  let svc: ObservatoryService;
  let counter: number;

  beforeEach(async () => {
    conn = new Database(':memory:');
    db = wrap(createBetterSqliteDb(conn));
    await initSchema(db);
    counter = 0;
    svc = createObservatoryService({ db, newId: () => `id${++counter}` });
  });
  afterEach(() => conn.close());

  const rejection = async (p: Promise<unknown>): Promise<DomainError> => {
    try {
      await p;
    } catch (e) {
      expect(isDomainError(e)).toBe(true);
      return e as DomainError;
    }
    throw new Error('expected the promise to reject');
  };

  it('creates an observatory with the defaults, at the end of the list', async () => {
    expect(await svc.create(garden)).toEqual({ id: 'obs-id1' });
    expect(
      await svc.create({ name: '  Donon  ', lat: 48.51, lon: 7.16, elevationM: 727.4 }),
    ).toEqual({
      id: 'obs-id2',
    });
    expect(await svc.list()).toEqual([
      {
        id: 'obs-id1',
        name: 'Jardin',
        lat: 48.58,
        lon: 7.75,
        elevationM: null,
        elevationManual: false,
        eyeHeightM: 1.7,
        skyRegionId: null,
        timeZone: null,
        horizon: null,
        position: 0,
      },
      {
        id: 'obs-id2',
        name: 'Donon',
        lat: 48.51,
        lon: 7.16,
        elevationM: 727,
        elevationManual: false,
        eyeHeightM: 1.7,
        skyRegionId: null,
        timeZone: null,
        horizon: null,
        position: 1,
      },
    ]);
  });

  it('refuses a missing name, a bad position and a bad elevation or eye height', async () => {
    expect((await rejection(svc.create({ ...garden, name: ' ' }))).code).toBe('MISSING_NAME');
    expect((await rejection(svc.create({ ...garden, lat: 91 }))).code).toBe('INVALID_LAT_LON');
    expect((await rejection(svc.create({ ...garden, lon: Number.NaN }))).code).toBe(
      'INVALID_LAT_LON',
    );
    expect((await rejection(svc.create({ ...garden, elevationM: 99999 }))).code).toBe(
      'OBSERVATORY_FIELD_INVALID',
    );
    expect((await rejection(svc.create({ ...garden, eyeHeightM: -1 }))).code).toBe(
      'OBSERVATORY_FIELD_INVALID',
    );
    expect(await svc.list()).toEqual([]);
  });

  it('changes only the fields that are sent', async () => {
    const { id } = await svc.create({ ...garden, elevationM: 142 });
    await svc.update(id, { elevationM: 150, elevationManual: true, skyRegionId: 'region-1' });
    const [o] = await svc.list();
    expect(o).toMatchObject({
      name: 'Jardin',
      lat: 48.58,
      elevationM: 150,
      elevationManual: true,
      skyRegionId: 'region-1',
    });
    await svc.update(id, { skyRegionId: null, name: 'Balcon' });
    expect((await svc.list())[0]).toMatchObject({
      name: 'Balcon',
      skyRegionId: null,
      elevationM: 150,
    });
    expect((await rejection(svc.update(id, { lat: -100 }))).code).toBe('INVALID_LAT_LON');
    expect((await rejection(svc.update('nope', { name: 'x' }))).code).toBe('OBSERVATORY_NOT_FOUND');
  });

  it('refuses to delete an observatory a plan uses, and clears it from photos on delete', async () => {
    const { id } = await svc.create(garden);
    conn
      .prepare(
        "INSERT INTO plans (id, name, position, created_at, observatory_id) VALUES ('p1', 'Plan', 0, '2026-01-01', ?)",
      )
      .run(id);
    conn
      .prepare(
        "INSERT INTO photos (id, filename, original_name, width, height, observatory_id) VALUES ('ph1', 'a.jpg', 'a.jpg', 1, 1, ?)",
      )
      .run(id);
    const refused = await rejection(svc.remove(id));
    expect(refused.kind).toBe('conflict');
    expect(refused.code).toBe('OBSERVATORY_IN_USE');

    conn.prepare('UPDATE plans SET observatory_id = NULL').run();
    await svc.remove(id);
    expect(await svc.list()).toEqual([]);
    expect(conn.prepare('SELECT observatory_id FROM photos').get()).toEqual({
      observatory_id: null,
    });
    expect((await rejection(svc.remove(id))).code).toBe('OBSERVATORY_NOT_FOUND');
  });

  it('removes every observatory and clears them from plans and photos', async () => {
    const a = await svc.create(garden);
    await svc.create({ ...garden, name: 'B' });
    conn
      .prepare(
        "INSERT INTO plans (id, name, position, created_at, observatory_id) VALUES ('p1', 'Plan', 0, '2026-01-01', ?)",
      )
      .run(a.id);
    expect(await svc.removeAll()).toBe(2);
    expect(await svc.list()).toEqual([]);
    expect(conn.prepare('SELECT observatory_id FROM plans').get()).toEqual({
      observatory_id: null,
    });
  });

  it('keeps a time zone and a horizon, and clears the horizon when the site moves or the eye height changes', async () => {
    const horizon = {
      lat: 48.58,
      lon: 7.75,
      obsHeightM: 1.7,
      azStepDeg: 90,
      alts: [1, 2, 3, 4],
      source: 'auto' as const,
    };
    const { id } = await svc.create({ ...garden, timeZone: 'Europe/Paris', horizon });
    expect((await svc.list())[0]).toMatchObject({ timeZone: 'Europe/Paris', horizon });
    // A rename keeps the horizon.
    await svc.update(id, { name: 'Balcon' });
    expect((await svc.list())[0].horizon).toEqual(horizon);
    await svc.update(id, { eyeHeightM: 3 });
    expect((await svc.list())[0].horizon).toBeNull();
    await svc.update(id, { horizon });
    await svc.update(id, { lat: 48.6 });
    expect((await svc.list())[0].horizon).toBeNull();
    // A move that brings its own horizon keeps it.
    await svc.update(id, { lat: 48.7, horizon });
    expect((await svc.list())[0]).toMatchObject({ lat: 48.7, horizon });
    await svc.update(id, { timeZone: null });
    expect((await svc.list())[0].timeZone).toBeNull();
    expect((await rejection(svc.update(id, { timeZone: 'Mars/Olympus' }))).code).toBe(
      'OBSERVATORY_FIELD_INVALID',
    );
    expect((await rejection(svc.update(id, { horizon: { ...horizon, alts: [] } }))).code).toBe(
      'OBSERVATORY_FIELD_INVALID',
    );
  });

  it('imports observatories as given, replacing the one with the same id', async () => {
    await svc.importMany([
      {
        id: 'obs-x',
        name: 'Importé',
        lat: 1,
        lon: 2,
        elevationM: 3,
        elevationManual: true,
        eyeHeightM: 1.5,
        skyRegionId: 'region-9',
        timeZone: null,
        horizon: null,
        position: 4,
      },
    ]);
    await svc.importMany([
      {
        id: 'obs-x',
        name: 'Remplacé',
        lat: 1,
        lon: 2,
        elevationM: null,
        elevationManual: false,
        eyeHeightM: 1.7,
        skyRegionId: null,
        timeZone: null,
        horizon: null,
        position: 4,
      },
    ]);
    expect(await svc.list()).toEqual([
      {
        id: 'obs-x',
        name: 'Remplacé',
        lat: 1,
        lon: 2,
        elevationM: null,
        elevationManual: false,
        eyeHeightM: 1.7,
        skyRegionId: null,
        timeZone: null,
        horizon: null,
        position: 4,
      },
    ]);
  });
});
