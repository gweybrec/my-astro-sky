import { configureErrorReporter } from '@myastrosky/core/platform/error-hook';
// @vitest-environment node
/**
 * The photo service, data part, on a private in-memory database, on both SQL adapters.
 */
import Database from 'better-sqlite3';
import sharp from 'sharp';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { initSchema } from '@myastrosky/core/db/schema';
import { DomainError, isDomainError } from '@myastrosky/core/domain/errors';
import type { NewPhotoInput, UploadFields } from '@myastrosky/core/domain/photos';
import type { SqlDb } from '@myastrosky/core/ports/sql-db';
import {
  ALLOWED_PHOTO_EXTENSIONS,
  MAX_CORRESPONDENCES,
  THUMB_QUALITY,
  THUMB_SIZE,
  thumbnailNameOf,
  mediumNameOf,
  MEDIUM_SIZE,
  MEDIUM_QUALITY,
  createPhotoService,
  photoNotFound,
  sanitizeIntegrationRows,
  sanitizePois,
  type PhotoService,
} from '@myastrosky/core/services/photos';
import { createBetterSqliteDb } from '../../server/sqlite-adapter';
import { fakeImageCodec, memoryBlobStore } from '../helpers/fake-image-io';
import { SQL_ADAPTERS } from '../helpers/sql-adapters';
import { countingSqlDb, type CountingSqlDb } from '../helpers/counting-sql-db';

// ─── The two functions this service replaces, as they were ───────────────────

/** The old `server/routes/shared.ts` function: maps each row and keeps the invalid ones as zeros. */
function oldRouteSanitize(input: unknown) {
  if (!Array.isArray(input)) return [];
  return input.map((entry: any) => ({
    frames:
      Number.isInteger(Number(entry?.frames)) && Number(entry?.frames) >= 1
        ? Number(entry.frames)
        : 0,
    seconds:
      Number.isInteger(Number(entry?.seconds)) && Number(entry?.seconds) >= 1
        ? Number(entry.seconds)
        : 0,
    filter: typeof entry?.filter === 'string' ? entry.filter.trim() : '',
  }));
}

/**
 * The old private `server/db.ts` function: maps, then drops the invalid rows. Ran on every write and read. Since
 * rows may have no filter (a header without FILTER), and since a partial row ("N/A × 10 s", a filter alone) is kept,
 * only a row with nothing in it is dropped now; a negative count reads as not given.
 */
function oldDbSanitize(rows: any) {
  if (!Array.isArray(rows)) return [];
  const whole = (v: unknown) => (Number.isInteger(Number(v)) && Number(v) >= 0 ? Number(v) : 0);
  return rows
    .map((entry: any) => ({
      frames: whole(entry?.frames),
      seconds: whole(entry?.seconds),
      filter: typeof entry?.filter === 'string' ? entry.filter.trim() : '',
    }))
    .filter((entry) => entry.frames >= 1 || entry.seconds >= 1 || entry.filter !== '');
}

const INTEGRATION_INPUTS: [string, unknown][] = [
  ['a valid row', [{ frames: 10, seconds: 120, filter: 'L' }]],
  [
    'two valid rows',
    [
      { frames: 3, seconds: 60, filter: 'R' },
      { frames: 4, seconds: 90, filter: 'Ha' },
    ],
  ],
  ['frames 0', [{ frames: 0, seconds: 60, filter: 'L' }]],
  ['seconds 0', [{ frames: 5, seconds: 0, filter: 'L' }]],
  ['negative frames', [{ frames: -3, seconds: 60, filter: 'L' }]],
  ['negative seconds', [{ frames: 3, seconds: -60, filter: 'L' }]],
  ['fractional frames', [{ frames: 3.5, seconds: 60, filter: 'L' }]],
  ['fractional seconds', [{ frames: 3, seconds: 0.5, filter: 'L' }]],
  ['numeric strings', [{ frames: '12', seconds: '300', filter: 'O3' }]],
  ['a non-numeric string', [{ frames: 'abc', seconds: 60, filter: 'L' }]],
  ['a blank frames string', [{ frames: '', seconds: 60, filter: 'L' }]],
  ['null frames', [{ frames: null, seconds: 60, filter: 'L' }]],
  ['an empty filter', [{ frames: 3, seconds: 60, filter: '' }]],
  ['a blank filter', [{ frames: 3, seconds: 60, filter: '   ' }]],
  ['a padded filter', [{ frames: 3, seconds: 60, filter: '  OIII  ' }]],
  ['a numeric filter', [{ frames: 3, seconds: 60, filter: 5 }]],
  ['a missing filter', [{ frames: 3, seconds: 60 }]],
  ['null entries', [null, { frames: 1, seconds: 1, filter: 'L' }]],
  ['non-object entries', ['x', 4, true, { frames: 2, seconds: 2, filter: 'G' }]],
  ['an empty object', [{}]],
  ['only a filter', [{ frames: 0, seconds: 0, filter: 'Ha' }]],
  ['nothing at all', [{ frames: 0, seconds: 0, filter: '  ' }]],
  ['an empty array', []],
  ['a string', 'not an array'],
  ['an object', { frames: 3, seconds: 60, filter: 'L' }],
  ['null', null],
  ['undefined', undefined],
  [
    'valid and invalid mixed',
    [
      { frames: 18, seconds: 240, filter: 'OIII' },
      { frames: 0, seconds: 100, filter: 'R' },
      { frames: 4, seconds: 0, filter: 'G' },
      { frames: 3, seconds: 120, filter: ' ' },
    ],
  ],
];

describe('sanitizeIntegrationRows (the one function that replaces two)', () => {
  it('has at least twenty inputs in its table', () => {
    expect(INTEGRATION_INPUTS.length).toBeGreaterThanOrEqual(20);
  });

  it.each(INTEGRATION_INPUTS)(
    'returns what the db function returned, and what route then db returned: %s',
    (_label, input) => {
      const now = sanitizeIntegrationRows(input);
      expect(now).toEqual(oldDbSanitize(input));
      expect(now).toEqual(oldDbSanitize(oldRouteSanitize(input)));
    },
  );
});

describe('sanitizePois', () => {
  it('keeps a trimmed name, a category and a valid position, and drops the rest', () => {
    expect(
      sanitizePois([
        { name: '  SN 2026a  ', categoryId: 'c', ra: 10, dec: 20, extra: 1 },
        { name: 'bad pos', categoryId: 'c', ra: 400, dec: 0 },
        { name: '', categoryId: 'c' },
        { name: 'no cat' },
        null,
      ]),
    ).toEqual([
      { name: 'SN 2026a', categoryId: 'c', ra: 10, dec: 20 },
      { name: 'bad pos', categoryId: 'c' },
    ]);
    expect(sanitizePois('x')).toEqual([]);
  });
});

describe('PHOTO_NOT_FOUND', () => {
  it('is a notFound DomainError with the exact body of the routes', () => {
    const e = photoNotFound();
    expect(e).toBeInstanceOf(DomainError);
    expect([e.kind, e.code, e.message]).toEqual([
      'notFound',
      'PHOTO_NOT_FOUND',
      'Photo introuvable',
    ]);
    expect(e.body).toEqual({ error: 'Photo introuvable', code: 'PHOTO_NOT_FOUND' });
  });
});

// ─── The service ─────────────────────────────────────────────────────────────

const corr = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    pointIndex: i,
    photoX: i * 10,
    photoY: i * 20,
    starHip: 100 + i,
    starName: `S${i}`,
    starRa: i === 0 ? 12.5 : null,
    starDec: i === 0 ? -3.25 : null,
  }));

const newPhoto = (id: string, over: Partial<NewPhotoInput> = {}): NewPhotoInput => ({
  id,
  filename: `${id}.jpg`,
  originalName: `${id}-name.jpg`,
  width: 800,
  height: 600,
  correspondences: corr(2),
  ...over,
});

const validFields = (over: Record<string, unknown> = {}): UploadFields => ({
  correspondences: JSON.stringify([
    { pointIndex: 0, photoX: 5, photoY: 5, starHip: 32349, starName: 'Sirius' },
    { pointIndex: 1, photoX: 20, photoY: 15, starHip: 27989 },
  ]),
  ...over,
});

