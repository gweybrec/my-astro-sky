/**
 * Observatories: the user's named observing sites (position, ground elevation, eye height, the sky region visible
 * from there, time zone and terrain horizon). Plans and photos point at one by id. An observatory a plan uses cannot
 * be deleted; deleting one clears it from the photos that pointed at it. Moving one, or changing its eye height,
 * clears its horizon unless a new one comes with the change.
 */
import type { ErrorCode } from '../domain/error-codes';
import { DomainError } from '../domain/errors';
import {
  DEFAULT_OBSERVATORY_EYE_HEIGHT_M,
  type ObservatoryChanges,
  type ObservatoryData,
  type ObservatoryInput,
} from '../domain/observatories';
import type { HorizonProfile } from '../horizon-io';
import { isKnownTimeZone } from '../goto-init';
import type { SqlDb, SqlStatement } from '../ports/sql-db';

export interface ObservatoryServiceDeps {
  db: SqlDb;
  /** Makes a unique id; the service prefixes it with `obs-`. */
  newId: () => string;
}

export interface ObservatoryService {
  /** Every observatory ordered by position. */
  list(): Promise<ObservatoryData[]>;
  /**
   * Creates an observatory at the end of the list. Throws `invalid`: `MISSING_NAME`, `INVALID_LAT_LON` for a
   * position that is not a number or out of range, `OBSERVATORY_FIELD_INVALID` for a bad elevation or eye height.
   */
  create(input: ObservatoryInput): Promise<{ id: string }>;
  /** Changes the fields that are given; checks them as `create` does. Throws `notFound` (`OBSERVATORY_NOT_FOUND`). */
  update(id: string, changes: ObservatoryChanges): Promise<void>;
  /**
   * Removes an observatory and clears it from the photos that point at it. Throws `notFound`
   * (`OBSERVATORY_NOT_FOUND`), or `conflict` (`OBSERVATORY_IN_USE`) while a plan uses it.
   */
  remove(id: string): Promise<void>;
  /** Removes every observatory, clears them from photos and plans, and returns how many there were. */
  removeAll(): Promise<number>;
  /** Writes observatories from a backup file, replacing the ones with the same id, without the checks of `create`. */
  importMany(items: readonly ObservatoryData[]): Promise<void>;
}

interface ObservatoryRow {
  id: string;
  name: string;
  lat: number;
  lon: number;
  elevation_m: number | null;
  elevation_manual: number;
  eye_height_m: number;
  sky_region_id: string | null;
  position: number;
  time_zone: string | null;
  horizon_json: string | null;
}

