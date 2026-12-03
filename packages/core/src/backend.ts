/**
 * The one object the app's data functions call (`src/api.ts`). On the desktop it is the HTTP backend
 * (`packages/backend-http`, which calls the server's routes); on the phone it is the local backend
 * (the services themselves). `testing/backend-contract.ts` holds the tests both must pass.
 *
 * Core has no DOM types, so a file, a progress callback and a cancellation have their own small types here.
 */
import type { NovaReuseResult, NovaSolveHints } from './domain/solve';
import type { LocalSolverApi } from './domain/solve';
import type {
  ExportRequest,
  ImportOptions,
  ImportPreviewResult,
  ImportResult,
} from './domain/backup';
import type { UploadFields } from './domain/photos';
import type { SharedSky, SharedSkyPreview, ShareRequest } from './domain/shared-sky';
import type { ConvertSolvedResult, SolveWcsResult } from './domain/solved-import';
import type { DsoOverrideService } from './services/dso-overrides';
import type { GearService } from './services/gear';
import type { HorizonService } from './services/horizon';
import type { ObservatoryService } from './services/observatories';
import type { IdentifyService } from './services/identify';
import type { NovaResumeOptions, NovaSolveService } from './services/nova-solve';
import type { PhotoService } from './services/photos';
import type { PlanService } from './services/plans';
import type { PoiCategoryService } from './services/poi-categories';
import type { SettingsService } from './services/settings';
import type { SharedSkyService } from './services/shared-skies';
import type { SkyRegionService } from './services/sky-regions';
import type { StarSearchService } from './services/star-search';
import type { VersionService } from './services/version';
import type { Photo } from './types';
import type { ClockSample } from './precise-clock';

/** A file chosen by the user, readable on demand. */
export interface FileSource {
  name: string;
  size: number;
  read(): Promise<Uint8Array>;
  /** Bytes `start` to `end` (excluded), without reading the rest: a large backup is read by pieces. */
  readRange?(start: number, end: number): Promise<Uint8Array>;
  /** The platform's own handle on the same file (a browser `File`), when there is one.
   *  A backend that can send it as it is does so, and never calls `read()`. */
  native?: unknown;
}