describe.each(SQL_ADAPTERS)('PhotoService (%s)', (_adapter, wrap) => {
  let conn: Database.Database;
  let db: SqlDb;
  let counting: CountingSqlDb;
  let svc: PhotoService;
  let codec: ReturnType<typeof fakeImageCodec>;
  let blobs: ReturnType<typeof memoryBlobStore>;
  let idCount: number;

  beforeEach(async () => {
    conn = new Database(':memory:');
    db = wrap(createBetterSqliteDb(conn));
    await initSchema(db);
    counting = countingSqlDb(db);
    codec = fakeImageCodec();
    blobs = memoryBlobStore();
    idCount = 0;
    svc = createPhotoService({
      db: counting,
      newId: () => `id-${++idCount}`,
      now: () => Date.UTC(2026, 6, 1),
      images: codec,
      blobs,
    });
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

  const invalid = (fn: () => unknown): DomainError => {
    try {
      fn();
    } catch (e) {
      expect(isDomainError(e)).toBe(true);
      return e as DomainError;
    }
    throw new Error('expected a DomainError');
  };

  const calls = async (fn: () => Promise<unknown>): Promise<number> => {
    counting.reset();
    await fn();
    return counting.calls();
  };

  const ids = async () => (await svc.list()).map((p) => p.id);

  describe('insert, get, list', () => {
    it('stores the photo with its correspondences and returns it', async () => {
      const photo = await svc.insert(
        newPhoto('p1', {
          manualPlacement: JSON.stringify({ projPerPx: 0.002 }),
          dsoIds: ['M31'],
          labels: ['galaxy'],
          notes: 'note',
          integrations: [{ frames: 3, seconds: 60, filter: 'L' }],
          thumbFilename: 'p1_thumb.jpg',
          observationDate: '2026-10-05T20:00:00Z',
          pointsOfInterest: [{ name: 'SN', categoryId: 'c' }],
          captureDetails: { gain: 120 },
          gearSetupId: 'setup-1',
        }),
      );
      expect(photo).toMatchObject({
        id: 'p1',
        filename: 'p1.jpg',
        originalName: 'p1-name.jpg',
        width: 800,
        height: 600,
        manualPlacement: { projPerPx: 0.002 },
        dsoIds: ['M31'],
        labels: ['galaxy'],
        notes: 'note',
        integrations: [{ frames: 3, seconds: 60, filter: 'L' }],
        thumbFilename: 'p1_thumb.jpg',
        observationDate: '2026-10-05T20:00:00Z',
        pointsOfInterest: [{ name: 'SN', categoryId: 'c' }],
        captureDetails: { gain: 120 },
        gearSetupId: 'setup-1',
      });
      expect(photo.createdAt).toBe('2026-07-01T00:00:00.000Z');
      expect(photo.correspondences).toEqual([
        {
          pointIndex: 0,
          photoX: 0,
          photoY: 0,
          starHip: 100,
          starName: 'S0',
          starRa: 12.5,
          starDec: -3.25,
        },
        { pointIndex: 1, photoX: 10, photoY: 20, starHip: 101, starName: 'S1' },
      ]);
      expect(await svc.get('p1')).toEqual(photo);
    });

    it('applies the defaults, and cleans integrations, points, capture details and the setup id', async () => {
      const bare = await svc.insert(newPhoto('bare'));
      expect(bare).toMatchObject({
        dsoIds: [],
        labels: [],
        notes: '',
        integrations: [],
        pointsOfInterest: [],
        captureDetails: {},
        gearSetupId: null,
        thumbFilename: null,
        observationDate: null,
      });
      expect(bare).not.toHaveProperty('manualPlacement');
      const dirty = await svc.insert(
        newPhoto('dirty', {
          integrations: [
            { frames: 2, seconds: 30, filter: ' R ' },
            { frames: 0, seconds: 30, filter: 'G' },
            { frames: -1, seconds: 0, filter: ' ' },
          ],
          pointsOfInterest: [{ name: '', categoryId: 'c' }],
          captureDetails: { gain: 5, bogus: 1 } as never,
          gearSetupId: `  ${'g'.repeat(80)}  `,
        }),
      );
      // A partial row stays; one with nothing in it goes.
      expect(dirty.integrations).toEqual([
        { frames: 2, seconds: 30, filter: 'R' },
        { frames: 0, seconds: 30, filter: 'G' },
      ]);
      expect(dirty.pointsOfInterest).toEqual([]);
      expect(dirty.captureDetails).toEqual({ gain: 5 });
      expect(dirty.gearSetupId).toBe('g'.repeat(64));
      expect((await svc.insert(newPhoto('blank', { gearSetupId: '   ' }))).gearSetupId).toBeNull();
    });

    it('puts each new photo last in the draw order', async () => {
      await svc.insert(newPhoto('a'));
      await svc.insert(newPhoto('b'));
      await svc.insert(newPhoto('c'));
      expect(await ids()).toEqual(['a', 'b', 'c']);
    });

    it('writes nothing when two correspondences share a pointIndex', async () => {
      const dup = [corr(1)[0], { ...corr(1)[0], photoX: 99 }];
      await expect(svc.insert(newPhoto('dup', { correspondences: dup }))).rejects.toThrow(
        /UNIQUE constraint failed/,
      );
      expect(await svc.list()).toEqual([]);
      expect(await svc.get('dup')).toBeUndefined();
    });

    it('get is undefined for an unknown id; list returns every photo with only its own correspondences', async () => {
      expect(await svc.get('nope')).toBeUndefined();
      await svc.insert(newPhoto('a', { correspondences: corr(3) }));
      await svc.insert(newPhoto('b', { correspondences: corr(2) }));
      const list = await svc.list();
      expect(list.map((p) => [p.id, p.correspondences.length])).toEqual([
        ['a', 3],
        ['b', 2],
      ]);
    });

    it('serialises a stored placement and survives damaged JSON columns', async () => {
      await svc.insert(newPhoto('p'));
      conn
        .prepare(
          "UPDATE photos SET dso_ids = 'x', labels = '{}', points_of_interest = 'x', integrations = 'x', capture_details = 'x' WHERE id = 'p'",
        )
        .run();
      expect(await svc.get('p')).toMatchObject({
        dsoIds: [],
        labels: [],
        pointsOfInterest: [],
        integrations: [],
        captureDetails: {},
      });
    });

    it('makes a fixed number of round trips whatever the number of rows', async () => {
      expect(await calls(() => svc.insert(newPhoto('a', { correspondences: corr(2) })))).toBe(3);
      expect(await calls(() => svc.insert(newPhoto('b', { correspondences: corr(60) })))).toBe(3);
      expect(await calls(() => svc.list())).toBe(2);
      for (let i = 0; i < 10; i++) await svc.insert(newPhoto(`x${i}`));
      expect(await calls(() => svc.list())).toBe(2);
      expect(await calls(() => svc.get('a'))).toBe(2);
      expect(await calls(() => svc.get('nope'))).toBe(1);
    });
  });

  describe('fileNameOf', () => {
    it('answers the file name, or undefined', async () => {
      await svc.insert(newPhoto('a', { filename: 'a-file.png' }));
      expect(await svc.fileNameOf('a')).toBe('a-file.png');
      expect(await svc.fileNameOf('nope')).toBeUndefined();
      expect(await calls(() => svc.fileNameOf('a'))).toBe(1);
    });
  });

  describe('validateUpload', () => {
    it('accepts a valid form and returns the correspondences as they are stored', () => {
      expect(svc.validateUpload('Photo.JPG', validFields())).toEqual([
        {
          pointIndex: 0,
          photoX: 5,
          photoY: 5,
          starHip: 32349,
          starName: 'Sirius',
          starRa: null,
          starDec: null,
        },
        {
          pointIndex: 1,
          photoX: 20,
          photoY: 15,
          starHip: 27989,
          starName: '',
          starRa: null,
          starDec: null,
        },
      ]);
    });

    it('accepts the four extensions in any case and refuses the others', () => {
      expect([...ALLOWED_PHOTO_EXTENSIONS].sort()).toEqual(['.jpeg', '.jpg', '.png', '.webp']);
      for (const name of ['a.jpg', 'a.JPEG', 'dir/a.png', 'C:\\dir\\a.WebP', 'a.b.png']) {
        expect(() => svc.validateUpload(name, validFields())).not.toThrow();
      }
      for (const [name, shown] of [
        ['a.gif', '.gif'],
        ['noext', ''],
        ['.png', ''],
        ['a.', '.'],
        ['dir.png/file', ''],
      ] as const) {
        const e = invalid(() => svc.validateUpload(name, validFields()));
        expect([e.kind, e.code, e.message]).toEqual([
          'invalid',
          'INVALID_EXTENSION',
          `Extension non autorisée : ${shown}`,
        ]);
        expect(e.body).toEqual({ error: e.message, code: 'INVALID_EXTENSION' });
      }
    });

    it('checks the extension before the correspondences', () => {
      expect(invalid(() => svc.validateUpload('a.gif', {})).code).toBe('INVALID_EXTENSION');
    });

    it('takes no correspondences for a photo stored without a placement, refuses unparsable ones', () => {
      expect(svc.validateUpload('a.png', {})).toEqual([]);
      expect(svc.validateUpload('a.png', { correspondences: '' })).toEqual([]);
      expect(svc.validateUpload('a.png', { correspondences: '[]' })).toEqual([]);
      const e = invalid(() => svc.validateUpload('a.png', { correspondences: 'not json' }));
      expect([e.code, e.message]).toEqual(['INVALID_JSON', 'JSON des correspondances invalide']);
    });

    it('wants 2 to 100 correspondences', () => {
      const withCount = (n: number) =>
        validFields({
          correspondences: JSON.stringify(
            Array.from({ length: n }, (_, i) => ({
              pointIndex: i,
              photoX: 1,
              photoY: 1,
              starHip: 1,
            })),
          ),
        });
      for (const bad of ['{}', '"x"', JSON.stringify([corr(1)[0]])]) {
        const e = invalid(() => svc.validateUpload('a.png', { correspondences: bad }));
        expect([e.code, e.message]).toEqual([
          'MIN_CORRESPONDENCES',
          'Au moins 2 correspondances requises',
        ]);
      }
      expect(() => svc.validateUpload('a.png', withCount(MAX_CORRESPONDENCES))).not.toThrow();
      const e = invalid(() => svc.validateUpload('a.png', withCount(MAX_CORRESPONDENCES + 1)));
      expect([e.code, e.message]).toEqual([
        'MAX_CORRESPONDENCES',
        'Trop de correspondances (max 100)',
      ]);
    });

    it('rejects a repeated pointIndex, after the checks of each item', () => {
      const ok = { pointIndex: 0, photoX: 1, photoY: 1, starHip: 5 };
      const e = invalid(() =>
        svc.validateUpload('a.png', {
          correspondences: JSON.stringify([ok, { ...ok, starHip: 6 }]),
        }),
      );
      expect([e.kind, e.code]).toEqual(['invalid', 'DUPLICATE_POINT_INDEX']);
      expect(e.body).toEqual({ error: 'pointIndex en double', code: 'DUPLICATE_POINT_INDEX' });
    });

    it('checks every item, in the order pointIndex, photoX, photoY, starHip', () => {
      const ok = { pointIndex: 0, photoX: 1, photoY: 1, starHip: 5 };
      const check = (item: Record<string, unknown>) =>
        invalid(() =>
          svc.validateUpload('a.png', {
            correspondences: JSON.stringify([ok, { ...ok, ...item }]),
          }),
        );
      expect(check({ pointIndex: -1 })).toMatchObject({
        code: 'INVALID_POINT_INDEX',
        message: 'pointIndex invalide (entier >= 0 attendu)',
      });
      expect(check({ pointIndex: 1.5 }).code).toBe('INVALID_POINT_INDEX');
      expect(check({ pointIndex: '1' }).code).toBe('INVALID_POINT_INDEX');
      expect(check({ photoX: -1 })).toMatchObject({
        code: 'INVALID_PHOTO_X',
        message: 'photoX invalide (nombre positif attendu)',
      });
      expect(check({ photoX: '5' }).code).toBe('INVALID_PHOTO_X');
      expect(check({ photoY: -0.5 })).toMatchObject({
        code: 'INVALID_PHOTO_Y',
        message: 'photoY invalide (nombre positif attendu)',
      });
      expect(check({ photoY: null }).code).toBe('INVALID_PHOTO_Y');
      expect(check({ starHip: 0 })).toMatchObject({
        code: 'INVALID_STAR_HIP',
        message: 'starRa/starDec requis quand starHip=0',
      });
      expect(check({ starHip: 0, starRa: 1 }).code).toBe('INVALID_STAR_HIP');
      expect(check({ starHip: -3 })).toMatchObject({
        code: 'INVALID_STAR_HIP',
        message: 'starHip invalide (entier positif attendu)',
      });
      expect(check({ starHip: 1.5 }).code).toBe('INVALID_STAR_HIP');
      // two faults: the first in the order wins
      expect(check({ pointIndex: -1, photoX: -1 }).code).toBe('INVALID_POINT_INDEX');
      // a direct RA/Dec correspondence is accepted
      expect(() =>
        svc.validateUpload('a.png', {
          correspondences: JSON.stringify([
            ok,
            { ...ok, pointIndex: 1, starHip: 0, starRa: 10, starDec: -5 },
          ]),
        }),
      ).not.toThrow();
    });

    it('lets a null item throw a TypeError, as the route always did', () => {
      expect(() => svc.validateUpload('a.png', { correspondences: '[null,null]' })).toThrow(
        TypeError,
      );
    });
  });

  describe('readUploadMetadata', () => {
    it('falls back to empty values and the file name', () => {
      expect(svc.readUploadMetadata('orig.png', {})).toEqual({
        manualPlacement: null,
        dsoIds: [],
        labels: [],
        pointsOfInterest: [],
        integrations: [],
        notes: '',
        observationDate: null,
        captureDetails: {},
        gearSetupId: null,
        observatoryId: null,
        displayName: 'orig.png',
        onlineSolve: null,
      });
    });

    it('reads the online solve sent with the photo, and leaves out one that is not valid', () => {
      const solve = { state: 'unfinished', submissionId: 42, sentAt: '2026-11-15T21:42:00.000Z' };
      expect(
        svc.readUploadMetadata('orig.png', { onlineSolve: JSON.stringify(solve) }).onlineSolve,
      ).toEqual(solve);
      expect(
        svc.readUploadMetadata('orig.png', { onlineSolve: '{not json' }).onlineSolve,
      ).toBeNull();
      expect(
        svc.readUploadMetadata('orig.png', {
          onlineSolve: JSON.stringify({ state: 'done', sentAt: 'x' }),
        }).onlineSolve,
      ).toBeNull();
    });

    it('parses and cleans each field', () => {
      const meta = svc.readUploadMetadata('orig.png', {
        dsoIds: JSON.stringify(['M31']),
        labels: JSON.stringify(['a']),
        pointsOfInterest: JSON.stringify([{ name: 'SN', categoryId: 'c' }, { name: '' }]),
        integrations: JSON.stringify([{ frames: 3, seconds: 60, filter: 'L' }, { frames: 0 }]),
        captureDetails: JSON.stringify({ gain: '120', bogus: 1 }),
        notes: 'n'.repeat(6000),
        observationDate: '  2026-10-05T20:00:00Z  ',
        gearSetupId: ` ${'g'.repeat(80)} `,
        displayName: '  Nice name  ',
      });
      expect(meta).toMatchObject({
        dsoIds: ['M31'],
        labels: ['a'],
        pointsOfInterest: [{ name: 'SN', categoryId: 'c' }],
        integrations: [{ frames: 3, seconds: 60, filter: 'L' }],
        captureDetails: { gain: 120 },
        observationDate: '2026-10-05T20:00:00Z',
        gearSetupId: 'g'.repeat(64),
        displayName: 'Nice name',
      });
      expect(meta.notes).toHaveLength(5000);
    });

    it('cuts a long observation date and display name, and ignores blank ones', () => {
      expect(
        svc.readUploadMetadata('f.png', { observationDate: 'z'.repeat(80) }).observationDate,
      ).toBe('z'.repeat(50));
      expect(svc.readUploadMetadata('f.png', { displayName: 'x'.repeat(300) }).displayName).toBe(
        'x'.repeat(255),
      );
      const blank = svc.readUploadMetadata('f.png', {
        displayName: '   ',
        observationDate: '  ',
        gearSetupId: '',
      });
      expect([blank.displayName, blank.observationDate, blank.gearSetupId]).toEqual([
        'f.png',
        null,
        null,
      ]);
    });

    it('turns a field that is not the right JSON into its empty value', () => {
      const meta = svc.readUploadMetadata('f.png', {
        dsoIds: 'not json',
        labels: '{"a":1}',
        pointsOfInterest: 'not json',
        integrations: 'not json',
        captureDetails: 'not json',
        manualPlacement: 'not json',
      });
      expect(meta).toMatchObject({
        dsoIds: [],
        labels: [],
        pointsOfInterest: [],
        integrations: [],
        captureDetails: {},
        manualPlacement: null,
      });
    });

    it('keeps a placement with its projPerPx, and stores a missing one as null', () => {
      const keep = svc.readUploadMetadata('f.png', {
        manualPlacement: JSON.stringify({ projPerPx: 0.002, centerX: 1 }),
      });
      expect(JSON.parse(keep.manualPlacement!)).toEqual({ projPerPx: 0.002, centerX: 1 });
      const none = svc.readUploadMetadata('f.png', {
        manualPlacement: JSON.stringify({ centerX: 1 }),
      });
      expect(JSON.parse(none.manualPlacement!)).toEqual({ centerX: 1, projPerPx: null });
      // JSON null throws inside the parse step and is ignored
      expect(
        svc.readUploadMetadata('f.png', { manualPlacement: 'null' }).manualPlacement,
      ).toBeNull();
    });
  });

  describe('updateMetadata', () => {
    it('sets the observatory when it is sent, and keeps it when it is not', async () => {
      await svc.insert(newPhoto('a'));
      await svc.updateMetadata('a', { observatoryId: ' obs-1 ' });
      expect((await svc.get('a'))?.observatoryId).toBe('obs-1');
      await svc.updateMetadata('a', { notes: 'N' });
      expect((await svc.get('a'))?.observatoryId).toBe('obs-1');
      await svc.updateMetadata('a', { observatoryId: null });
      expect((await svc.get('a'))?.observatoryId).toBeNull();
    });

    it('replaces the metadata and leaves the name alone when none is given', async () => {
      await svc.insert(newPhoto('a', { originalName: 'Orion.jpg' }));
      const r = await svc.updateMetadata('a', {
        dsoIds: ['M42'],
        labels: ['narrow'],
        notes: 'N',
        integrations: [{ frames: 10, seconds: 180, filter: 'Ha' }],
        observationDate: '  2026-01-01T00:00:00Z ',
        pointsOfInterest: [{ name: 'p', categoryId: 'c' }],
        captureDetails: { gain: 3 },
        gearSetupId: ' s1 ',
      });
      expect(r).toEqual({});
      expect(await svc.get('a')).toMatchObject({
        originalName: 'Orion.jpg',
        dsoIds: ['M42'],
        labels: ['narrow'],
        notes: 'N',
        integrations: [{ frames: 10, seconds: 180, filter: 'Ha' }],
        observationDate: '2026-01-01T00:00:00Z',
        pointsOfInterest: [{ name: 'p', categoryId: 'c' }],
        captureDetails: { gain: 3 },
        gearSetupId: 's1',
      });
    });

    it('renames when a name is given, trimmed and cut to 255, and returns it', async () => {
      await svc.insert(newPhoto('a'));
      expect(await svc.updateMetadata('a', { originalName: '  New  ' })).toEqual({
        originalName: 'New',
      });
      expect((await svc.get('a'))!.originalName).toBe('New');
      const long = await svc.updateMetadata('a', { originalName: 'a'.repeat(300) });
      expect(long.originalName).toHaveLength(255);
      for (const blank of ['   ', 5, null, undefined]) {
        expect(await svc.updateMetadata('a', { originalName: blank as never })).toEqual({});
        expect((await svc.get('a'))!.originalName).toHaveLength(255);
      }
    });

    it('cleans what the form sent: non-arrays, long notes, non-strings and dirty rows', async () => {
      await svc.insert(newPhoto('a'));
      await svc.updateMetadata('a', {
        dsoIds: 'x' as never,
        labels: { a: 1 } as never,
        notes: 5 as never,
        integrations: [{ frames: 0, seconds: 0, filter: '' }],
        observationDate: 5 as never,
        gearSetupId: 5 as never,
      });
      expect(await svc.get('a')).toMatchObject({
        dsoIds: [],
        labels: [],
        notes: '',
        integrations: [],
        observationDate: null,
        gearSetupId: null,
      });
      await svc.updateMetadata('a', { notes: 'n'.repeat(6000), observationDate: 'z'.repeat(80) });
      const p = (await svc.get('a'))!;
      expect(p.notes).toHaveLength(5000);
      expect(p.observationDate).toHaveLength(50);
      // a missing body behaves like an empty one
      await expect(svc.updateMetadata('a', undefined as never)).resolves.toEqual({});
    });

    it('does not touch the other photos', async () => {
      await svc.insert(newPhoto('a'));
      await svc.insert(newPhoto('b', { originalName: 'B.jpg' }));
      await svc.updateMetadata('a', { dsoIds: ['M1'], originalName: 'A2.jpg' });
      expect(await svc.get('b')).toMatchObject({ originalName: 'B.jpg', dsoIds: [] });
    });

    it('throws PHOTO_NOT_FOUND for an unknown id, with or without a name', async () => {
      for (const changes of [{}, { originalName: 'x.jpg' }]) {
        const e = await rejection(svc.updateMetadata('nope', changes));
        expect([e.kind, e.code, e.body]).toEqual([
          'notFound',
          'PHOTO_NOT_FOUND',
          { error: 'Photo introuvable', code: 'PHOTO_NOT_FOUND' },
        ]);
      }
    });

    it('makes one round trip', async () => {
      await svc.insert(newPhoto('a'));
      expect(await calls(() => svc.updateMetadata('a', { dsoIds: ['M1'] }))).toBe(1);
      expect(await calls(() => svc.updateMetadata('a', { originalName: 'n' }))).toBe(1);
    });
  });

  describe('setManualPlacement', () => {
    it('stores the placement as JSON and clears it with a falsy value', async () => {
      await svc.insert(newPhoto('a'));
      await svc.setManualPlacement('a', { projPerPx: 1 } as never);
      expect((await svc.get('a'))!.manualPlacement).toEqual({ projPerPx: 1 });
      for (const clear of [null, undefined, 0 as never, '' as never]) {
        await svc.setManualPlacement('a', { projPerPx: 1 } as never);
        await svc.setManualPlacement('a', clear);
        expect(await svc.get('a')).not.toHaveProperty('manualPlacement');
      }
      await svc.setManualPlacement('a', 'text' as never);
      expect((await svc.get('a'))!.manualPlacement).toBe('text');
    });

    it('throws PHOTO_NOT_FOUND for an unknown id, and makes one round trip', async () => {
      expect((await rejection(svc.setManualPlacement('nope', null))).code).toBe('PHOTO_NOT_FOUND');
      await svc.insert(newPhoto('a'));
      expect(await calls(() => svc.setManualPlacement('a', null))).toBe(1);
    });
  });

  describe('setOrder', () => {
    beforeEach(async () => {
      for (const id of ['a', 'b', 'c']) await svc.insert(newPhoto(id));
    });

    it('writes the order of the list', async () => {
      await svc.setOrder(['c', 'a', 'b']);
      expect(await ids()).toEqual(['c', 'a', 'b']);
    });

    it('refuses what is not a list of non-empty strings', async () => {
      for (const bad of [undefined, 'a', ['a', 5], ['a', null], [''], {}]) {
        const e = await rejection(svc.setOrder(bad as never));
        expect([e.kind, e.code, e.message]).toEqual([
          'invalid',
          'INVALID_PHOTO_ORDER',
          'photoIds must be a non-empty array of strings',
        ]);
        expect(e.body).toEqual({ error: e.message, code: 'INVALID_PHOTO_ORDER' });
      }
    });

    it('refuses duplicates before it reads the database', async () => {
      counting.reset();
      const e = await rejection(svc.setOrder(['a', 'a']));
      expect(e.message).toBe('photoIds contains duplicates');
      expect(counting.calls()).toBe(0);
    });

    it('refuses a list that misses a photo or holds an unknown one, and changes nothing', async () => {
      for (const bad of [['a'], ['a', 'b'], ['a', 'b', 'zzz'], ['a', 'b', 'c', 'd'], []]) {
        const e = await rejection(svc.setOrder(bad));
        expect(e.message).toBe('photoIds must include all existing photos exactly once');
      }
      expect(await ids()).toEqual(['a', 'b', 'c']);
    });

    it('accepts an empty list when there are no photos', async () => {
      await svc.removeAllRows();
      await expect(svc.setOrder([])).resolves.toBeUndefined();
    });

    it('makes four round trips whatever the number of photos', async () => {
      expect(await calls(() => svc.setOrder(['c', 'b', 'a']))).toBe(4);
      for (let i = 0; i < 20; i++) await svc.insert(newPhoto(`x${i}`));
      const all = await ids();
      expect(await calls(() => svc.setOrder([...all].reverse()))).toBe(4);
    });
  });

  describe('removing rows', () => {
    it('removeRow says whether there was a row, and the correspondences go with it', async () => {
      await svc.insert(newPhoto('a', { correspondences: corr(3) }));
      expect(await svc.removeRow('a')).toBe(true);
      expect(await svc.removeRow('a')).toBe(false);
      expect(conn.prepare('SELECT COUNT(*) AS n FROM star_correspondences').get()).toEqual({
        n: 0,
      });
      expect(await calls(() => svc.removeRow('a'))).toBe(1);
    });

    it('removeRows deletes the existing ones, ignores the rest and counts', async () => {
      for (const id of ['a', 'b', 'c']) await svc.insert(newPhoto(id));
      expect(await svc.removeRows(['a', 'zzz', 5 as never, 'a', null as never, 'c'])).toBe(2);
      expect(await ids()).toEqual(['b']);
      expect(await svc.removeRows([])).toBe(0);
      expect(await svc.removeRows(['nope'])).toBe(0);
    });

    it('removeRows makes four round trips whatever the number of ids', async () => {
      for (let i = 0; i < 30; i++) await svc.insert(newPhoto(`x${i}`));
      const some = Array.from({ length: 5 }, (_, i) => `x${i}`);
      const many = Array.from({ length: 25 }, (_, i) => `x${i + 5}`);
      expect(await calls(() => svc.removeRows(some))).toBe(4);
      expect(await calls(() => svc.removeRows(many))).toBe(4);
    });

    it('removeAllRows deletes everything and returns the count', async () => {
      expect(await svc.removeAllRows()).toBe(0);
      for (const id of ['a', 'b']) await svc.insert(newPhoto(id));
      expect(await svc.removeAllRows()).toBe(2);
      expect(await svc.list()).toEqual([]);
      expect(conn.prepare('SELECT COUNT(*) AS n FROM star_correspondences').get()).toEqual({
        n: 0,
      });
      expect(await calls(() => svc.removeAllRows())).toBe(1);
    });
  });

  describe('findByOriginalNames', () => {
    it('answers the id of each name that is stored, in the order of the names', async () => {
      await svc.insert(newPhoto('a', { originalName: 'M42.jpg' }));
      await svc.insert(newPhoto('b', { originalName: 'M31.jpg' }));
      expect(await svc.findByOriginalNames(['M42.jpg', 'ghost.jpg', 'M31.jpg'])).toEqual([
        { originalName: 'M42.jpg', id: 'a' },
        { originalName: 'M31.jpg', id: 'b' },
      ]);
      expect(await svc.findByOriginalNames(['ghost.jpg'])).toEqual([]);
      expect(await svc.findByOriginalNames([])).toEqual([]);
    });

    it('matches only the display name and answers every photo when two share a name', async () => {
      await svc.insert(newPhoto('first', { originalName: 'same.jpg', filename: 'f1.jpg' }));
      await svc.insert(newPhoto('second', { originalName: 'same.jpg', filename: 'f2.jpg' }));
      expect(await svc.findByOriginalNames(['first', 'f1.jpg'])).toEqual([]);
      expect(await svc.findByOriginalNames(['same.jpg'])).toEqual([
        { originalName: 'same.jpg', id: 'first' },
        { originalName: 'same.jpg', id: 'second' },
      ]);
    });

    it('makes one round trip whatever the number of names', async () => {
      for (let i = 0; i < 10; i++) await svc.insert(newPhoto(`x${i}`, { originalName: `n${i}` }));
      expect(await calls(() => svc.findByOriginalNames(['n1']))).toBe(1);
      const names = Array.from({ length: 10 }, (_, i) => `n${i}`);
      expect(await calls(() => svc.findByOriginalNames(names))).toBe(1);
    });
  });

  describe('repairSizes', () => {
    it('gives a photo stored without a size the size of its picture, shown as the browser turns it', async () => {
      await svc.insert(newPhoto('ok'));
      await svc.insert(newPhoto('flat', { width: 0, height: 0 }));
      await svc.insert(newPhoto('thin', { width: 640, height: -1 }));
      await svc.insert(newPhoto('lost', { width: 0, height: 0 }));
      blobs.store.set('flat.jpg', new Uint8Array([1]));
      blobs.store.set('thin.jpg', new Uint8Array([1]));
      codec.info = { width: 100, height: 50, orientation: 8 };
      const reports = vi.fn();
      configureErrorReporter(reports);
      expect(await svc.repairSizes()).toBe(2);
      const sizes = (await svc.list()).map((p) => [p.id, p.width, p.height]);
      expect(sizes).toEqual([
        ['ok', 800, 600],
        ['flat', 50, 100],
        ['thin', 50, 100],
        // its picture is not here: left as it is, and said in the log
        ['lost', 0, 0],
      ]);
      // Reported, never with the file's name.
      expect(reports).toHaveBeenCalledWith(
        'photo_size_unreadable',
        expect.any(Error),
        undefined,
        expect.anything(),
      );
      expect(JSON.stringify(reports.mock.calls.map((c) => String(c[1])))).not.toContain('lost');
      configureErrorReporter((c, e) => console.error(c, e));
    });

    it('costs one read when nothing needs it, and one write for every photo it repairs', async () => {
      await svc.insert(newPhoto('ok'));
      expect(await calls(() => svc.repairSizes())).toBe(1);
      for (const id of ['a', 'b', 'c']) {
        await svc.insert(newPhoto(id, { width: 0 }));
        blobs.store.set(`${id}.jpg`, new Uint8Array([1]));
      }
      expect(await calls(() => svc.repairSizes())).toBe(2);
      expect(await calls(() => svc.repairSizes())).toBe(1);
    });

    it('leaves a photo alone when its picture is not an image', async () => {
      await svc.insert(newPhoto('bad', { width: 0 }));
      blobs.store.set('bad.jpg', new Uint8Array([1]));
      codec.info = null;
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      expect(await svc.repairSizes()).toBe(0);
      expect((await svc.get('bad'))!.width).toBe(0);
      vi.restoreAllMocks();
    });
  });

  describe('medium-sized copies', () => {
    const file = () => ({ name: 'm31.jpg', bytes: new Uint8Array([1, 2, 3]) });
    const stored = () => [...blobs.store.keys()].sort();
    const sizesAsked = () => {
      const asked: [number, number][] = [];
      const original = codec.thumbnail.bind(codec);
      codec.thumbnail = async (bytes, maxSize, quality) => {
        asked.push([maxSize, quality]);
        return original(bytes, maxSize, quality);
      };
      return asked;
    };

    it('names the copy after the image, and makes it 2048 px at quality 85', () => {
      expect(mediumNameOf('abc.png')).toBe('abc_medium.jpg');
      expect([MEDIUM_SIZE, MEDIUM_QUALITY]).toEqual([2048, 85]);
    });

    it('stores the picture without the GPS position of its metadata, and changes nothing else', async () => {
      const source = new Uint8Array(
        await sharp({ create: { width: 60, height: 30, channels: 3, background: '#468' } })
          .jpeg()
          .withExif({
            IFD0: { Model: 'CAMERA' },
            IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '48/1 51/1 2999/100' },
          })
          .toBuffer(),
      );
      const { photo } = await svc.upload({ name: 'm42.jpg', bytes: source }, validFields());
      const stored = (await blobs.get(photo.filename))!;
      // The EXIF tag 0x8825 points at the GPS directory (either byte order).
      const hasGps = async (b: Uint8Array) => {
        const exif = (await sharp(b).metadata()).exif!;
        return exif.includes(Buffer.from([0x88, 0x25])) || exif.includes(Buffer.from([0x25, 0x88]));
      };
      expect([await hasGps(source), await hasGps(stored)]).toEqual([true, false]);
      expect(stored).toHaveLength(source.length);
      expect(Buffer.from(stored).includes('CAMERA')).toBe(true);
      const pixels = (b: Uint8Array) => sharp(b).raw().toBuffer();
      expect((await pixels(stored)).equals(await pixels(source))).toBe(true);
    });

    it('makes one on upload for a picture over 3072 px on its longer side', async () => {
      codec.info = { width: 4000, height: 3000 };
      const asked = sizesAsked();
      const r = await svc.upload(file(), validFields());
      expect(r.photo.mediumFilename).toBe('id-1_medium.jpg');
      expect(stored()).toEqual(['id-1.jpg', 'id-1_medium.jpg', 'id-1_thumb.jpg']);
      expect(asked).toEqual([
        [400, 75],
        [2048, 85],
      ]);
      expect((await svc.get('id-1'))!.mediumFilename).toBe('id-1_medium.jpg');
    });

    it('makes none for a smaller picture', async () => {
      codec.info = { width: 3072, height: 2000 };
      const r = await svc.upload(file(), validFields());
      expect(r.photo.mediumFilename).toBeNull();
      expect(stored()).toEqual(['id-1.jpg', 'id-1_thumb.jpg']);
    });

    it('stores the photo without one when making it fails', async () => {
      codec.info = { width: 4000, height: 3000 };
      const original = codec.thumbnail.bind(codec);
      codec.thumbnail = async (bytes, maxSize, quality) => {
        if (maxSize === MEDIUM_SIZE) throw new Error('out of memory');
        return original(bytes, maxSize, quality);
      };
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const r = await svc.upload(file(), validFields());
      expect(r.photo.mediumFilename).toBeNull();
      expect(r.warnings).toEqual([]);
      expect(stored()).toEqual(['id-1.jpg', 'id-1_thumb.jpg']);
      warn.mockRestore();
    });

    it('deletes it with its photo, one at a time, several, or all', async () => {
      codec.info = { width: 4000, height: 3000 };
      for (let i = 0; i < 4; i++) await svc.upload(file(), validFields());
      await svc.remove('id-1');
      expect(stored()).not.toContain('id-1_medium.jpg');
      await svc.removeMany(['id-2']);
      expect(stored()).not.toContain('id-2_medium.jpg');
      await svc.removeAll();
      expect(stored()).toEqual([]);
    });

    it('makes the missing ones of large pictures only, and stores their names', async () => {
      await svc.insert(newPhoto('large', { width: 6000, height: 4000 }));
      await svc.insert(newPhoto('small', { width: 3000, height: 2000 }));
      await svc.insert(newPhoto('lost', { width: 6000, height: 4000 }));
      await svc.insert(
        newPhoto('done', { width: 6000, height: 4000, mediumFilename: 'done_medium.jpg' }),
      );
      blobs.store.set('large.jpg', new Uint8Array([1]));
      blobs.store.set('small.jpg', new Uint8Array([1]));
      blobs.store.set('done.jpg', new Uint8Array([1]));
      expect(await svc.makeMissingMediums()).toBe(1);
      expect(stored()).toEqual(['done.jpg', 'large.jpg', 'large_medium.jpg', 'small.jpg']);
      const names = (await svc.list()).map((p) => [p.id, p.mediumFilename]);
      expect(names).toEqual([
        ['large', 'large_medium.jpg'],
        ['small', null],
        // its picture is not here: left without one
        ['lost', null],
        ['done', 'done_medium.jpg'],
      ]);
      expect(await svc.makeMissingMediums()).toBe(0);
    });

    it('leaves a picture it cannot shrink without one, and goes on with the others', async () => {
      await svc.insert(newPhoto('bad', { width: 6000, height: 4000 }));
      await svc.insert(newPhoto('good', { width: 6000, height: 4000 }));
      blobs.store.set('bad.jpg', new Uint8Array([9]));
      blobs.store.set('good.jpg', new Uint8Array([1]));
      const original = codec.thumbnail.bind(codec);
      codec.thumbnail = async (bytes, maxSize, quality) => {
        if (bytes[0] === 9) throw new Error('not an image');
        return original(bytes, maxSize, quality);
      };
      const reports = vi.fn();
      configureErrorReporter(reports);
      expect(await svc.makeMissingMediums()).toBe(1);
      expect((await svc.get('bad'))!.mediumFilename).toBeNull();
      expect((await svc.get('good'))!.mediumFilename).toBe('good_medium.jpg');
      expect(reports).toHaveBeenCalledWith(
        'photo_medium_copy_failed',
        expect.any(Error),
        undefined,
        expect.anything(),
      );
      configureErrorReporter((c, e) => console.error(c, e));
    });

    it('does not try again, at the next start, a picture it could not shrink', async () => {
      await svc.insert(newPhoto('bad', { width: 6000, height: 4000 }));
      blobs.store.set('bad.jpg', new Uint8Array([9]));
      let tries = 0;
      codec.thumbnail = async () => {
        tries++;
        throw new Error('not an image');
      };
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      expect(await svc.makeMissingMediums()).toBe(0);
      expect(await svc.makeMissingMediums()).toBe(0);
      expect(tries).toBe(1);
      expect((await svc.get('bad'))!.mediumFilename).toBeNull();
      vi.restoreAllMocks();
    });
  });

  describe('importPhoto', () => {
    const backup = (over: Record<string, unknown> = {}) => ({
      id: 'imp',
      filename: 'imp.jpg',
      originalName: 'Imp.jpg',
      width: 10,
      height: 20,
      createdAt: '2026-05-01T12:00:00.000Z',
      correspondences: corr(2),
      ...over,
    });

    it('imports every field with the id and creation date of the backup', async () => {
      const r = await svc.importPhoto(
        backup({
          manualPlacement: { projPerPx: 0.5 },
          dsoIds: ['M1'],
          labels: ['x'],
          notes: 'n',
          integrations: [
            { frames: 2, seconds: 3, filter: 'L' },
            { frames: 0, seconds: 0, filter: '' },
          ],
          thumbFilename: 'imp_thumb.jpg',
          observationDate: '2026-01-01',
          pointsOfInterest: [{ name: 'p', categoryId: 'c' }, null],
          captureDetails: { gain: 1, bogus: 2 },
          gearSetupId: ` ${'s'.repeat(70)} `,
        }),
        'skip',
      );
      expect(r).toBe('imported');
      expect(await svc.get('imp')).toMatchObject({
        id: 'imp',
        filename: 'imp.jpg',
        originalName: 'Imp.jpg',
        width: 10,
        height: 20,
        createdAt: '2026-05-01T12:00:00.000Z',
        manualPlacement: { projPerPx: 0.5 },
        dsoIds: ['M1'],
        labels: ['x'],
        notes: 'n',
        integrations: [{ frames: 2, seconds: 3, filter: 'L' }],
        thumbFilename: 'imp_thumb.jpg',
        observationDate: '2026-01-01',
        pointsOfInterest: [{ name: 'p', categoryId: 'c' }],
        captureDetails: { gain: 1 },
        gearSetupId: 's'.repeat(64),
      });
      expect((await svc.get('imp'))!.correspondences).toHaveLength(2);
    });

    it('fills what the backup lacks: file name, display name, size, the date of the clock, empty lists', async () => {
      for (const name of ['min.jpg', 'f.png', 'old.jpg'])
        blobs.store.set(name, new Uint8Array([1]));
      await svc.importPhoto({ id: 'min' }, 'skip');
      expect(await svc.get('min')).toMatchObject({
        filename: 'min.jpg',
        originalName: 'min',
        // the size of the stored picture, as the fake codec reads it
        width: 100,
        height: 50,
        dsoIds: [],
        notes: '',
        thumbFilename: null,
        observationDate: null,
        gearSetupId: null,
        quarterTurns: 0,
        correspondences: [],
      });
      expect((await svc.get('min'))!.createdAt).toBe('2026-07-01T00:00:00.000Z');
      await svc.importPhoto({ id: 'named', filename: 'f.png' }, 'skip');
      // a backup made before schema version 16 holds the date in the database's old form
      await svc.importPhoto({ id: 'old', createdAt: '2026-03-04 05:06:07' }, 'skip');
      expect((await svc.get('old'))!.createdAt).toBe('2026-03-04T05:06:07.000Z');
      expect((await svc.get('named'))!.originalName).toBe('f.png');
    });

    it('measures the stored picture when the size is missing or not a pixel count, shown as the browser turns it', async () => {
      blobs.store.set('imp.jpg', new Uint8Array([1]));
      codec.info = { width: 100, height: 50, orientation: 6 };
      await svc.importPhoto(backup({ width: 0, height: '20' }), 'skip');
      expect(await svc.get('imp')).toMatchObject({ width: 50, height: 100 });
      // a backup's own size is kept as it is
      await svc.importPhoto(backup({ id: 'kept', width: 7, height: 9 }), 'skip');
      expect(await svc.get('kept')).toMatchObject({ width: 7, height: 9 });
    });

    it('refuses a photo without a size whose picture is missing or not an image, and writes nothing', async () => {
      const e = await rejection(svc.importPhoto(backup({ width: undefined }), 'skip'));
      expect(e.code).toBe('CANNOT_DETERMINE_DIMENSIONS');
      blobs.store.set('imp.jpg', new Uint8Array([1]));
      codec.info = null;
      const list = [
        { photo: backup({ id: 'ok' }), strategy: 'skip' as const },
        { photo: backup({ height: null }), strategy: 'skip' as const },
      ];
      expect((await rejection(svc.importPhotos(list))).code).toBe('CANNOT_DETERMINE_DIMENSIONS');
      expect(await ids()).toEqual([]);
      // a photo that is skipped is not refused
      await svc.insert(newPhoto('imp'));
      expect(await svc.importPhoto(backup({ width: undefined }), 'skip')).toBe('skipped');
    });

    it('keeps how the photo is shown turned, and reads anything but 1, 2 or 3 as 0', async () => {
      await svc.importPhoto({ id: 't3', width: 4, height: 3, quarterTurns: 3 }, 'skip');
      expect((await svc.get('t3'))!.quarterTurns).toBe(3);
      for (const [id, turns] of [
        ['t4', 4],
        ['tneg', -1],
        ['thalf', 1.5],
        ['tstr', '2'],
      ] as const) {
        await svc.importPhoto({ id, width: 4, height: 3, quarterTurns: turns }, 'skip');
        expect((await svc.get(id))!.quarterTurns).toBe(0);
      }
    });

    it('skip leaves an existing photo unchanged and says so', async () => {
      await svc.importPhoto(backup({ notes: 'old' }), 'skip');
      expect(
        await svc.importPhoto(backup({ notes: 'new', correspondences: corr(3) }), 'skip'),
      ).toBe('skipped');
      const p = (await svc.get('imp'))!;
      expect(p.notes).toBe('old');
      expect(p.correspondences).toHaveLength(2);
    });

    it('replace deletes the existing photo first, correspondences included', async () => {
      await svc.importPhoto(backup({ notes: 'old' }), 'skip');
      expect(
        await svc.importPhoto(backup({ notes: 'new', correspondences: corr(3) }), 'replace'),
      ).toBe('imported');
      const p = (await svc.get('imp'))!;
      expect(p.notes).toBe('new');
      expect(p.correspondences).toHaveLength(3);
      expect(await ids()).toEqual(['imp']);
    });

    it('deletes the photos of replaceIds once it is written, and keeps them when it is skipped', async () => {
      await svc.insert(newPhoto('old', { correspondences: corr(2) }));
      await svc.insert(newPhoto('other'));
      expect(await svc.importPhoto(backup(), 'skip', ['old'])).toBe('imported');
      expect(await ids()).toEqual(['other', 'imp']);
      expect(await svc.importPhoto(backup({ notes: 'again' }), 'skip', ['other'])).toBe('skipped');
      expect(await ids()).toEqual(['other', 'imp']);
    });

    it('is all or nothing: repeated pointIndex rolls the photo back', async () => {
      await expect(
        svc.importPhoto(backup({ correspondences: [corr(1)[0], corr(1)[0]] }), 'skip'),
      ).rejects.toThrow(/UNIQUE constraint failed/);
      expect(await svc.list()).toEqual([]);
      // a failed replace keeps the photo it was about to replace
      await svc.importPhoto(backup({ notes: 'keep' }), 'skip');
      await expect(
        svc.importPhoto(backup({ correspondences: [corr(1)[0], corr(1)[0]] }), 'replace'),
      ).rejects.toThrow();
      expect((await svc.get('imp'))!.notes).toBe('keep');
    });

    it('appends to the draw order', async () => {
      await svc.insert(newPhoto('a'));
      await svc.importPhoto(backup(), 'skip');
      expect(await ids()).toEqual(['a', 'imp']);
    });

    it('importPhotos writes a list in order: an id taken here or earlier in the list is skipped under skip', async () => {
      await svc.insert(newPhoto('a'));
      const r = await svc.importPhotos([
        { photo: backup({ id: 'a' }), strategy: 'skip', replaceIds: [] },
        { photo: backup({ id: 'b' }), strategy: 'skip' },
        { photo: backup({ id: 'b', notes: 'second' }), strategy: 'skip' },
        { photo: backup({ id: 'b', notes: 'third' }), strategy: 'replace' },
      ]);
      expect(r).toEqual(['skipped', 'imported', 'skipped', 'imported']);
      expect(await ids()).toEqual(['a', 'b']);
      expect((await svc.get('b'))!.notes).toBe('third');
      expect(await svc.importPhotos([])).toEqual([]);
    });

    it('importPhotos deletes the photos a written one replaces, and keeps those of a skipped one', async () => {
      await svc.insert(newPhoto('a'));
      await svc.insert(newPhoto('old1'));
      await svc.insert(newPhoto('old2'));
      const r = await svc.importPhotos([
        { photo: backup({ id: 'a' }), strategy: 'skip', replaceIds: ['old1'] },
        { photo: backup({ id: 'n' }), strategy: 'skip', replaceIds: ['old2'] },
      ]);
      expect(r).toEqual(['skipped', 'imported']);
      expect(await ids()).toEqual(['a', 'old1', 'n']);
    });

    it('importPhotos writes nothing when one photo of the list is refused', async () => {
      await expect(
        svc.importPhotos([
          { photo: backup({ id: 'ok' }), strategy: 'skip' },
          {
            photo: backup({ id: 'bad', correspondences: [corr(1)[0], corr(1)[0]] }),
            strategy: 'skip',
          },
        ]),
      ).rejects.toThrow();
      expect(await ids()).toEqual([]);
    });

    it.each([
      { filename: '../victim.png' },
      { filename: 'sub\\victim.png' },
      { filename: '.hidden.jpg' },
      { filename: 'imp.exe' },
      { filename: undefined, id: '../imp' },
      { thumbFilename: '../../victim_thumb.jpg' },
    ])(
      'importPhotos refuses a file name outside the photo folder and reads no file: %o',
      async (over) => {
        const get = vi.spyOn(blobs, 'get');
        const e = await rejection(svc.importPhotos([{ photo: backup(over), strategy: 'skip' }]));
        expect(e.code).toBe('INVALID_ENTRY_PATH');
        expect(get).not.toHaveBeenCalled();
        expect(await ids()).toEqual([]);
      },
    );

    it('removing a photo whose stored name leaves the photo folder deletes the row and no file', async () => {
      await svc.insert(newPhoto('a'));
      conn.prepare("UPDATE photos SET filename = '../victim.png' WHERE id = 'a'").run();
      await blobs.put('../victim.png', new Uint8Array(1));
      await svc.remove('a');
      expect(await ids()).toEqual([]);
      expect(blobs.store.has('../victim.png')).toBe(true);
    });

    it('importPhotos makes the same round trips for one photo or many', async () => {
      const list = (n: number) =>
        Array.from({ length: n }, (_, i) => ({
          photo: backup({ id: `m${n}-${i}`, correspondences: corr(5) }),
          strategy: 'skip' as const,
        }));
      // begin, the read of the ids, one batch, commit
      expect(await calls(() => svc.importPhotos(list(1)))).toBe(4);
      expect(await calls(() => svc.importPhotos(list(12)))).toBe(4);
    });

    it('makes a fixed number of round trips whatever the number of correspondences', async () => {
      expect(
        await calls(() => svc.importPhoto(backup({ id: 'x1', correspondences: corr(2) }), 'skip')),
      ).toBe(4);
      expect(
        await calls(() => svc.importPhoto(backup({ id: 'x2', correspondences: corr(80) }), 'skip')),
      ).toBe(4);
      expect(
        await calls(() =>
          svc.importPhoto(backup({ id: 'x3', correspondences: corr(80) }), 'replace'),
        ),
      ).toBe(4);
      // skipped: begin, the read of the ids, commit
      expect(await calls(() => svc.importPhoto(backup({ id: 'x3' }), 'skip'))).toBe(3);
      // the photos it replaces go in the batch of the correspondences
      expect(
        await calls(() =>
          svc.importPhoto(backup({ id: 'x4', correspondences: corr(2) }), 'skip', ['x1', 'x2']),
        ),
      ).toBe(4);
    });
  });
  describe('rotateRight', () => {
    const placement = {
      centerRa: 10,
      centerDec: 41,
      rotationDeg: 30,
      projPerPx: 0.001,
      mirrorX: false,
      mirrorY: false,
    };
    const stored = async () => {
      await svc.insert(newPhoto('p1', { manualPlacement: JSON.stringify(placement) as never }));
      await blobs.put('p1.jpg', new Uint8Array([1, 2, 3]));
      await blobs.put('p1_thumb.jpg', new Uint8Array([7]));
    };

    it('shows the photo turned a quarter more, and leaves its picture and its pixels alone', async () => {
      await stored();
      const before = await svc.get('p1');
      const turned = await svc.rotateRight('p1');
      expect(turned).toEqual({ ...before, quarterTurns: 1 });
      expect(await svc.get('p1')).toEqual(turned);
      // the picture and its thumbnail are not touched: nothing is lost
      expect([...blobs.store.keys()].sort()).toEqual(['p1.jpg', 'p1_thumb.jpg']);
      expect([...(await blobs.get('p1.jpg'))!]).toEqual([1, 2, 3]);
    });

    it('counts the turns 1, 2, 3 and back to 0', async () => {
      await stored();
      const turns = [];
      for (let i = 0; i < 4; i++) turns.push((await svc.rotateRight('p1')).quarterTurns);
      expect(turns).toEqual([1, 2, 3, 0]);
    });

    it('is PHOTO_NOT_FOUND for an unknown photo', async () => {
      expect((await rejection(svc.rotateRight('nope'))).kind).toBe('notFound');
    });

    it('makes a fixed number of round trips whatever the number of correspondences', async () => {
      for (const [id, n] of [
        ['few', 2],
        ['many', 80],
      ] as const) {
        await svc.insert(newPhoto(id, { correspondences: corr(n) }));
        await blobs.put(`${id}.jpg`, new Uint8Array([1, 2, 3]));
      }
      // the one update, the photo and its correspondences read back
      expect(await calls(() => svc.rotateRight('few'))).toBe(3);
      expect(await calls(() => svc.rotateRight('many'))).toBe(3);
    });
  });

  describe('upload, list with sizes and delete', () => {
    const file = (name = 'm31.png') => ({
      name,
      bytes: new Uint8Array([1, 2, 3]),
    });
    const stored = () => [...blobs.store.keys()].sort();
    const rows = async () => (await svc.list()).map((p) => p.id);

    it('exposes the thumbnail constants and the thumbnail name rule', () => {
      expect(THUMB_SIZE).toBe(400);
      expect(THUMB_QUALITY).toBe(75);
      expect(thumbnailNameOf('abc.png')).toBe('abc_thumb.jpg');
      expect(thumbnailNameOf('a.b.webp')).toBe('a.b_thumb.jpg');
    });

    it('stores the image and its thumbnail under the id, then the row', async () => {
      const r = await svc.upload(file(), validFields({ displayName: 'Andromeda' }));
      expect(r.photo).toMatchObject({
        id: 'id-1',
        filename: 'id-1.png',
        thumbFilename: 'id-1_thumb.jpg',
        originalName: 'Andromeda',
        width: 100,
        height: 50,
      });
      expect(r.warnings).toEqual([]);
      expect(r.source).toEqual({ width: 100, height: 50 });
      expect(stored()).toEqual(['id-1.png', 'id-1_thumb.jpg']);
      expect(await rows()).toEqual(['id-1']);
      expect(await svc.get('id-1')).toEqual(r.photo);
    });

    it('swaps width and height for orientations 5 to 8 only', async () => {
      for (const [o, swapped] of [
        [1, false],
        [4, false],
        [5, true],
        [6, true],
        [8, true],
      ] as const) {
        codec.info = { width: 100, height: 50, orientation: o };
        const { photo, source } = await svc.upload(file(), validFields());
        expect([photo.width, photo.height]).toEqual(swapped ? [50, 100] : [100, 50]);
        expect(source).toEqual({ width: 100, height: 50, orientation: o });
      }
    });

    it('keeps the lower-cased extension of the file name', async () => {
      const { photo } = await svc.upload(file('SKY.JPEG'), validFields());
      expect(photo.filename).toBe('id-1.jpeg');
    });

    it('refuses a bad extension or bad correspondences before touching the image', async () => {
      let probed = 0;
      codec.probe = async () => {
        probed++;
        return { width: 1, height: 1 };
      };
      expect((await rejection(svc.upload(file('x.gif'), validFields()))).code).toBe(
        'INVALID_EXTENSION',
      );
      expect(
        (await rejection(svc.upload(file(), { correspondences: JSON.stringify([corr(1)[0]]) })))
          .code,
      ).toBe('MIN_CORRESPONDENCES');
      expect(probed).toBe(0);
      expect(stored()).toEqual([]);
    });

    it('answers INVALID_IMAGE with the first body when the probe fails, and stores nothing', async () => {
      codec.info = null;
      const e = await rejection(svc.upload(file(), validFields()));
      expect(e.kind).toBe('invalid');
      expect(e.body).toEqual({
        error: 'Fichier image invalide ou corrompu',
        code: 'INVALID_IMAGE',
      });
      expect(stored()).toEqual([]);
      expect(await rows()).toEqual([]);
    });

    it('answers INVALID_IMAGE with the other body when the orientation cannot be baked', async () => {
      codec.failBake = true;
      const e = await rejection(svc.upload(file(), validFields()));
      expect(e.body).toEqual({
        error: "Impossible de traiter l'image (format non supporté ou fichier corrompu)",
        code: 'INVALID_IMAGE',
      });
      expect(stored()).toEqual([]);
      expect(await rows()).toEqual([]);
    });

    it('answers the same body when the image cannot be written', async () => {
      blobs.put = async () => {
        throw new Error('disk full');
      };
      const e = await rejection(svc.upload(file(), validFields()));
      expect(e.code).toBe('INVALID_IMAGE');
      expect(await rows()).toEqual([]);
    });

    it('goes on when the thumbnail fails: a warning, the row, the image and no thumbnail file', async () => {
      codec.failThumbnail = true;
      const r = await svc.upload(file(), validFields());
      expect(r.warnings).toHaveLength(1);
      expect(r.warnings[0].code).toBe('THUMBNAIL_FAILED');
      expect((r.warnings[0].error as Error).message).toBe('thumbnail failed');
      expect(r.photo.thumbFilename).toBe('id-1_thumb.jpg');
      expect(stored()).toEqual(['id-1.png']);
      expect(await rows()).toEqual(['id-1']);
    });

    it('rejects a repeated pointIndex before any file is written', async () => {
      const dup = JSON.stringify([
        { pointIndex: 0, photoX: 1, photoY: 1, starHip: 1 },
        { pointIndex: 0, photoX: 2, photoY: 2, starHip: 2 },
      ]);
      const e = await rejection(svc.upload(file(), validFields({ correspondences: dup })));
      expect(e.kind).toBe('invalid');
      expect(e.code).toBe('DUPLICATE_POINT_INDEX');
      expect(e.body).toEqual({ error: 'pointIndex en double', code: 'DUPLICATE_POINT_INDEX' });
      expect(await rows()).toEqual([]);
      expect(stored()).toEqual([]);
    });

    it('removes the image and the thumbnail when the insert fails, and reports the error', async () => {
      const failing = createPhotoService({
        db: {
          ...counting,
          batch: async () => {
            throw new Error('insert failed');
          },
        } as SqlDb,
        newId: () => 'id-9',
        now: () => 0,
        images: codec,
        blobs,
      });
      await expect(failing.upload(file(), validFields())).rejects.toThrow('insert failed');
      expect(stored()).toEqual([]);
      expect(await rows()).toEqual([]);
    });

    it('makes the same number of round trips whatever the number of correspondences', async () => {
      const many = (n: number) =>
        validFields({
          correspondences: JSON.stringify(
            Array.from({ length: n }, (_, i) => ({
              pointIndex: i,
              photoX: i,
              photoY: i,
              starHip: i + 1,
            })),
          ),
        });
      // the batch (photo and correspondences), then the two reads
      expect(await calls(() => svc.upload(file(), many(2)))).toBe(3);
      expect(await calls(() => svc.upload(file(), many(50)))).toBe(3);
    });

    it('lists with the size of each image, null when the image is missing', async () => {
      const a = await svc.upload(file(), validFields());
      const b = await svc.upload(file('b.png'), validFields());
      blobs.store.delete(b.photo.filename);
      const list = await svc.listWithSizes();
      expect(list.map((p) => [p.id, p.fileSize])).toEqual([
        [a.photo.id, 3],
        [b.photo.id, null],
      ]);
      expect(await calls(() => svc.listWithSizes())).toBe(2);
    });

    it('removes the image, its thumbnail and the row; a missing photo is PHOTO_NOT_FOUND', async () => {
      const a = await svc.upload(file(), validFields());
      await svc.upload(file('b.png'), validFields());
      await svc.remove(a.photo.id);
      expect(stored()).toEqual(['id-2.png', 'id-2_thumb.jpg']);
      expect(await rows()).toEqual(['id-2']);
      const e = await rejection(svc.remove('nope'));
      expect(e.code).toBe('PHOTO_NOT_FOUND');
      expect(e.kind).toBe('notFound');
      expect(stored()).toEqual(['id-2.png', 'id-2_thumb.jpg']);
    });

    it('removes a photo whose files are already gone', async () => {
      const a = await svc.upload(file(), validFields());
      blobs.store.clear();
      await svc.remove(a.photo.id);
      expect(await rows()).toEqual([]);
    });

    it('keeps the row when a file cannot be removed (files go first)', async () => {
      const a = await svc.upload(file(), validFields());
      blobs.remove = async () => {
        throw new Error('locked');
      };
      await expect(svc.remove(a.photo.id)).rejects.toThrow('locked');
      expect(await rows()).toEqual([a.photo.id]);
    });

    it('removes several photos, counting the ones that existed, in a fixed number of round trips', async () => {
      for (const n of ['a', 'b', 'c', 'd', 'e']) await svc.upload(file(`${n}.png`), validFields());
      const two = await calls(() => svc.removeMany(['id-1', 'id-3', 'id-3', 'ghost', 7 as any]));
      expect(stored()).toEqual([
        'id-2.png',
        'id-2_thumb.jpg',
        'id-4.png',
        'id-4_thumb.jpg',
        'id-5.png',
        'id-5_thumb.jpg',
      ]);
      expect(await rows()).toEqual(['id-2', 'id-4', 'id-5']);
      const three = await calls(() => svc.removeMany(['id-2', 'id-4', 'id-5']));
      expect(three).toBe(two);
    });

    it('removeAll deletes every row with its image and thumbnail, in a fixed number of round trips', async () => {
      expect(await svc.removeAll()).toBe(0);
      for (const n of ['a', 'b']) await svc.upload(file(`${n}.png`), validFields());
      const two = await calls(() => svc.removeAll());
      expect(stored()).toEqual([]);
      expect(await rows()).toEqual([]);
      for (const n of ['a', 'b', 'c', 'd']) await svc.upload(file(`${n}.png`), validFields());
      expect(await calls(() => svc.removeAll())).toBe(two);
      expect(stored()).toEqual([]);
    });

    it('returns how many were removed, and nothing for an empty or unusable list', async () => {
      await svc.upload(file(), validFields());
      expect(await svc.removeMany(['ghost'])).toBe(0);
      expect(await svc.removeMany([])).toBe(0);
      expect(await svc.removeMany([1 as any])).toBe(0);
      expect(await svc.removeMany(['id-1', 'id-1'])).toBe(1);
      expect(stored()).toEqual([]);
    });

    it.each([['x'], [{}], [null], [5], [undefined]])(
      'refuses ids %j that is not an array',
      async (ids) => {
        const err = await svc.removeMany(ids as any).catch((e) => e);
        expect(err).toMatchObject({
          kind: 'invalid',
          code: 'IDS_NOT_ARRAY',
          message: 'ids must be an array',
        });
      },
    );

    it('ensureThumbnail makes a missing thumbnail, leaves an existing one, ignores a missing image', async () => {
      await blobs.put('x.png', new Uint8Array([9]));
      await svc.ensureThumbnail('x.png', 'x_thumb.jpg');
      expect(stored()).toEqual(['x.png', 'x_thumb.jpg']);
      blobs.store.set('x_thumb.jpg', new Uint8Array([5, 5]));
      await svc.ensureThumbnail('x.png', 'x_thumb.jpg');
      expect(blobs.store.get('x_thumb.jpg')).toEqual(new Uint8Array([5, 5]));
      await svc.ensureThumbnail('none.png', 'none_thumb.jpg');
      expect(stored()).toEqual(['x.png', 'x_thumb.jpg']);
      codec.failThumbnail = true;
      await blobs.put('y.png', new Uint8Array([9]));
      await expect(svc.ensureThumbnail('y.png', 'y_thumb.jpg')).rejects.toThrow();
    });

    it('ensureThumbnail with replace makes the thumbnail again without looking for the old one', async () => {
      await blobs.put('z.png', new Uint8Array([9]));
      blobs.store.set('z_thumb.jpg', new Uint8Array([5, 5]));
      const size = vi.spyOn(blobs, 'size');
      await svc.ensureThumbnail('z.png', 'z_thumb.jpg', true);
      expect(size).not.toHaveBeenCalled();
      expect(blobs.store.get('z_thumb.jpg')).not.toEqual(new Uint8Array([5, 5]));
    });
  });
});