const NAME_MAX = 80;
const SELECT_ALL = 'SELECT * FROM observatories ORDER BY position ASC, rowid ASC';
const SELECT_ONE = 'SELECT * FROM observatories WHERE id = ?';
const UPSERT = `INSERT OR REPLACE INTO observatories
  (id, name, lat, lon, elevation_m, elevation_manual, eye_height_m, sky_region_id, position, time_zone, horizon_json)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

/** A stored horizon read back, or null when there is none or it cannot be read. */
function readHorizon(json: string | null): HorizonProfile | null {
  if (!json) return null;
  try {
    const h = JSON.parse(json) as HorizonProfile;
    return h && Array.isArray(h.alts) ? h : null;
  } catch {
    return null;
  }
}

function rowToApi(r: ObservatoryRow): ObservatoryData {
  return {
    id: r.id,
    name: r.name,
    lat: r.lat,
    lon: r.lon,
    elevationM: r.elevation_m ?? null,
    elevationManual: r.elevation_manual === 1,
    eyeHeightM: r.eye_height_m,
    skyRegionId: r.sky_region_id ?? null,
    timeZone: r.time_zone ?? null,
    horizon: readHorizon(r.horizon_json),
    position: r.position,
  };
}

function upsert(r: ObservatoryRow): SqlStatement {
  return {
    sql: UPSERT,
    params: [
      r.id,
      r.name,
      r.lat,
      r.lon,
      r.elevation_m,
      r.elevation_manual,
      r.eye_height_m,
      r.sky_region_id,
      r.position,
      r.time_zone,
      r.horizon_json,
    ],
  };
}

const invalid = (message: string, code: ErrorCode) => new DomainError('invalid', message, { code });
const notFound = () =>
  new DomainError('notFound', 'Observatory not found', { code: 'OBSERVATORY_NOT_FOUND' });

function checkName(name: unknown): string {
  if (typeof name !== 'string' || name.trim().length === 0) {
    throw new DomainError('invalid', 'name is required', {
      code: 'MISSING_NAME',
      body: { error: 'name is required', code: 'MISSING_NAME' },
    });
  }
  return name.trim().slice(0, NAME_MAX);
}

function checkLatLon(lat: unknown, lon: unknown): void {
  const ok =
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180;
  if (!ok) throw invalid('lat must be in -90..90 and lon in -180..180', 'INVALID_LAT_LON');
}

/** A ground elevation: null, or a number between the Dead Sea shore and the top of Everest (with margin). */
function checkElevation(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < -500 || value > 9000) {
    throw invalid('elevationM must be null or between -500 and 9000', 'OBSERVATORY_FIELD_INVALID');
  }
  return Math.round(value);
}

function checkEyeHeight(value: unknown): number {
  if (value === undefined) return DEFAULT_OBSERVATORY_EYE_HEIGHT_M;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    throw invalid('eyeHeightM must be between 0 and 100', 'OBSERVATORY_FIELD_INVALID');
  }
  return value;
}

function checkRegionId(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** A time zone: null (the device's), or a name this engine knows. */
function checkTimeZone(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !isKnownTimeZone(value)) {
    throw invalid('timeZone must be null or a known time zone', 'OBSERVATORY_FIELD_INVALID');
  }
  return value;
}

/** A horizon as stored: null, or a profile with its altitudes (JSON). */
function checkHorizon(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const h = value as Partial<HorizonProfile>;
  const ok =
    typeof h === 'object' &&
    Array.isArray(h.alts) &&
    h.alts.length > 0 &&
    h.alts.every((a) => typeof a === 'number' && Number.isFinite(a)) &&
    typeof h.azStepDeg === 'number' &&
    h.azStepDeg > 0;
  if (!ok) throw invalid('horizon must be null or a horizon profile', 'OBSERVATORY_FIELD_INVALID');
  return JSON.stringify(value);
}

export function createObservatoryService(deps: ObservatoryServiceDeps): ObservatoryService {
  const { db, newId } = deps;

  return {
    async list() {
      return (await db.all<ObservatoryRow>(SELECT_ALL)).map(rowToApi);
    },

    async create(input) {
      const i = (input ?? {}) as unknown as Record<string, unknown>;
      const name = checkName(i.name);
      checkLatLon(i.lat, i.lon);
      const elevation = checkElevation(i.elevationM);
      const eye = checkEyeHeight(i.eyeHeightM);
      const timeZone = checkTimeZone(i.timeZone);
      const horizon = checkHorizon(i.horizon);
      const id = `obs-${newId()}`;
      // One statement: the new observatory goes after the existing ones.
      await db.run(
        `INSERT INTO observatories
          (id, name, lat, lon, elevation_m, elevation_manual, eye_height_m, sky_region_id, time_zone, horizon_json,
           position)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(MAX(position) + 1, 0) FROM observatories`,
        [
          id,
          name,
          i.lat as number,
          i.lon as number,
          elevation,
          i.elevationManual === true ? 1 : 0,
          eye,
          checkRegionId(i.skyRegionId),
          timeZone,
          horizon,
        ],
      );
      return { id };
    },

    async update(id, changes) {
      const c = (changes ?? {}) as Record<string, unknown>;
      const existing = await db.get<ObservatoryRow>(SELECT_ONE, [id]);
      if (!existing) throw notFound();
      const lat = 'lat' in c ? c.lat : existing.lat;
      const lon = 'lon' in c ? c.lon : existing.lon;
      checkLatLon(lat, lon);
      const eyeHeight = 'eyeHeightM' in c ? checkEyeHeight(c.eyeHeightM) : existing.eye_height_m;
      // The horizon no longer matches a site that moved or an eye at another height.
      const stale =
        lat !== existing.lat || lon !== existing.lon || eyeHeight !== existing.eye_height_m;
      const row: ObservatoryRow = {
        id,
        name: 'name' in c ? checkName(c.name) : existing.name,
        lat: lat as number,
        lon: lon as number,
        elevation_m: 'elevationM' in c ? checkElevation(c.elevationM) : existing.elevation_m,
        elevation_manual:
          'elevationManual' in c ? (c.elevationManual === true ? 1 : 0) : existing.elevation_manual,
        eye_height_m: eyeHeight,
        sky_region_id: 'skyRegionId' in c ? checkRegionId(c.skyRegionId) : existing.sky_region_id,
        time_zone: 'timeZone' in c ? checkTimeZone(c.timeZone) : existing.time_zone,
        horizon_json:
          'horizon' in c ? checkHorizon(c.horizon) : stale ? null : existing.horizon_json,
        position:
          typeof c.position === 'number' && Number.isFinite(c.position)
            ? c.position
            : existing.position,
      };
      const { sql, params } = upsert(row);
      await db.run(sql, params);
    },

    async remove(id) {
      await db.transaction(async (tx) => {
        const existing = await tx.get<{ id: string }>('SELECT id FROM observatories WHERE id = ?', [
          id,
        ]);
        if (!existing) throw notFound();
        const used = await tx.get<{ n: number }>(
          'SELECT COUNT(*) AS n FROM plans WHERE observatory_id = ?',
          [id],
        );
        if ((used?.n ?? 0) > 0) {
          throw new DomainError('conflict', 'Observatory used by a plan', {
            code: 'OBSERVATORY_IN_USE',
          });
        }
        await tx.run('UPDATE photos SET observatory_id = NULL WHERE observatory_id = ?', [id]);
        await tx.run('DELETE FROM observatories WHERE id = ?', [id]);
      });
    },

    async removeAll() {
      const count =
        (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM observatories'))?.n ?? 0;
      await db.batch([
        { sql: 'UPDATE photos SET observatory_id = NULL WHERE observatory_id IS NOT NULL' },
        { sql: 'UPDATE plans SET observatory_id = NULL WHERE observatory_id IS NOT NULL' },
        { sql: 'DELETE FROM observatories' },
      ]);
      return count;
    },

    async importMany(items) {
      if (items.length === 0) return;
      await db.batch(
        items.map((o) =>
          upsert({
            id: o.id,
            name: String(o.name ?? '').slice(0, NAME_MAX),
            lat: o.lat,
            lon: o.lon,
            elevation_m: o.elevationM ?? null,
            elevation_manual: o.elevationManual ? 1 : 0,
            eye_height_m:
              typeof o.eyeHeightM === 'number' ? o.eyeHeightM : DEFAULT_OBSERVATORY_EYE_HEIGHT_M,
            sky_region_id: o.skyRegionId ?? null,
            position: typeof o.position === 'number' ? o.position : 0,
            time_zone: typeof o.timeZone === 'string' && o.timeZone ? o.timeZone : null,
            horizon_json: o.horizon ? JSON.stringify(o.horizon) : null,
          }),
        ),
      );
    },
  };
}