/** Satisfied by the browser's `AbortSignal`. */
export interface CancelSignal {
  readonly aborted: boolean;
  addEventListener(type: 'abort', listener: () => void): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

/** A file the app wrote for the user. */
export interface SavedFile {
  /** Its name (`sky-export-2026-12-02-21-30-00.zip`). */
  name: string;
  /** Where the user finds it (`Download/…` on the phone, the full path on the desktop app); absent when the platform
   *  does not say (a browser's download). */
  path?: string;
}

export interface TransferOptions {
  /** Called with the fraction sent, from 0 to 1. A backend with nothing to send calls it once with 1. */
  onProgress?: (fraction: number) => void;
  cancel?: CancelSignal;
}

/**
 * Every method rejects with a `DomainError` (`kind`, `code`, `message`); nothing else is part of the
 * contract. The one exception is a cancelled transfer, which rejects with `DOMException('Aborted', 'AbortError')`.
 */
export interface Backend {
  /** What this backend can do; screens test these, never "am I on a phone". */
  capabilities: { localSolvers: boolean };
  /** The address a screen puts in an image's `src` for a stored photo or thumbnail file. */
  files: { url(fileName: string): string };
  catalog: {
    /** The address of the star catalogue file to load. */
    starCatalogUrl(): Promise<string>;
  };
  plans: Pick<
    PlanService,
    | 'list'
    | 'create'
    | 'reorder'
    | 'update'
    | 'remove'
    | 'addEntry'
    | 'reorderEntries'
    | 'removeEntry'
    | 'updateEntry'
    | 'createMosaic'
    | 'updateMosaic'
    | 'updateMosaicWindows'
    | 'removeMosaic'
  >;
  photos: Pick<
    PhotoService,
    | 'listWithSizes'
    | 'remove'
    | 'removeMany'
    | 'removeAll'
    | 'updateMetadata'
    | 'setManualPlacement'
    | 'setPlacement'
    | 'setOnlineSolve'
    | 'setOrder'
    | 'rotateRight'
    | 'getFitsHeaders'
    | 'setFitsHeaders'
    | 'repairSizes'
    | 'makeMissingMediums'
  > & {
    upload(file: FileSource, fields: UploadFields, options?: TransferOptions): Promise<Photo>;
  };
  gear: Pick<
    GearService,
    | 'listCatalog'
    | 'addCustom'
    | 'removeCustom'
    | 'removeAllCustom'
    | 'listSetups'
    | 'createSetup'
    | 'replaceSetup'
    | 'setSetupEnabled'
    | 'removeSetup'
    | 'removeAllSetups'
  >;
  dsoOverrides: Pick<DsoOverrideService, 'getAll' | 'upsert' | 'remove' | 'removeAll'>;
  poiCategories: Pick<PoiCategoryService, 'list' | 'create' | 'update' | 'remove'>;
  skyRegions: Pick<SkyRegionService, 'list' | 'create' | 'update' | 'remove'>;
  observatories: Pick<ObservatoryService, 'list' | 'create' | 'update' | 'remove' | 'removeAll'>;
  settings: Pick<SettingsService, 'readPublic' | 'update' | 'removeApiKey'>;
  stars: Pick<StarSearchService, 'search' | 'nearby' | 'getByHip'>;
  horizon: Pick<HorizonService, 'getProfile' | 'getElevation'>;
  identify: Pick<IdentifyService, 'searchAsteroids' | 'searchTransients' | 'getCometElements'>;
  version: Pick<VersionService, 'getLatest'>;
  novaSolve: Pick<NovaSolveService, 'getJob' | 'listSubmissions'> & {
    submit(file: FileSource, hints?: NovaSolveHints): Promise<string>;
    /** Follows again a submission sent earlier; `size` is the picture's (nothing is sent). See `NovaSolveService.resume`. */
    resume(
      size: { width: number; height: number },
      submissionId: number,
      options?: NovaResumeOptions,
    ): Promise<string>;
    reuse(file: FileSource, jobId: number): Promise<NovaReuseResult>;
  };
  solvedImport: {
    solveWcs(
      file: FileSource,
      target?: { width?: number; height?: number },
    ): Promise<SolveWcsResult>;
    convert(file: FileSource, options?: TransferOptions): Promise<ConvertSolvedResult>;
  };
  backup: {
    /**
     * Builds the backup and hands it to the user: a download on the desktop, a file in the Download folder on the
     * phone. `onProgress` follows the photos written; a cancelled one rejects with an `AbortError` and leaves no file.
     * Answers where the file is, or `null` when the user closed the save dialog without saving.
     */
    exportToUser(request: ExportRequest, options?: TransferOptions): Promise<SavedFile | null>;
    preview(file: FileSource): Promise<ImportPreviewResult>;
    /**
     * Restores what `options` ticks. `onProgress` follows the pictures written; once `cancel` is aborted the restore
     * stops after the step under way, keeps what it wrote and answers with `stopped` (no `AbortError`).
     */
    restore(
      file: FileSource,
      options: ImportOptions,
      transfer?: TransferOptions,
    ): Promise<ImportResult>;
  };
  /** Sharing a sky by file, and the skies of other people kept as visits (never mixed with the user's own photos). */
  sharedSkies: Pick<
    SharedSkyService,
    'senderName' | 'list' | 'listPhotos' | 'remove' | 'makeMissingMediums'
  > & {
    /** Builds the package and hands it to the user: a download on the desktop, the share sheet on the phone. */
    exportToUser(request: ShareRequest): Promise<void>;
    /**
     * Reads what a package holds, writing nothing. The package is held under `ticket` until it is opened or
     * discarded; `onProgress` follows the transfer of the file where there is one.
     */
    inspect(
      file: FileSource,
      options?: TransferOptions,
    ): Promise<{ ticket: string; preview: SharedSkyPreview }>;
    /**
     * Keeps an inspected package as a visit; `onProgress` follows the photos. The ticket is used up, whatever the
     * outcome. Rejects with `notFound` (`SHARED_SKY_TICKET_EXPIRED`) for an unknown ticket; a cancelled one leaves
     * nothing behind.
     */
    open(ticket: string, options?: TransferOptions): Promise<SharedSky>;
    /** Lets go of an inspected package that will not be opened. An unknown ticket is not an error. */
    discard(ticket: string): Promise<void>;
  };
  /** The solvers installed next to the server. Absent on a backend without them. */
  localSolvers?: LocalSolverApi;
  /**
   * The true time from an online time server, as a sample for the precise clock (`precise-clock.ts`), measured
   * against this device's clocks. Absent on a backend that cannot ask one (the phone asks with its own code).
   */
  clock?: { sample(): Promise<ClockSample> };
}
