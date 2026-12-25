import { reportError } from '../platform/error-hook';
/**
 * Photos, the data part: the `photos` and `star_correspondences` rows, the checks of the upload form and of
 * the metadata, placement and order routes, and the rules that clean what is stored. Image and file work
 * (reading the picture, writing it to disk, thumbnails) is not here: the route still does it.
 * A photo's correspondences are deleted with it by `ON DELETE CASCADE` (foreign keys must be on).
 */
import type { ErrorCode } from '../domain/error-codes';
import { DomainError } from '../domain/errors';
import type {
  BackupPhoto,
  PhotoUploadFile,
  PhotoUploadResult,
  PhotoWithSize,
  ManualPlacementInput,
  NewPhotoInput,
  PhotoCorrespondenceInput,
  PhotoImportStrategy,
  PhotoMetadataChanges,
  UploadFields,
  UploadMetadata,
} from '../domain/photos';
import { isSafeBlobName, type BlobStore } from '../ports/blob-store';
import type { ImageCodec, ImageInfo } from '../ports/image-codec';
import type { SqlDb, SqlStatement, SqlValue } from '../ports/sql-db';
import type {
  CaptureDetails,
  OnlineSolve,
  Photo,
  PhotoCorrespondence,
  PhotoIntegration,
  PointOfInterest,
  QuarterTurns,
} from '../types';
import { sanitizeCaptureDetails } from '../wcs';
import { stripGps } from '../strip-gps';
import { integrationRowHasData } from '../integration-rows';
import { sanitizeFitsCards, type FitsCard } from '../fits-header';

/** Extensions an uploaded photo may have (lower case, with the dot). */
export const ALLOWED_PHOTO_EXTENSIONS: ReadonlySet<string> = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
]);

/** The most correspondences one upload may carry. */
export const MAX_CORRESPONDENCES = 100;

/** The longer side of a thumbnail, in pixels. */
export const THUMB_SIZE = 400;
/** The JPEG quality of a thumbnail. */
export const THUMB_QUALITY = 75;

/** The longer side of a photo's medium-sized copy, in pixels: the sky map shows it between the thumbnail and the full picture. */
export const MEDIUM_SIZE = 2048;
/** The JPEG quality of a medium-sized copy. */
export const MEDIUM_QUALITY = 85;
/**
 * Only a picture whose longer side is over this gets a medium-sized copy: a smaller one is decoded and drawn quickly
 * enough on its own.
 */
export const MEDIUM_MIN_SOURCE = 3072;

/** Whether a picture of this size gets a medium-sized copy. */
export const needsMedium = (width: number, height: number): boolean =>
  Math.max(width, height) > MEDIUM_MIN_SOURCE;

/** The name of the medium-sized copy of the image file `filename` (the extension becomes `_medium.jpg`). */
export const mediumNameOf = (filename: string): string =>
  filename.replace(/(\.[^.]+)$/, '_medium.jpg');

/** The name of the thumbnail of the image file `filename` (the extension becomes `_thumb.jpg`). */
export const thumbnailNameOf = (filename: string): string =>
  filename.replace(/(\.[^.]+)$/, '_thumb.jpg');

/**
 * Whether the picture and thumbnail names a backup gives a photo are plain file names of an allowed extension: a name
 * such as `../x.png` would reach a file outside the photo folder.
 */
export function hasSafeFileNames(p: {
  id?: unknown;
  filename?: unknown;
  thumbFilename?: unknown;
}): boolean {
  const filename = p.filename ?? `${String(p.id)}.jpg`;
  const names =
    typeof p.thumbFilename === 'string' && p.thumbFilename
      ? [filename, p.thumbFilename]
      : [filename];
  return names.every((n) => isSafeBlobName(n) && ALLOWED_PHOTO_EXTENSIONS.has(extensionOf(n)));
}

export interface PhotoServiceDeps {
  db: SqlDb;
  newId: () => string;
  /** The clock, in milliseconds since the epoch; it dates a new photo, and a restored one that has no date. */
  now: () => number;
  images: ImageCodec;
  blobs: BlobStore;
}

