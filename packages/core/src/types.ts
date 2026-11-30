import type { FitsCard, FitsHeaderFacts } from './fits-header';

/** Binary/multiple-star metadata, from the curated public/data/star-multiples.json. */
export interface StarMultiplicity {
  /** Number of known stars in the system (2 = binary … up to 8). Source of truth;
   *  the display name (binary/triple/quadruple…) is derived from this count. */
  components: number;
  /** Separation of the primary pair, in arcseconds (string, e.g. "34.3"). */
  sep?: string;
}

export interface Star {
  hip: number;
  ra: number; // degrees [0, 360)
  dec: number; // degrees [-90, 90]
  mag: number;
  bv: number;
  name?: string;
  bayer?: string;
  flam?: string;
  constellation?: string;
  desig?: string;
  multiplicity?: StarMultiplicity;
  // ── render cache (see projectCached) ──
  _px?: number;
  _py?: number;
  _pg?: number;
  // ── horizon-visibility cache (see isBelowHorizonCached) ──
  _altDeg?: number;
  _belowHorizon?: boolean;
  _ag?: number;
}

export type ConstellationStyle = 'western' | 'stellarium' | 'rey' | 'chinese' | 'arabic';

export const IAU_CONSTELLATION_STYLES: ConstellationStyle[] = ['western', 'stellarium', 'rey'];

export function isIAUStyle(style: ConstellationStyle): boolean {
  return (IAU_CONSTELLATION_STYLES as string[]).includes(style);
}

export interface ConstellationLine {
  id: string;
  segments: [number, number][][];
}

export interface ConstellationInfo {
  id: string;
  name: string;
  displayName: string;
  ra: number;
  dec: number;
}

export interface PhotoCorrespondence {
  pointIndex: number;
  photoX: number;
  photoY: number;
  starHip: number;
  starName: string;
  starRa?: number; // direct RA (degrees) when starHip=0
  starDec?: number; // direct Dec (degrees) when starHip=0
}

export interface PhotoIntegration {
  frames: number;
  seconds: number;
  filter: string;
}

/** A non-DSO object captured in a photo (comet, asteroid, satellite, ISS, supernova…). */
export interface PointOfInterest {
  name: string;
  categoryId: string;
  /** Sky position in degrees — set when the POI was identified at a fixed position
   * (an identified asteroid, comet or supernova); such POIs are pinned on the photo
   * and the sky map. Names typed by hand have none. */
  ra?: number;
  dec?: number;
}

/** A user-managed POI category (e.g. Comet, Asteroid). Stored globally, not per-photo. */
export interface PoiCategory {
  id: string;
  name: string;
  color: string;
  position: number;
}

export interface Photo {
  id: string;
  filename: string;
  originalName: string;
  width: number;
  height: number;
  createdAt: string;
  correspondences: PhotoCorrespondence[];
  manualPlacement?: ManualPlacement; // Store manual placement params to recompute transform with current view
  dsoIds: string[];
  labels: string[];
  pointsOfInterest: PointOfInterest[];
  integrations?: PhotoIntegration[];
  observationDate?: string | null; // UTC ISO 8601 observation start (from DATE-OBS or user input)
  captureDetails?: CaptureDetails | null; // Optional parsed/manual capture fields (see capture-fields.ts)
  gearSetupId?: string | null; // Optional link to a gear setup (gear_setups.id)
  observatoryId?: string | null; // Optional link to the observatory it was taken from (observatories.id)
  notes: string;
  fileSize?: number | null; // Server-computed file size in bytes (present when loaded from API)
  thumbFilename?: string | null; // Low-res thumbnail filename (generated on upload)
  mediumFilename?: string | null; // Medium-sized copy of a large picture, shown between the thumbnail and the full picture
  quarterTurns?: QuarterTurns; // Quarters to the right the picture is shown turned (absent = 0); the file and everything measured in its pixels stay as stored
  hasFitsHeaders?: boolean; // The header cards of the raw/solved file its data came from are stored (read them with photos.getFitsHeaders)
  sharedSkyId?: string; // Set on a photo of a visited sky (someone else's, read-only); absent on the user's own photos
  sharedGear?: { setup?: string; telescope?: string; camera?: string; accessory?: string }; // A visited photo's gear, as text
  author?: string; // A visited photo's author: the name its sender shared it under, never editable here
  onlineSolve?: OnlineSolve; // The astrometry.net solve of a photo stored without a placement (absent once placed)
}