export interface PhotoService {
  /** Every photo with its correspondences, in draw order (no `fileSize`: the route adds it from the file). */
  list(): Promise<Photo[]>;
  /** One photo, or undefined when there is no such row. Same shape as an entry of `list()`. */
  get(id: string): Promise<Photo | undefined>;
  /** The name of the photo's image file, or undefined when there is no such photo. */
  fileNameOf(id: string): Promise<string | undefined>;
  /**
   * Writes the photo row (last in the draw order) and its correspondences in one atomic batch, and returns
   * the stored photo. A repeated `pointIndex` makes the whole write fail and leaves nothing behind.
   */
  insert(input: NewPhotoInput): Promise<Photo>;
  /**
   * The checks of `POST /api/photos` that need no image, in their order: the extension of `fileName`, then
   * the `correspondences` field (JSON, none or 2 to 100 items, each item valid; none stores the photo without a
   * placement, "À résoudre"). Returns the correspondences in the form they are stored. Throws `invalid` with the codes
   * `INVALID_EXTENSION`, `INVALID_JSON`, `MIN_CORRESPONDENCES`, `MAX_CORRESPONDENCES`, `INVALID_POINT_INDEX`,
   * `INVALID_PHOTO_X`, `INVALID_PHOTO_Y`, `INVALID_STAR_HIP`, `DUPLICATE_POINT_INDEX`.
   */
  validateUpload(fileName: string, fields: UploadFields): PhotoCorrespondenceInput[];
  /**
   * Places a stored photo, or places it again: its correspondences and manual placement are replaced, and its online
   * solve ends. Either is needed. Returns the photo as stored. Throws `notFound` (`PHOTO_NOT_FOUND`), `invalid`
   * (`EMPTY_PLACEMENT`, and the correspondence codes of `validateUpload`).
   */
  setPlacement(
    id: string,
    placement: {
      correspondences?: readonly PhotoCorrespondence[];
      manualPlacement?: ManualPlacementInput | null;
    },
  ): Promise<Photo>;
  /**
   * Keeps the astrometry.net solve of a photo stored without a placement (cleaned), or forgets it with null. Throws
   * `notFound` (`PHOTO_NOT_FOUND`), `invalid` (`INVALID_ONLINE_SOLVE`).
   */
  setOnlineSolve(id: string, solve: OnlineSolve | null): Promise<void>;
  /** Parses and cleans the other fields of the upload form; a field that does not parse falls back to its empty value. */
  readUploadMetadata(fileName: string, fields: UploadFields): UploadMetadata;
  /**
   * The whole of `POST /api/photos`, in order: the checks that need no image, the probe (`INVALID_IMAGE`), the
   * orientation baked into the stored image `<id><ext>`, without its GPS position (`INVALID_IMAGE`), the thumbnail `<id>_thumb.jpg` (a failure
   * is a warning in the result, the upload goes on), the medium-sized copy `<id>_medium.jpg` of a large picture (a
   * failure leaves the photo without one, for `makeMissingMediums`), then the insert. Files are written outside any transaction and
   * are not removed when the insert fails.
   */
  upload(file: PhotoUploadFile, fields: UploadFields): Promise<PhotoUploadResult>;
  /** The list with `fileSize` read from the blob store (null when the image is missing). */
  listWithSizes(): Promise<PhotoWithSize[]>;
  /**
   * Deletes a photo: its image, its thumbnail and its medium-sized copy, then its row. Throws `notFound` (`PHOTO_NOT_FOUND`) when there is no
   * such photo.
   */
  remove(id: string): Promise<void>;
  /** Deletes the photos with these ids (files, then rows). Returns how many existed. Ids that are not strings are ignored. Throws `invalid` (`IDS_NOT_ARRAY`) when `ids` is not an array. */
  removeMany(ids: readonly string[]): Promise<number>;
  /**
   * Makes the thumbnail `thumbFilename` from the image `filename` when the image exists and the thumbnail does not.
   * Rejects when the picture cannot be read or written; used after a backup import.
   */
  ensureThumbnail(filename: string, thumbFilename: string, replace?: boolean): Promise<void>;
  /** Replaces the metadata of a photo. Returns the cleaned `originalName` when one was given. Throws `notFound` (`PHOTO_NOT_FOUND`). */
  updateMetadata(id: string, changes: PhotoMetadataChanges): Promise<{ originalName?: string }>;
  /** Stores the placement as JSON, or clears it when `placement` is falsy. Throws `notFound` (`PHOTO_NOT_FOUND`). */
  setManualPlacement(id: string, placement: ManualPlacementInput | undefined): Promise<void>;
  /**
   * Gives every photo the draw position of its index in `photoIds`, which must hold every existing id exactly
   * once. Throws `invalid` (`INVALID_PHOTO_ORDER`).
   */
  setOrder(photoIds: readonly string[]): Promise<void>;
  /** Deletes one photo row (not its files). Returns whether there was one. */
  removeRow(id: string): Promise<boolean>;
  /** Deletes the rows with these ids (not their files). Returns how many existed. Ids that are not strings are ignored. */
  removeRows(ids: readonly string[]): Promise<number>;
  /**
   * Turns a photo a quarter to the right as it is shown (`quarterTurns`, 0 to 3). Its picture, its thumbnail and
   * what is measured in their pixels are left as they are, so nothing is lost and the photo keeps its place on the
   * sky. Throws `notFound` (`PHOTO_NOT_FOUND`) when there is no such photo. Returns the photo as stored.
   */
  rotateRight(id: string): Promise<Photo>;
  /**
   * The header cards of the raw or solved file the photo's data was read from, as stored (empty when there are
   * none). Throws `notFound` (`PHOTO_NOT_FOUND`).
   */
  getFitsHeaders(id: string): Promise<FitsCard[]>;
  /**
   * Replaces the stored header cards (cleaned, at most `MAX_FITS_CARDS` and `MAX_FITS_HEADERS_JSON` characters);
   * an empty list clears them. Throws `notFound` (`PHOTO_NOT_FOUND`).
   */
  setFitsHeaders(id: string, cards: unknown): Promise<void>;
  /** Deletes every photo row (not the files). Returns how many there were. */
  removeAllRows(): Promise<number>;
  /** Deletes every photo: the rows, the images, the thumbnails and the medium-sized copies. Returns how many there were. */
  removeAll(): Promise<number>;
  /**
   * For each of `names`, every stored photo with that display name, in the order of `names`, then in the order the
   * photos are stored.
   */
  findByOriginalNames(names: readonly string[]): Promise<{ originalName: string; id: string }[]>;
  /**
   * Writes one photo of a backup manifest in one transaction, with the id it has there. With `skip` an existing
   * id is left alone ('skipped'); with `replace` it is deleted first. The photos `replaceIds` are deleted in the same
   * transaction once the photo is written, and kept when it is skipped. A photo the manifest gives no size takes the
   * size of its stored picture; throws `invalid` (`CANNOT_DETERMINE_DIMENSIONS`) when that picture cannot be read.
   */
  importPhoto(
    photo: BackupPhoto,
    strategy: PhotoImportStrategy,
    replaceIds?: readonly string[],
  ): Promise<'imported' | 'skipped'>;
  /**
   * Writes several photos as `importPhoto` does, in order, in one transaction: an id taken by a photo here or by
   * an earlier one of the list is skipped under `skip`. Returns the outcome of each, in the order of `items`.
   */
  importPhotos(
    items: readonly {
      photo: BackupPhoto;
      strategy: PhotoImportStrategy;
      replaceIds?: readonly string[];
    }[],
  ): Promise<('imported' | 'skipped')[]>;
  /**
   * Gives each photo stored with a width or height of 0 or less the size of its stored picture, in one grouped
   * write. A photo whose picture is missing or not an image is left as it is. Returns the number of photos repaired.
   */
  repairSizes(): Promise<number>;
  /**
   * Makes the medium-sized copy of each large picture that has none (photos stored before copies were made, restored
   * from a backup, or whose copy failed at upload), one at a time, and stores its name. A picture that cannot be
   * shrunk is left without one and not tried again. Returns the number of copies made.
   */
  makeMissingMediums(): Promise<number>;
}

export interface PhotoRow {
  id: string;
  filename: string;
  original_name: string;
  width: number;
  height: number;
  created_at: string;
  manual_placement: string | null;
  dso_ids: string | null;
  labels: string | null;
  points_of_interest: string | null;
  notes: string | null;
  integrations: string | null;
  thumb_filename: string | null;
  medium_filename: string | null;
  observation_date: string | null;
  capture_details: string | null;
  gear_setup_id?: string | null;
  observatory_id?: string | null;
  quarter_turns: number | null;
  /** JSON list of header cards; absent in the visit photos table. */
  fits_headers?: string | null;
  /** JSON `OnlineSolve` of a photo stored without a placement; absent in the visit photos table. */
  online_solve?: string | null;
}

/** The longest stored header list, as JSON text: cards past it are dropped. */
export const MAX_FITS_HEADERS_JSON = 256 * 1024;

/** The header cards as stored: cleaned and cut to `MAX_FITS_HEADERS_JSON`; null for none. */
export function fitsHeadersJson(cards: unknown): string | null {
  const clean = sanitizeFitsCards(cards);
  while (clean.length > 0 && JSON.stringify(clean).length > MAX_FITS_HEADERS_JSON) {
    clean.length = Math.floor(clean.length * 0.9);
  }
  return clean.length > 0 ? JSON.stringify(clean) : null;
}