/**
 * Where an astrometry.net solve of a stored photo stands. The solve goes on on astrometry.net's server whatever the app
 * does, so its submission is kept with the photo and followed again later: the result is fetched without a new upload.
 * `solving`: followed now. `offline`: following stopped for want of the network. `unfinished`: astrometry.net had not
 * finished when the app stopped waiting ("En cours"). `failed`: the solve ended without a solution (`error`).
 */
export interface OnlineSolve {
  state: 'solving' | 'offline' | 'unfinished' | 'failed';
  /** astrometry.net's submission: a later check follows it (absent while the picture is being sent). */
  submissionId?: number;
  /** The solver's own job while this device follows it; unknown to it after a restart (the submission is then used). */
  jobId?: string;
  /** When the picture was sent (ISO date). */
  sentAt: string;
  /** When astrometry.net was last asked (ISO date). */
  checkedAt?: string;
  /** The picture sent was a FITS file: its rows count from the bottom, which the solution's pixels follow. */
  fits?: boolean;
  /** Why the solve failed (`failed`). */
  error?: string;
}

export type QuarterTurns = 0 | 1 | 2 | 3;

/** Optional per-photo capture fields keyed by field id (see CAPTURE_FIELDS in capture-fields.ts). */
export type CaptureDetails = Record<string, number | string>;

export interface AffineMatrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface ViewState {
  centerX: number;
  centerY: number;
  scale: number;
  rotationDeg: number;
  width: number;
  height: number;
}

export interface DetectedSpot {
  x: number; // pixel X (in the downscaled image)
  y: number; // pixel Y
  brightness: number; // sum of intensities in the component
  size: number; // number of pixels
}

export interface StarDetectionResult {
  spots: DetectedSpot[];
  imageWidth: number;
  imageHeight: number;
  scaleFromOriginal: number; // ratio analysed size / original size
}

export interface WCSDimensionWarning {
  sourceW: number;
  sourceH: number;
  targetW: number;
  targetH: number;
  aspectMismatch: boolean;
}

export interface ApiErrorDetails {
  httpStatus?: number;
  httpStatusText?: string;
  code?: string;
  method?: string;
  endpoint?: string;
  responseBody?: string;
}

export interface PlateSolveResult {
  success: boolean;
  correspondences?: PhotoCorrespondence[];
  error?: string;
  code?: string;
  errorDetails?: ApiErrorDetails;
  diagnostics?: string; // raw solver output for the collapsible details section
  sourceWidth?: number;
  sourceHeight?: number;
  dimensionWarning?: WCSDimensionWarning;
  dsoIds?: string[]; // DSOs detected in the field (populated by server-side solvers)
  dateObs?: string; // DATE-OBS from WCS header (UTC ISO 8601)
  expTime?: number; // EXPTIME from WCS header (seconds)
  stackCnt?: number; // STACKCNT from WCS header (frame count)
  filter?: string; // FILTER from WCS header (feeds the integration row)
  captureDetails?: CaptureDetails; // Parsed capture fields from WCS header
  /** Header values used to check that a solved/raw file belongs to the photo (also on failure). */
  facts?: FitsHeaderFacts;
  /** Every header card of a solved/raw file, as written (also on failure). */
  fitsHeaders?: FitsCard[];
  /** The solved/raw file is shorter than its header announces. */
  truncated?: boolean;
}