export interface CorrespondenceRow {
  photo_id: string;
  point_index: number;
  photo_x: number;
  photo_y: number;
  star_hip: number;
  star_name: string;
  star_ra: number | null;
  star_dec: number | null;
}

const INSERT_PHOTO = `INSERT INTO photos (id, filename, original_name, width, height, created_at, manual_placement, dso_ids, labels, points_of_interest, notes, integrations, display_order, thumb_filename, observation_date, capture_details, gear_setup_id, medium_filename, online_solve, observatory_id)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT MAX(display_order) + 1 FROM photos), 0), ?, ?, ?, ?, ?, ?, ?)`;
const INSERT_PHOTO_WITH_ID = `INSERT OR IGNORE INTO photos (id, filename, original_name, width, height, created_at, manual_placement, dso_ids, labels, points_of_interest, notes, integrations, display_order, thumb_filename, observation_date, capture_details, gear_setup_id, quarter_turns, fits_headers, online_solve, observatory_id)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT MAX(display_order) + 1 FROM photos), 0), ?, ?, ?, ?, ?, ?, ?, ?)`;
const INSERT_CORRESPONDENCE =
  'INSERT INTO star_correspondences (photo_id, point_index, photo_x, photo_y, star_hip, star_name, star_ra, star_dec) VALUES (?, ?, ?, ?, ?, ?, ?, ?)';
const SELECT_PHOTOS = 'SELECT * FROM photos ORDER BY display_order ASC, created_at ASC, id ASC';
const SELECT_PHOTO = 'SELECT * FROM photos WHERE id = ?';
const SELECT_CORRESPONDENCES = 'SELECT * FROM star_correspondences ORDER BY point_index';
const SELECT_CORRESPONDENCES_FOR =
  'SELECT * FROM star_correspondences WHERE photo_id = ? ORDER BY point_index';
const SELECT_FILENAME = 'SELECT filename FROM photos WHERE id = ?';
const SELECT_IDS = 'SELECT id FROM photos';
const SELECT_IDS_FILENAMES = 'SELECT id, filename, medium_filename FROM photos';
const SELECT_FILES_OF = 'SELECT id, filename, medium_filename FROM photos WHERE id = ?';
const SELECT_NAMES = 'SELECT id, original_name FROM photos ORDER BY rowid ASC';
const DELETE_PHOTO = 'DELETE FROM photos WHERE id = ?';
const DELETE_ALL_PHOTOS = 'DELETE FROM photos';
const UPDATE_PLACEMENT = 'UPDATE photos SET manual_placement = ? WHERE id = ?';
/** A placement found later: it replaces the old one and ends the photo's online solve. */
const UPDATE_FULL_PLACEMENT =
  'UPDATE photos SET manual_placement = ?, online_solve = NULL WHERE id = ?';
const DELETE_CORRESPONDENCES_OF = 'DELETE FROM star_correspondences WHERE photo_id = ?';
const UPDATE_ONLINE_SOLVE = 'UPDATE photos SET online_solve = ? WHERE id = ?';
const UPDATE_TURN_RIGHT = 'UPDATE photos SET quarter_turns = (quarter_turns + 1) % 4 WHERE id = ?';
const UPDATE_METADATA =
  'UPDATE photos SET dso_ids = ?, labels = ?, points_of_interest = ?, notes = ?, integrations = ?, observation_date = ?, capture_details = ?, gear_setup_id = ?, observatory_id = CASE WHEN ? THEN ? ELSE observatory_id END WHERE id = ?';
const UPDATE_METADATA_WITH_NAME =
  'UPDATE photos SET dso_ids = ?, labels = ?, points_of_interest = ?, notes = ?, integrations = ?, observation_date = ?, capture_details = ?, gear_setup_id = ?, observatory_id = CASE WHEN ? THEN ? ELSE observatory_id END, original_name = ? WHERE id = ?';
const SELECT_FITS_HEADERS = 'SELECT fits_headers FROM photos WHERE id = ?';
const UPDATE_FITS_HEADERS = 'UPDATE photos SET fits_headers = ? WHERE id = ?';
const UPDATE_DRAW_ORDER = 'UPDATE photos SET display_order = ? WHERE id = ?';
const SELECT_UNSIZED = 'SELECT id, filename FROM photos WHERE width <= 0 OR height <= 0';
const UPDATE_SIZE = 'UPDATE photos SET width = ?, height = ? WHERE id = ?';
/** The `medium_filename` of a picture whose copy could not be made: not NULL, so start-up does not decode it again. */
const NO_MEDIUM = '';

/** What deleting a photo's files needs of its row. */
interface FilesRow {
  id: string;
  filename: string;
  medium_filename: string | null;
}

const photoNotFoundBody = { error: 'Photo introuvable', code: 'PHOTO_NOT_FOUND' } as const;

/** The error for a photo id with no row; the routes also send it when `fileNameOf` finds nothing. */
export const photoNotFound = (): DomainError =>
  new DomainError('notFound', photoNotFoundBody.error, {
    code: photoNotFoundBody.code,
    body: photoNotFoundBody,
  });

const invalidUpload = (message: string, code: ErrorCode): DomainError =>
  new DomainError('invalid', message, { code, body: { error: message, code } });

const invalidOrder = (message: string): DomainError =>
  new DomainError('invalid', message, {
    code: 'INVALID_PHOTO_ORDER',
    body: { error: message, code: 'INVALID_PHOTO_ORDER' },
  });

/**
 * Accept only well-formed POI entries: a non-empty trimmed name (≤100 chars) and a
 * string categoryId. Orphan categoryIds (category since deleted) are preserved — the
 * UI resolves them to an "Uncategorized" group at render time. An optional ra/dec
 * position is kept only when both are finite and in range.
 */
export function sanitizePois(rows: unknown): PointOfInterest[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .map((entry: any) => {
      const poi: PointOfInterest = {
        name: typeof entry?.name === 'string' ? entry.name.trim().slice(0, 100) : '',
        categoryId: typeof entry?.categoryId === 'string' ? entry.categoryId.slice(0, 64) : '',
      };
      const ra = entry?.ra;
      const dec = entry?.dec;
      if (
        typeof ra === 'number' &&
        typeof dec === 'number' &&
        Number.isFinite(ra) &&
        Number.isFinite(dec) &&
        ra >= 0 &&
        ra < 360 &&
        dec >= -90 &&
        dec <= 90
      ) {
        poi.ra = ra;
        poi.dec = dec;
      }
      return poi;
    })
    .filter((entry) => entry.name.length > 0 && entry.categoryId.length > 0);
}

/**
 * Integration rows as they are stored and returned: each row is read as whole, non-negative numbers (anything else
 * is 0, "not given") and a trimmed filter, and a row with nothing in it (no frame count, no length and no filter) is
 * dropped. A partial row stays: "N/A × 10 s", "183 × N/A" or a filter alone are all something the user wrote down.
 */