export interface AstrometrySolveStatus {
  jobId: string;
  status: 'pending' | 'solving' | 'solved' | 'failed' | 'timeout';
  correspondences?: PhotoCorrespondence[];
  error?: string;
  dsoIds?: string[];
  submissionId?: number;
}

export type DSOType =
  | 'GxS'
  | 'GxE'
  | 'GxL'
  | 'GxI'
  | 'Gx'
  | 'OC'
  | 'GC'
  | 'EN'
  | 'RN'
  | 'PN'
  | 'PPN' // protoplanetary nebula: a star shedding its envelope, just before the planetary-nebula stage
  | 'SNR'
  | 'DN'
  | 'MS' // multiple/double star — synthetic recommender target only (see multiple-stars.ts)
  | 'PS' // unrelated pair of stars aligned by chance (not a physical binary — hence not
  // "double star"), catalogued as a real DSO (e.g. M40/Winnecke 4), unlike synthetic-only MS
  | '?';

export interface DSO {
  id: string; // display ID (highest priority: M > NGC > IC > SH2 > LBN > LDN)
  ra: number; // degrés [0, 360)
  dec: number; // degrés [-90, 90]
  type: DSOType;
  majAxis: number | null; // arcminutes
  minAxis: number | null; // arcminutes (null → même que majAxis)
  pa: number; // angle de position, degrés E du nord
  mag: number | null;
  displayName: string | null;
  catalogs: string[]; // all catalog IDs: ["M42", "NGC1976", "LBN974"]
  emissionLines: string | null; // e.g. "OIII > HD", "mostly NII"
  constellation: string | null; // 3-letter IAU abbreviation, e.g. "Lyr"
  rating: number | null; // photographic interest 1–5 (null if missing from catalog)
  difficulty: number | null; // imaging difficulty 1–5 (null if missing from catalog)
  containerId: string | null; // id of the smallest larger DSO enclosing this one (zoom-gated inner objects), null if none
  priority: number; // precomputed render order (lower = drawn first); spatial-spread blue-noise rank
  catalog?: string | null; // precomputed catalog prefix at load (see getDSOCatalog), null if none
  multiplicity?: StarMultiplicity; // set only on synthetic 'MS' (multiple-star) targets — drives the result-card chip

  // ── render cache (see projectCached / dsoSizeCos2) ──
  _px?: number;
  _py?: number;
  _pg?: number;
  _cos2?: number; // cached angular-size dec factor for angularSizeToCanvasPx
  _cos2g?: number; // projection generation _cos2 was computed for
  _cos2z?: number; // cached angular-size altitude factor (zenith/local-sky mode)
  _cos2zg?: number; // projection generation _cos2z were computed for
  _naz?: number; // cached canvas angle of celestial north here, map rotation excluded (see dsoCanvasAngle)
  _nazE?: 1 | -1; // cached screen handedness of increasing RA at this point
  _nazg?: number; // projection generation _naz/_nazE were computed for
  // ── horizon-visibility cache (see isBelowHorizonCached) ──
  _altDeg?: number;
  _belowHorizon?: boolean;
  _ag?: number;
}

export interface DSOSearchResult {
  dso: DSO;
  label: string;
  score: number;
}

export interface ManualPlacement {
  centerRa: number;
  centerDec: number;
  rotationDeg: number;
  projPerPx: number; // unités de projection par pixel photo
  mirrorX: boolean;
  mirrorY: boolean;
  /** The angle is on the sky. Without it (a placement saved before) the angle is on screen, whatever the map's turn. */
  angleOnSky?: boolean;
}

export interface DSOUserOverride {
  names?: { fr?: string; en?: string; es?: string; de?: string };
  ra?: number;
  dec?: number;
  constellation?: string;
  rating?: number;
  difficulty?: number;
  type?: DSOType;
}

export type ViewMode = 'skymap' | 'gallery' | 'plans';