export function sanitizeIntegrationRows(rows: unknown): PhotoIntegration[] {
  if (!Array.isArray(rows)) return [];
  const whole = (value: unknown) =>
    Number.isInteger(Number(value)) && Number(value) >= 0 ? Number(value) : 0;
  return rows
    .map((entry: any) => ({
      frames: whole(entry?.frames),
      seconds: whole(entry?.seconds),
      filter: typeof entry?.filter === 'string' ? entry.filter.trim() : '',
    }))
    .filter(integrationRowHasData);
}

/** The extension of a file name, lower-cased, with its dot ('' when there is none). Both slashes separate folders. */
function extensionOf(fileName: string): string {
  const base = fileName.slice(Math.max(fileName.lastIndexOf('/'), fileName.lastIndexOf('\\')) + 1);
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || base === '..') return '';
  return base.slice(dot).toLowerCase();
}

/** A string FK (gear setup id) trimmed to a bounded value, or null. */
function cleanSetupId(val: unknown): string | null {
  return typeof val === 'string' && val.trim().length > 0 ? val.trim().slice(0, 64) : null;
}

/** A number of quarter turns, 0 to 3; anything else is 0. */
function cleanQuarterTurns(val: unknown): QuarterTurns {
  return val === 1 || val === 2 || val === 3 ? val : 0;
}

const ONLINE_SOLVE_STATES: ReadonlySet<string> = new Set([
  'solving',
  'offline',
  'unfinished',
  'failed',
]);

/** An online solve as it may be stored, or null when it is not one (unknown state, no send date). */
export function sanitizeOnlineSolve(val: unknown): OnlineSolve | null {
  if (!val || typeof val !== 'object') return null;
  const v = val as Record<string, unknown>;
  if (typeof v.state !== 'string' || !ONLINE_SOLVE_STATES.has(v.state)) return null;
  if (typeof v.sentAt !== 'string' || !v.sentAt) return null;
  const text = (x: unknown, max: number) =>
    typeof x === 'string' && x ? x.slice(0, max) : undefined;
  const submissionId =
    Number.isInteger(v.submissionId) && (v.submissionId as number) > 0
      ? (v.submissionId as number)
      : undefined;
  const jobId = text(v.jobId, 100);
  const checkedAt = text(v.checkedAt, 50);
  const error = text(v.error, 1000);
  return {
    state: v.state as OnlineSolve['state'],
    sentAt: v.sentAt.slice(0, 50),
    ...(submissionId ? { submissionId } : {}),
    ...(jobId ? { jobId } : {}),
    ...(checkedAt ? { checkedAt } : {}),
    ...(v.fits === true ? { fits: true } : {}),
    ...(error ? { error } : {}),
  };
}

/** An online solve as its column stores it: cleaned JSON, or null for none (or one that is not valid). */
function onlineSolveJson(solve: unknown): string | null {
  const clean = solve ? sanitizeOnlineSolve(solve) : null;
  return clean ? JSON.stringify(clean) : null;
}

/** The `onlineSolve` field of a photo read from its row: absent when there is none. */
function onlineSolveOf(json: string | null | undefined): { onlineSolve?: OnlineSolve } {
  const solve = parseSanitized(json ?? null, sanitizeOnlineSolve, null);
  return solve ? { onlineSolve: solve } : {};
}

function parseJsonArray(val: string | null): string[] {
  if (!val) return [];
  try {
    const parsed = JSON.parse(val);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseSanitized<T>(val: string | null, sanitize: (v: unknown) => T, empty: T): T {
  if (!val) return empty;
  try {
    return sanitize(JSON.parse(val));
  } catch {
    return empty;
  }
}

/**
 * The one place that turns a `photos` row (plus its correspondence rows) into the API shape: the list, the
 * single read and the upload response all go through here, so they can never drift. A new metadata column is
 * wired in here once.
 * The rows of a visited sky's photos go through here too (`services/shared-skies.ts`).
 */
export function rowToPhoto(p: PhotoRow, corr: readonly CorrespondenceRow[]): Photo {
  return {
    id: p.id,
    filename: p.filename,
    originalName: p.original_name,
    width: p.width,
    height: p.height,
    createdAt: p.created_at,
    ...(p.manual_placement ? { manualPlacement: JSON.parse(p.manual_placement) } : {}),
    dsoIds: parseJsonArray(p.dso_ids),
    labels: parseJsonArray(p.labels),
    pointsOfInterest: parseSanitized(p.points_of_interest, sanitizePois, []),
    notes: p.notes ?? '',
    integrations: parseSanitized(p.integrations, sanitizeIntegrationRows, []),
    observationDate: p.observation_date ?? null,
    captureDetails: parseSanitized(p.capture_details, sanitizeCaptureDetails, {}),
    gearSetupId: p.gear_setup_id ?? null,
    observatoryId: p.observatory_id ?? null,
    thumbFilename: p.thumb_filename ?? null,
    mediumFilename: p.medium_filename || null,
    quarterTurns: cleanQuarterTurns(p.quarter_turns),
    ...(p.fits_headers ? { hasFitsHeaders: true } : {}),
    ...onlineSolveOf(p.online_solve),
    correspondences: corr.map((c) => ({
      pointIndex: c.point_index,
      photoX: c.photo_x,
      photoY: c.photo_y,
      starHip: c.star_hip,
      starName: c.star_name,
      ...(c.star_ra != null ? { starRa: c.star_ra } : {}),
      ...(c.star_dec != null ? { starDec: c.star_dec } : {}),
    })),
  };
}

function correspondenceStatements(
  photoId: string,
  correspondences: readonly PhotoCorrespondenceInput[],
): SqlStatement[] {
  return correspondences.map((c) => ({
    sql: INSERT_CORRESPONDENCE,
    params: [
      photoId,
      c.pointIndex,
      c.photoX,
      c.photoY,
      c.starHip,
      c.starName,
      c.starRa ?? null,
      c.starDec ?? null,
    ] as SqlValue[],
  }));
}

/**
 * The correspondences of an upload form (JSON text) or of a placement (a list): none, or 2 to 100 items, each valid,
 * no repeated `pointIndex`. Returns them as they are stored. Throws `invalid` (`INVALID_JSON`, `MIN_CORRESPONDENCES`,
 * `MAX_CORRESPONDENCES`, `INVALID_POINT_INDEX`, `INVALID_PHOTO_X`, `INVALID_PHOTO_Y`, `INVALID_STAR_HIP`,
 * `DUPLICATE_POINT_INDEX`).
 */
function checkCorrespondences(raw: string | readonly unknown[]): PhotoCorrespondenceInput[] {
  let correspondences: any[];
  if (typeof raw === 'string') {
    try {
      correspondences = JSON.parse(raw);
    } catch {
      throw invalidUpload('JSON des correspondances invalide', 'INVALID_JSON');
    }
  } else {
    correspondences = [...raw];
  }
  if (Array.isArray(correspondences) && correspondences.length === 0) return [];
  if (!Array.isArray(correspondences) || correspondences.length < 2) {
    throw invalidUpload('Au moins 2 correspondances requises', 'MIN_CORRESPONDENCES');
  }
  if (correspondences.length > MAX_CORRESPONDENCES) {
    throw invalidUpload(
      `Trop de correspondances (max ${MAX_CORRESPONDENCES})`,
      'MAX_CORRESPONDENCES',
    );
  }

  // Validate each correspondence field
  for (const c of correspondences) {
    if (!Number.isInteger(c.pointIndex) || c.pointIndex < 0) {
      throw invalidUpload('pointIndex invalide (entier >= 0 attendu)', 'INVALID_POINT_INDEX');
    }
    if (typeof c.photoX !== 'number' || !Number.isFinite(c.photoX) || c.photoX < 0) {
      throw invalidUpload('photoX invalide (nombre positif attendu)', 'INVALID_PHOTO_X');
    }
    if (typeof c.photoY !== 'number' || !Number.isFinite(c.photoY) || c.photoY < 0) {
      throw invalidUpload('photoY invalide (nombre positif attendu)', 'INVALID_PHOTO_Y');
    }
    // starHip=0 is allowed when starRa/starDec are provided (direct RA/Dec input)
    if (c.starHip === 0) {
      if (
        typeof c.starRa !== 'number' ||
        !Number.isFinite(c.starRa) ||
        typeof c.starDec !== 'number' ||
        !Number.isFinite(c.starDec)
      ) {
        throw invalidUpload('starRa/starDec requis quand starHip=0', 'INVALID_STAR_HIP');
      }
    } else if (!Number.isInteger(c.starHip) || c.starHip <= 0) {
      throw invalidUpload('starHip invalide (entier positif attendu)', 'INVALID_STAR_HIP');
    }
  }

  // The table has UNIQUE(photo_id, point_index): refuse a repeat before any file is written.
  if (new Set(correspondences.map((c) => c.pointIndex)).size !== correspondences.length) {
    throw invalidUpload('pointIndex en double', 'DUPLICATE_POINT_INDEX');
  }

  return correspondences.map((c) => ({
    pointIndex: c.pointIndex,
    photoX: c.photoX,
    photoY: c.photoY,
    starHip: c.starHip,
    starName: c.starName || '',
    starRa: c.starRa ?? null,
    starDec: c.starDec ?? null,
  }));
}

export function createPhotoService(deps: PhotoServiceDeps): PhotoService {
  const { db, newId, now, images, blobs } = deps;

  async function readOne(id: string): Promise<Photo | undefined> {
    const row = await db.get<PhotoRow>(SELECT_PHOTO, [id]);
    if (!row) return undefined;
    return rowToPhoto(row, await db.all<CorrespondenceRow>(SELECT_CORRESPONDENCES_FOR, [id]));
  }

  /** The size a stored picture is shown at; null when it is missing or not an image. */
  async function measureStored(
    filename: string,
  ): Promise<{ width: number; height: number } | null> {
    const bytes = await blobs.get(filename).catch(() => null);
    return bytes ? images.probe(bytes).then(shownSize, () => null) : null;
  }

  /** Deletes a photo's picture, its thumbnail and, when it has one, its medium-sized copy. */
  async function removeFiles(r: FilesRow): Promise<void> {
    // A name outside the photo folder (from a backup imported before names were checked) is left alone.
    for (const name of [r.filename, thumbnailNameOf(r.filename), r.medium_filename]) {
      if (name && isSafeBlobName(name)) await blobs.remove(name);
    }
  }

  const service: PhotoService = {
    async list() {
      const photos = await db.all<PhotoRow>(SELECT_PHOTOS);
      const byPhoto = new Map<string, CorrespondenceRow[]>();
      for (const c of await db.all<CorrespondenceRow>(SELECT_CORRESPONDENCES)) {
        const list = byPhoto.get(c.photo_id) ?? [];
        list.push(c);
        byPhoto.set(c.photo_id, list);
      }
      return photos.map((p) => rowToPhoto(p, byPhoto.get(p.id) ?? []));
    },

    get: readOne,

    async fileNameOf(id) {
      return (await db.get<{ filename: string }>(SELECT_FILENAME, [id]))?.filename;
    },

    async upload(file, fields) {
      // The checks that need no image (extension, correspondences), in their order.
      const correspondences = service.validateUpload(file.name, fields ?? {});
      const fileExt = extensionOf(file.name);

      // Reading the size fails for a file that is not an image.
      let source: ImageInfo;
      try {
        source = await images.probe(file.bytes);
      } catch {
        throw invalidUpload('Fichier image invalide ou corrompu', 'INVALID_IMAGE');
      }
      const { width, height } = shownSize(source);

      // The orientation is baked into the stored file, which keeps the coordinate space consistent.
      const id = newId();
      const filename = `${id}${fileExt || '.jpg'}`;
      let baked: Uint8Array;
      try {
        // The file keeps its metadata, except the position a camera or a phone wrote in it.
        baked = stripGps(await images.bakeOrientation(file.bytes, fileExt || '.jpg'));
        await blobs.put(filename, baked);
      } catch {
        throw invalidUpload(
          "Impossible de traiter l'image (format non supporté ou fichier corrompu)",
          'INVALID_IMAGE',
        );
      }

      const warnings: PhotoUploadResult['warnings'] = [];
      const thumbFilename = `${id}_thumb.jpg`;
      try {
        await blobs.put(thumbFilename, await images.thumbnail(baked, THUMB_SIZE, THUMB_QUALITY));
      } catch (error) {
        warnings.push({ code: 'THUMBNAIL_FAILED', error });
      }
      let mediumFilename: string | null = null;
      if (needsMedium(width, height)) {
        try {
          await blobs.put(
            mediumNameOf(filename),
            await images.thumbnail(baked, MEDIUM_SIZE, MEDIUM_QUALITY),
          );
          mediumFilename = mediumNameOf(filename);
        } catch (error) {
          // The map shows the full picture meanwhile; makeMissingMediums tries again.
          reportError('photo_medium_copy_failed', error);
        }
      }

      const meta = service.readUploadMetadata(file.name, fields ?? {});
      let photo: Photo;
      try {
        photo = await service.insert({
          id,
          filename,
          originalName: meta.displayName,
          width,
          height,
          correspondences,
          manualPlacement: meta.manualPlacement,
          dsoIds: meta.dsoIds,
          labels: meta.labels,
          notes: meta.notes,
          integrations: meta.integrations,
          thumbFilename,
          mediumFilename,
          observationDate: meta.observationDate,
          pointsOfInterest: meta.pointsOfInterest,
          captureDetails: meta.captureDetails,
          gearSetupId: meta.gearSetupId,
          observatoryId: meta.observatoryId,
          // A placed photo has no online solve to follow.
          onlineSolve: correspondences.length || meta.manualPlacement ? null : meta.onlineSolve,
        });
      } catch (error) {
        // Nothing refers to the files of this upload any more: do not leave them behind.
        await blobs.remove(filename).catch(() => undefined);
        await blobs.remove(thumbFilename).catch(() => undefined);
        if (mediumFilename) await blobs.remove(mediumFilename).catch(() => undefined);
        throw error;
      }
      return {
        photo,
        source: {
          width: source.width,
          height: source.height,
          ...(source.orientation ? { orientation: source.orientation } : {}),
        },
        warnings,
      };
    },

    async listWithSizes() {
      const list = await service.list();
      const sizes = await Promise.all(list.map((p) => blobs.size(p.filename).catch(() => null)));
      return list.map((p, i) => ({ ...p, fileSize: sizes[i] }));
    },

    async remove(id) {
      const row = await db.get<FilesRow>(SELECT_FILES_OF, [id]);
      if (!row) throw photoNotFound();
      await removeFiles(row);
      await service.removeRow(id);
    },

    async removeMany(ids) {
      if (!Array.isArray(ids)) {
        throw new DomainError('invalid', 'ids must be an array', { code: 'IDS_NOT_ARRAY' });
      }
      const wanted = new Set(ids.filter((id): id is string => typeof id === 'string'));
      if (wanted.size === 0) return 0;
      const doomed = (await db.all<FilesRow>(SELECT_IDS_FILENAMES)).filter((r) => wanted.has(r.id));
      for (const r of doomed) await removeFiles(r);
      return service.removeRows(doomed.map((r) => r.id));
    },

    async ensureThumbnail(filename, thumbFilename, replace = false) {
      // `replace`: the image has just been written and the thumbnail is made again without looking for the old one
      // (looking for a missing file is an error the phone's file plugin writes to the console).
      if (!replace) {
        if ((await blobs.size(filename)) === null || (await blobs.size(thumbFilename)) !== null) {
          return;
        }
      }
      const bytes = await blobs.get(filename);
      if (!bytes) return;
      await blobs.put(thumbFilename, await images.thumbnail(bytes, THUMB_SIZE, THUMB_QUALITY));
    },

    async insert(input) {
      await db.batch([
        {
          sql: INSERT_PHOTO,
          params: [
            input.id,
            input.filename,
            input.originalName,
            input.width,
            input.height,
            new Date(now()).toISOString(),
            input.manualPlacement ?? null,
            JSON.stringify(input.dsoIds ?? []),
            JSON.stringify(input.labels ?? []),
            JSON.stringify(sanitizePois(input.pointsOfInterest ?? [])),
            input.notes ?? '',
            JSON.stringify(sanitizeIntegrationRows(input.integrations ?? [])),
            input.thumbFilename ?? null,
            input.observationDate ?? null,
            JSON.stringify(sanitizeCaptureDetails(input.captureDetails ?? {})),
            cleanSetupId(input.gearSetupId),
            input.mediumFilename ?? null,
            onlineSolveJson(input.onlineSolve),
            cleanSetupId(input.observatoryId),
          ],
        },
        ...correspondenceStatements(input.id, input.correspondences),
      ]);
      return (await readOne(input.id))!;
    },

    validateUpload(fileName, fields) {
      const ext = extensionOf(fileName);
      if (!ALLOWED_PHOTO_EXTENSIONS.has(ext)) {
        throw invalidUpload(`Extension non autorisée : ${ext}`, 'INVALID_EXTENSION');
      }
      // No correspondences: the photo is stored without a placement ("À résoudre"), placed later (`setPlacement`).
      const corrJson = fields?.correspondences;
      if (!corrJson) return [];
      return checkCorrespondences(corrJson);
    },

    async setPlacement(id, placement) {
      const correspondences = Array.isArray(placement?.correspondences)
        ? checkCorrespondences(placement.correspondences)
        : [];
      const manual = placement?.manualPlacement ? JSON.stringify(placement.manualPlacement) : null;
      if (correspondences.length === 0 && !manual) {
        throw invalidUpload('Placement vide', 'EMPTY_PLACEMENT');
      }
      if (!(await db.get<{ filename: string }>(SELECT_FILENAME, [id]))) throw photoNotFound();
      await db.batch([
        { sql: DELETE_CORRESPONDENCES_OF, params: [id] },
        { sql: UPDATE_FULL_PLACEMENT, params: [manual, id] },
        ...correspondenceStatements(id, correspondences),
      ]);
      return (await readOne(id))!;
    },

    async setOnlineSolve(id, solve) {
      const clean = solve ? sanitizeOnlineSolve(solve) : null;
      if (solve && !clean) {
        throw new DomainError('invalid', 'Résolution en ligne invalide', {
          code: 'INVALID_ONLINE_SOLVE',
        });
      }
      const json = clean ? JSON.stringify(clean) : null;
      if ((await db.run(UPDATE_ONLINE_SOLVE, [json, id])).changes === 0) throw photoNotFound();
    },

    readUploadMetadata(fileName, fields) {
      const f = (fields ?? {}) as Record<string, any>;

      // The stored image has the size the browser showed, so the placement scale is 1; a placement without
      // `projPerPx` becomes NaN, which JSON stores as null.
      let manualPlacement: string | null = null;
      if (f.manualPlacement) {
        try {
          const placement = JSON.parse(f.manualPlacement);
          manualPlacement = JSON.stringify({ ...placement, projPerPx: placement.projPerPx / 1 });
        } catch {
          // Invalid JSON, ignore
        }
      }

      let dsoIds: string[] = [];
      let labels: string[] = [];
      let pointsOfInterest: PointOfInterest[] = [];
      let integrations: PhotoIntegration[] = [];
      let captureDetails: CaptureDetails = {};
      try {
        dsoIds = JSON.parse(f.dsoIds || '[]');
        if (!Array.isArray(dsoIds)) dsoIds = [];
      } catch {
        dsoIds = [];
      }
      try {
        labels = JSON.parse(f.labels || '[]');
        if (!Array.isArray(labels)) labels = [];
      } catch {
        labels = [];
      }
      try {
        pointsOfInterest = sanitizePois(JSON.parse(f.pointsOfInterest || '[]'));
      } catch {
        pointsOfInterest = [];
      }
      try {
        integrations = sanitizeIntegrationRows(JSON.parse(f.integrations || '[]'));
      } catch {
        integrations = [];
      }
      try {
        captureDetails = sanitizeCaptureDetails(JSON.parse(f.captureDetails || '{}'));
      } catch {
        captureDetails = {};
      }
      const notes = typeof f.notes === 'string' ? f.notes.slice(0, 5000) : '';
      const observationDate =
        typeof f.observationDate === 'string' && f.observationDate.trim()
          ? f.observationDate.trim().slice(0, 50)
          : null;
      const gearSetupId =
        typeof f.gearSetupId === 'string' && f.gearSetupId.trim()
          ? f.gearSetupId.trim().slice(0, 64)
          : null;
      const observatoryId =
        typeof f.observatoryId === 'string' && f.observatoryId.trim()
          ? f.observatoryId.trim().slice(0, 64)
          : null;
      const displayName =
        typeof f.displayName === 'string' && f.displayName.trim()
          ? f.displayName.trim().slice(0, 255)
          : fileName;
      let onlineSolve: OnlineSolve | null = null;
      try {
        onlineSolve = f.onlineSolve ? sanitizeOnlineSolve(JSON.parse(f.onlineSolve)) : null;
      } catch {
        onlineSolve = null;
      }

      return {
        manualPlacement,
        dsoIds,
        labels,
        pointsOfInterest,
        integrations,
        notes,
        observationDate,
        captureDetails,
        gearSetupId,
        observatoryId,
        displayName,
        onlineSolve,
      };
    },

    async updateMetadata(id, changes) {
      const b = (changes ?? {}) as Record<string, any>;
      const dsoIds = Array.isArray(b.dsoIds) ? b.dsoIds : [];
      const labels = Array.isArray(b.labels) ? b.labels : [];
      const pointsOfInterest = sanitizePois(b.pointsOfInterest);
      const integrations = sanitizeIntegrationRows(b.integrations);
      const captureDetails = sanitizeCaptureDetails(b.captureDetails);
      const notes = typeof b.notes === 'string' ? b.notes.slice(0, 5000) : '';
      const originalName: string | undefined =
        typeof b.originalName === 'string' && b.originalName.trim()
          ? b.originalName.trim().slice(0, 255)
          : undefined;
      const observationDate: string | null =
        typeof b.observationDate === 'string' && b.observationDate.trim()
          ? b.observationDate.trim().slice(0, 50)
          : null;
      const gearSetupId = cleanSetupId(b.gearSetupId);
      const hasObservatory = 'observatoryId' in b ? 1 : 0;
      const observatoryId = cleanSetupId(b.observatoryId);

      const values: SqlValue[] = [
        JSON.stringify(dsoIds),
        JSON.stringify(labels),
        JSON.stringify(pointsOfInterest),
        notes,
        JSON.stringify(integrations),
        observationDate,
        JSON.stringify(captureDetails),
        gearSetupId,
        hasObservatory,
        observatoryId,
      ];
      const result =
        originalName !== undefined
          ? await db.run(UPDATE_METADATA_WITH_NAME, [...values, originalName, id])
          : await db.run(UPDATE_METADATA, [...values, id]);
      if (result.changes === 0) throw photoNotFound();
      return originalName !== undefined ? { originalName } : {};
    },

    async setManualPlacement(id, placement) {
      const json = placement ? JSON.stringify(placement) : null;
      if ((await db.run(UPDATE_PLACEMENT, [json, id])).changes === 0) throw photoNotFound();
    },

    async rotateRight(id) {
      if ((await db.run(UPDATE_TURN_RIGHT, [id])).changes === 0) throw photoNotFound();
      return (await readOne(id))!;
    },

    async getFitsHeaders(id) {
      const row = await db.get<{ fits_headers: string | null }>(SELECT_FITS_HEADERS, [id]);
      if (!row) throw photoNotFound();
      return parseSanitized(row.fits_headers, sanitizeFitsCards, []);
    },

    async setFitsHeaders(id, cards) {
      if ((await db.run(UPDATE_FITS_HEADERS, [fitsHeadersJson(cards), id])).changes === 0) {
        throw photoNotFound();
      }
    },

    async setOrder(photoIds) {
      if (
        !Array.isArray(photoIds) ||
        photoIds.some((id) => typeof id !== 'string' || id.length === 0)
      ) {
        throw invalidOrder('photoIds must be a non-empty array of strings');
      }
      if (new Set(photoIds).size !== photoIds.length) {
        throw invalidOrder('photoIds contains duplicates');
      }
      // The check and the writes are one transaction, so the list cannot go stale in between.
      await db.transaction(async (tx) => {
        const allIds = new Set((await tx.all<{ id: string }>(SELECT_IDS)).map((r) => r.id));
        if (photoIds.length !== allIds.size || photoIds.some((id) => !allIds.has(id))) {
          throw invalidOrder('photoIds must include all existing photos exactly once');
        }
        if (photoIds.length > 0) {
          await tx.batch(photoIds.map((id, i) => ({ sql: UPDATE_DRAW_ORDER, params: [i, id] })));
        }
      });
    },

    async removeRow(id) {
      return (await db.run(DELETE_PHOTO, [id])).changes > 0;
    },

    async removeRows(ids) {
      const wanted = [...new Set(ids.filter((id): id is string => typeof id === 'string'))];
      if (wanted.length === 0) return 0;
      return db.transaction(async (tx) => {
        const existing = new Set((await tx.all<{ id: string }>(SELECT_IDS)).map((r) => r.id));
        const doomed = wanted.filter((id) => existing.has(id));
        if (doomed.length > 0) {
          await tx.batch(doomed.map((id) => ({ sql: DELETE_PHOTO, params: [id] })));
        }
        return doomed.length;
      });
    },

    async removeAll() {
      const rows = await db.all<FilesRow>(SELECT_IDS_FILENAMES);
      for (const r of rows) await removeFiles(r);
      return service.removeAllRows();
    },

    async removeAllRows() {
      return (await db.run(DELETE_ALL_PHOTOS)).changes;
    },

    async findByOriginalNames(names) {
      if (names.length === 0) return [];
      const idsByName = new Map<string, string[]>();
      for (const r of await db.all<{ id: string; original_name: string }>(SELECT_NAMES)) {
        const ids = idsByName.get(r.original_name);
        if (ids) ids.push(r.id);
        else idsByName.set(r.original_name, [r.id]);
      }
      const found: { originalName: string; id: string }[] = [];
      for (const name of names) {
        for (const id of idsByName.get(name) ?? []) found.push({ originalName: name, id });
      }
      return found;
    },

    async importPhoto(photo, strategy, replaceIds = []) {
      return (await service.importPhotos([{ photo, strategy, replaceIds }]))[0];
    },

    async importPhotos(items) {
      if (items.length === 0) return [];
      for (const { photo } of items) {
        if (!hasSafeFileNames(photo)) {
          throw new DomainError('invalid', 'Le fichier contient un chemin invalide.', {
            code: 'INVALID_ENTRY_PATH',
          });
        }
      }
      // The size of the stored picture of a photo the manifest gives none, read before the transaction (whose body
      // may await only its own calls); null when the picture is missing or not an image.
      const measured = new Map<number, { width: number; height: number } | null>();
      for (const [i, { photo }] of items.entries()) {
        const p = photo as unknown as Record<string, any>;
        if (isPixelCount(p.width) && isPixelCount(p.height)) continue;
        measured.set(i, await measureStored(p.filename ?? `${p.id}.jpg`));
      }
      return db.transaction(async (tx) => {
        // The ids taken: those here, then as the list writes and deletes them.
        const taken = new Set((await tx.all<{ id: string }>(SELECT_IDS)).map((r) => r.id));
        const results: ('imported' | 'skipped')[] = [];
        const statements: SqlStatement[] = [];
        for (const [i, { photo, strategy, replaceIds = [] }] of items.entries()) {
          const p = photo as unknown as Record<string, any>;
          const id: string = p.id;
          if (strategy !== 'replace' && taken.has(id)) {
            results.push('skipped');
            continue;
          }
          const size = measured.has(i) ? measured.get(i) : { width: p.width, height: p.height };
          if (!size) {
            throw invalidUpload(
              "Impossible de déterminer les dimensions de l'image",
              'CANNOT_DETERMINE_DIMENSIONS',
            );
          }
          const correspondences: PhotoCorrespondenceInput[] = Array.isArray(p.correspondences)
            ? p.correspondences
            : [];
          const others = replaceIds.filter((other) => other !== id);
          if (strategy === 'replace') statements.push({ sql: DELETE_PHOTO, params: [id] });
          statements.push(
            {
              sql: INSERT_PHOTO_WITH_ID,
              params: importParams({ ...p, ...size }, new Date(now()).toISOString()),
            },
            ...others.map((other) => ({ sql: DELETE_PHOTO, params: [other] })),
            ...correspondenceStatements(id, correspondences),
          );
          taken.add(id);
          others.forEach((other) => taken.delete(other));
          results.push('imported');
        }
        if (statements.length > 0) await tx.batch(statements);
        return results;
      });
    },

    async repairSizes() {
      const statements: SqlStatement[] = [];
      for (const r of await db.all<{ id: string; filename: string }>(SELECT_UNSIZED)) {
        const size = await measureStored(r.filename);
        if (size) statements.push({ sql: UPDATE_SIZE, params: [size.width, size.height, r.id] });
        else
          reportError(
            'photo_size_unreadable',
            new Error('The size cannot be read from the picture'),
          );
      }
      if (statements.length > 0) await db.batch(statements);
      return statements.length;
    },

    makeMissingMediums: () => makeMissingMediumsIn('photos', { db, blobs, images }),
  };
  return service;
}

/**
 * Makes the medium-sized copy of each large picture of `table` that has none, one at a time, and stores its name. A
 * picture that cannot be shrunk is left without one and not tried again. Returns the number of copies made.
 */
export async function makeMissingMediumsIn(
  table: 'photos' | 'shared_sky_photos',
  deps: Pick<PhotoServiceDeps, 'db' | 'blobs' | 'images'>,
): Promise<number> {
  const { db, blobs, images } = deps;
  const update = `UPDATE ${table} SET medium_filename = ? WHERE id = ?`;
  const rows = await db.all<{ id: string; filename: string }>(
    `SELECT id, filename FROM ${table}
     WHERE medium_filename IS NULL AND MAX(width, height) > ${MEDIUM_MIN_SOURCE}`,
  );
  let made = 0;
  for (const r of rows) {
    if (!isSafeBlobName(r.filename)) continue;
    const bytes = await blobs.get(r.filename);
    if (!bytes) continue;
    const name = mediumNameOf(r.filename);
    try {
      await blobs.put(name, await images.thumbnail(bytes, MEDIUM_SIZE, MEDIUM_QUALITY));
    } catch (error) {
      reportError('photo_medium_copy_failed', error);
      await db.run(update, [NO_MEDIUM, r.id]);
      continue;
    }
    // Stored at once rather than in one batch at the end: each copy takes seconds, and the app may be closed.
    await db.run(update, [name, r.id]);
    made++;
  }
  return made;
}

/** The size the picture is shown at: the browser applies its EXIF rotation, and orientations 5 to 8 swap width and height. */
function shownSize(info: ImageInfo): { width: number; height: number } {
  const swap = !!info.orientation && info.orientation >= 5 && info.orientation <= 8;
  return swap
    ? { width: info.height, height: info.width }
    : { width: info.width, height: info.height };
}

/** A width or height a picture can have: a whole number of pixels, at least one. */
const isPixelCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;

/** A date in the form the database wrote before schema version 16 (`YYYY-MM-DD HH:MM:SS`, UTC). */
const SQLITE_DATETIME = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/;

/** True when a backup manifest's photo is placed (reference points or a manual placement). */
function hasPlacement(p: Record<string, any>): boolean {
  return (
    Boolean(p.manualPlacement) || (Array.isArray(p.correspondences) && p.correspondences.length > 0)
  );
}

/** The parameters of `INSERT_PHOTO_WITH_ID` for a photo of a backup manifest. */
function importParams(p: Record<string, any>, nowIso: string): SqlValue[] {
  const id: string = p.id;
  return [
    id,
    p.filename ?? `${id}.jpg`,
    p.originalName ?? p.filename ?? id,
    p.width,
    p.height,
    typeof p.createdAt === 'string'
      ? p.createdAt.replace(SQLITE_DATETIME, '$1T$2.000Z')
      : (p.createdAt ?? nowIso),
    p.manualPlacement ? JSON.stringify(p.manualPlacement) : null,
    JSON.stringify(Array.isArray(p.dsoIds) ? p.dsoIds : []),
    JSON.stringify(Array.isArray(p.labels) ? p.labels : []),
    JSON.stringify(sanitizePois(p.pointsOfInterest)),
    typeof p.notes === 'string' ? p.notes : '',
    JSON.stringify(sanitizeIntegrationRows(p.integrations)),
    typeof p.thumbFilename === 'string' && p.thumbFilename ? p.thumbFilename : null,
    typeof p.observationDate === 'string' ? p.observationDate : null,
    JSON.stringify(sanitizeCaptureDetails(p.captureDetails)),
    cleanSetupId(p.gearSetupId),
    cleanQuarterTurns(p.quarterTurns),
    fitsHeadersJson(p.fitsHeaders),
    // A placed photo has no online solve to follow.
    hasPlacement(p) ? null : onlineSolveJson(p.onlineSolve),
    cleanSetupId(p.observatoryId),
  ];
}
