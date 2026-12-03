import { reportError } from '../platform/error-hook';
/**
 * Backup: the export of the user's data to an archive, the preview of an archive, and its import.
 * The archive itself is a port (`BundleWriter`, `BundleReader`); every write goes through the service
 * that owns the data, one grouped write per kind (all the plans, all the setups, all the photos with their
 * correspondences); when that write fails, the items of that kind are written one by one, so only those that fail
 * are lost and listed.
 * The archive format (entry names, order, manifest) is the one the desktop app has always written.
 */
import {
  buildZipPreviewResponse,
  assignReplaceTargets,
  baseNameOf,
  classifyBundleSetup,
  decodeUtf8,
  extNameOf,
  idsToReplaceByName,
  inspectZipContents,
  isValidZipEntryPath,
  MAX_ARCHIVE_DATA_BYTES,
  MAX_ARCHIVE_ENTRIES,
  MAX_ARCHIVE_IMAGE_BYTES,
  MAX_ARCHIVE_IMAGE_PIXELS,
  parseBundlePlanSetupIds,
  parseBundleSetups,
  parseManifestPhotos,
  planSetupImportActions,
  type ExportRequest,
  type ImportFailure,
  type ImportOptions,
  type ImportPreviewResult,
  type ImportResult,
  type ZipEntry,
} from '../domain/backup';
import { DomainError } from '../domain/errors';
import { customGearName, isCustomGearType, type CustomGearType } from '../domain/gear';
import type { BackupPhoto } from '../domain/photos';
import type { ObservatoryData } from '../domain/observatories';
import { isSafeBlobName, type BlobStore } from '../ports/blob-store';
import type { BundleReader, BundleWriter } from '../ports/bundle';
import type { ImageCodec } from '../ports/image-codec';
import type { Photo } from '../types';
import type { DsoOverrideService } from './dso-overrides';
import type { GearService } from './gear';
import type { PhotoService } from './photos';
import { ALLOWED_PHOTO_EXTENSIONS, hasSafeFileNames, thumbnailNameOf } from './photos';
import type { PlanService } from './plans';
import type { PoiCategoryService } from './poi-categories';
import type { SkyRegionService } from './sky-regions';
import type { ObservatoryService } from './observatories';

export interface BackupServiceDeps {
  photos: PhotoService;
  plans: PlanService;
  gear: GearService;
  dsoOverrides: DsoOverrideService;
  poiCategories: PoiCategoryService;
  skyRegions: SkyRegionService;
  /** Written whenever plans or photo data are, since they point at observatories. */
  observatories: ObservatoryService;
  blobs: BlobStore;
  /** Reads the size of a picture of an archive before it is stored. */
  images: ImageCodec;
  /** A fresh unique id. */
  newId: () => string;
}

/** An uploaded backup file. The caller says how to open it as a ZIP, so nothing is unpacked unless the file is one. */
export interface BackupFile {
  /** The file's name; its extension (`.zip` or `.json`) says what it is. */
  name: string;
  /** The whole file; read only for a `.json` file. */
  read(): Promise<Uint8Array>;
  /** Opens the file as a ZIP archive. Called at most once, and only for a `.zip` file. */
  openZip(): Promise<BundleReader>;
}

/** Follows an export as it is written, and stops it. */
export interface ExportProgress {
  /** The fraction written, from 0 to 1: once per photo, then 1 when every file is written. */
  onProgress?: (fraction: number) => void;
  /** Once `aborted`, the export stops before its next file and rejects with an `AbortError`. */
  cancel?: { readonly aborted: boolean };
}

/**
 * Follows a restore and stops it. `onProgress` gets the fraction done, from 0 to 1: once per picture written, then 1.
 * Once `cancel` is `aborted`, the restore writes nothing more after the step under way (a part, or one picture), saves
 * the photos whose pictures are written, and answers with `stopped`.
 */
export type ImportProgress = ExportProgress;

/** Core has no `DOMException`: this carries the name the callers test, like the backends' own. */
const exportAborted = (): Error => Object.assign(new Error('Aborted'), { name: 'AbortError' });

export interface BackupService {
  /** The photos an export takes: those whose id is in `ids`, or all of them when `ids` is absent or empty. */
  selectPhotos(ids?: readonly string[]): Promise<Photo[]>;
  /**
   * Writes the archive: `manifest.json`, the images (and thumbnails that exist), then, for each ticked
   * option, `dso-overrides.json`, `custom-gear.json`, `gear-setups.json`, `poi-categories.json`,
   * `sky-regions.json`, `plans.json` and `shortcuts.json`, in that order. Images are read and added one by one.
   * `observatories.json` when ticked, and with the plans or the photo data, which point at observatories (when there
   * is one).
   */
  exportTo(writer: BundleWriter, request: ExportRequest, progress?: ExportProgress): Promise<void>;
  /** What an archive holds and which of it already exists here; writes nothing. */
  preview(reader: BundleReader): Promise<ImportPreviewResult>;
  /** The preview of a plain JSON list of photos. Throws `invalid` (`INVALID_MANIFEST_FORMAT`) when it is not a list. */
  // `unknown`: the content of an uploaded file, not an argument a caller builds; it is checked at run time.
  previewPhotoList(photos: unknown): ImportPreviewResult;
  /**
   * Imports what `selection` asks for from an archive. Throws `invalid` for an entry path that could leave its
   * folder or comes twice (`INVALID_ENTRY_PATH`), for too many entries or one too large once unpacked
   * (`BACKUP_TOO_LARGE`, also thrown by `preview`) and for an archive with no recognised file
   * (`NO_RECOGNISED_CONTENT`). An item that cannot be written is listed in `failed` and the others are imported; a
   * picture that is not a readable image is not written.
   */
  importFrom(
    reader: BundleReader,
    selection: ImportOptions,
    progress?: ImportProgress,
  ): Promise<ImportResult>;
  /**
   * The preview of an uploaded file: `preview` for a `.zip`, `previewPhotoList` for a `.json` list. Throws `invalid`
   * (`UNSUPPORTED_BUNDLE_FORMAT`) for any other extension; a `.json` that is not valid JSON throws the parser's error.
   */
  previewFile(file: BackupFile): Promise<ImportPreviewResult>;
  /** The import of an uploaded file: `importFrom` for a `.zip`, `importPhotoList` for a `.json` list. Throws as `previewFile`. */
  importFile(
    file: BackupFile,
    selection: ImportOptions,
    progress?: ImportProgress,
  ): Promise<ImportResult>;
  /** Imports a plain JSON list of photos (metadata only). Throws `invalid` (`INVALID_MANIFEST_FORMAT`) when it is not a list. */
  // `unknown` for the same reason as `previewPhotoList`.
  importPhotoList(photos: unknown, selection: ImportOptions): Promise<ImportResult>;
}

const unsupportedFormat = (): DomainError =>
  new DomainError('invalid', 'Format non supporté (.zip ou .json attendu)', {
    code: 'UNSUPPORTED_BUNDLE_FORMAT',
  });

/** The extension of a file name, lower-cased, with its dot ('' when there is none), as `path.extname` gives it. */
function extensionOf(name: string): string {
  const base = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
  const dot = base.lastIndexOf('.');
  return dot <= 0 ? '' : base.slice(dot).toLowerCase();
}

const invalidManifest = (): DomainError =>
  new DomainError('invalid', 'Format de manifeste invalide', { code: 'INVALID_MANIFEST_FORMAT' });

const encode = (value: unknown): Uint8Array =>
  new TextEncoder().encode(JSON.stringify(value, null, 2));

/** A photo record of a manifest: whatever the file holds. */
type ManifestPhoto = Record<string, any>;

/** A photo already here: its name and its two files (image, thumbnail). */
interface LocalPhoto {
  originalName: string;
  files: string[];
}

const photoThumbOf = (p: { filename: string; thumbFilename?: string | null }): string =>
  p.thumbFilename || thumbnailNameOf(p.filename);

/** The name a manifest photo is matched by. */
const nameOfManifestPhoto = (p: ManifestPhoto): string => p.originalName ?? p.filename ?? p.id;

/** The image and thumbnail names of a manifest photo; none when it names no image. */
const manifestFilesOf = (p: ManifestPhoto): string[] =>
  typeof p.filename === 'string' && p.filename
    ? [p.filename, photoThumbOf({ filename: p.filename, thumbFilename: p.thumbFilename })]
    : [];

/**
 * The records of `list` whose picture or thumbnail is a file of another photo, here or earlier in the list, with
 * letter case ignored (one file on Windows): imported, the record would overwrite that photo's file, and deleting
 * either photo would delete it. A record without a file name uses `<id>.jpg`, as the import stores it.
 */
function recordsSharingFiles(
  list: readonly ManifestPhoto[],
  local: Map<string, LocalPhoto>,
): Set<ManifestPhoto> {
  const owners = new Map<string, unknown>();
  for (const [id, here] of local) here.files.forEach((f) => owners.set(f.toLowerCase(), id));
  const sharing = new Set<ManifestPhoto>();
  for (const p of list) {
    const filename = p.filename ?? `${p.id}.jpg`;
    const files = (
      typeof filename === 'string' ? [filename, photoThumbOf({ ...p, filename })] : []
    ).map((f) => f.toLowerCase());
    if (files.some((f) => owners.has(f) && owners.get(f) !== p.id)) sharing.add(p);
    else files.forEach((f) => owners.set(f, p.id));
  }
  return sharing;
}

/**
 * Whether the files of a manifest photo are refused: a name outside the photo folder, or a file of another photo
 * (`sharing`, from `recordsSharingFiles`).
 */
const isRefused = (p: ManifestPhoto, sharing: Set<ManifestPhoto>): boolean =>
  !hasSafeFileNames(p) || sharing.has(p);

/**
 * Writes `items` with one grouped call. When that call fails nothing of it is kept, so the items are written again one
 * by one and only those that fail are passed to `onFail`. Returns the items that were written.
 */
async function writeGrouped<T>(
  items: readonly T[],
  write: (group: readonly T[]) => Promise<unknown>,
  onFail: (item: T, err: unknown) => void,
): Promise<T[]> {
  if (items.length === 0) return [];
  try {
    await write(items);
    return [...items];
  } catch (err) {
    if (items.length === 1) {
      onFail(items[0], err);
      return [];
    }
  }
  const written: T[] = [];
  for (const item of items) {
    try {
      await write([item]);
      written.push(item);
    } catch (err) {
      onFail(item, err);
    }
  }
  return written;
}

export function createBackupService(deps: BackupServiceDeps): BackupService {
  const {
    photos,
    plans,
    gear,
    dsoOverrides,
    poiCategories,
    skyRegions,
    observatories,
    blobs,
    images,
    newId,
  } = deps;

  async function selectPhotos(ids?: readonly string[]): Promise<Photo[]> {
    const all = await photos.list();
    return Array.isArray(ids) && ids.length > 0 ? all.filter((p) => ids.includes(p.id)) : all;
  }

  /** The text of one JSON file of an archive, parsed; null when the file is missing or is not JSON. */
  async function readJson(reader: BundleReader, names: readonly string[], name: string) {
    if (!names.includes(name)) return null;
    try {
      return JSON.parse(decodeUtf8((await reader.read(name)) ?? new Uint8Array()));
    } catch {
      return null;
    }
  }

  /** The entries of an archive in the shape `inspectZipContents` reads. Only image sizes are looked up. */
  async function entriesOf(reader: BundleReader, names: readonly string[]): Promise<ZipEntry[]> {
    const entries: ZipEntry[] = [];
    for (const name of names) {
      const isDir = name.endsWith('/');
      entries.push({
        path: name,
        type: isDir ? 'Directory' : 'File',
        uncompressedSize:
          !isDir && name.startsWith('images/') ? ((await reader.size(name)) ?? 0) : 0,
        buffer: async () => (await reader.read(name)) ?? new Uint8Array(),
      });
    }
    return entries;
  }

  /**
   * Refuses an archive before anything of it is unpacked: an entry path that could leave its folder or that comes
   * twice (`INVALID_ENTRY_PATH`), too many entries, or an entry larger than any real backup file once unpacked
   * (`BACKUP_TOO_LARGE`): a few megabytes of zeros can unpack to gigabytes.
   */
  async function checkArchive(reader: BundleReader, names: readonly string[]): Promise<void> {
    for (const name of names) {
      if (!isValidZipEntryPath(name)) {
        throw new DomainError('invalid', `Chemin invalide dans le ZIP : ${name}`, {
          code: 'INVALID_ENTRY_PATH',
        });
      }
    }
    if (new Set(names).size !== names.length) {
      throw new DomainError('invalid', 'Fichier en double dans le ZIP', {
        code: 'INVALID_ENTRY_PATH',
      });
    }
    const tooLarge = () =>
      new DomainError('invalid', 'Backup too large', { code: 'BACKUP_TOO_LARGE' });
    if (names.length > MAX_ARCHIVE_ENTRIES) throw tooLarge();
    for (const name of names) {
      if (name.endsWith('/')) continue;
      const max = name.startsWith('images/') ? MAX_ARCHIVE_IMAGE_BYTES : MAX_ARCHIVE_DATA_BYTES;
      if (((await reader.size(name)) ?? 0) > max) throw tooLarge();
    }
  }

  /** Whether the bytes of an archive's picture are a readable picture of a size the apps can decode. */
  async function isStorablePicture(bytes: Uint8Array): Promise<boolean> {
    try {
      const { width, height } = await images.probe(bytes);
      return width > 0 && height > 0 && width * height <= MAX_ARCHIVE_IMAGE_PIXELS;
    } catch {
      return false;
    }
  }

  /** The photos already here, by id, read once before an import writes anything. */
  async function localPhotos(): Promise<Map<string, LocalPhoto>> {
    return new Map(
      (await photos.list()).map((p) => [
        p.id,
        { originalName: p.originalName, files: [p.filename, photoThumbOf(p)] },
      ]),
    );
  }

  /**
   * Whether the record of a manifest photo will be skipped: it has no id, its files are refused (`isRefused`), or a
   * photo here has its id under another name (`importPhoto` with `skip` leaves that one alone).
   */
  function recordIsSkipped(
    p: ManifestPhoto,
    local: Map<string, LocalPhoto>,
    sharing: Set<ManifestPhoto>,
  ): boolean {
    if (!p.id || typeof p.id !== 'string' || isRefused(p, sharing)) return true;
    const here = local.get(p.id);
    return here !== undefined && here.originalName !== nameOfManifestPhoto(p);
  }

  /** Writes the photo records the selection asks for, then the missing thumbnails. */
  async function importPhotoRecords(
    list: ManifestPhoto[],
    importMetadata: boolean,
    writtenFiles: Set<string> | null,
    recordFailure: (kind: ImportFailure['kind'], name: string, err: unknown) => void,
    local: Map<string, LocalPhoto>,
  ): Promise<{ imported: number; skipped: number }> {
    let imported = 0;
    let skipped = 0;
    const sharing = recordsSharingFiles(list, local);

    if (importMetadata && list.length > 0) {
      const allNames = list.map((p) => p.originalName ?? p.filename ?? p.id).filter(Boolean);
      // One snapshot of the photos already here, taken before anything is imported: a photo of the list replaces
      // the local one with its id and name, else the first local one of its name that the list does not carry and
      // no earlier photo of the list replaced, so two photos of the same name never delete each other.
      const localIdsByName = new Map<string, string[]>();
      for (const r of await photos.findByOriginalNames([...new Set(allNames)])) {
        const ids = localIdsByName.get(r.originalName);
        if (ids) ids.push(r.id);
        else localIdsByName.set(r.originalName, [r.id]);
      }
      const listIds = new Set(list.map((p) => p.id));
      // The ids taken as the list is written, to foresee which photos `skip` leaves alone; a skipped photo
      // replaces nothing, so the local photo it would have replaced stays free for a later one.
      const taken = new Set(local.keys());
      const claimed = new Set<string>();
      const items: {
        photo: BackupPhoto;
        strategy: 'replace' | 'skip';
        replaceIds: string[];
        id: string;
        name: string;
      }[] = [];

      for (const p of list) {
        if (!p.id || typeof p.id !== 'string') {
          skipped++;
          continue;
        }
        const origName: string = nameOfManifestPhoto(p);
        if (isRefused(p, sharing)) {
          recordFailure('photo', origName, new Error('Refused file name'));
          continue;
        }

        // Skip photos whose image file was not written (not selected, or write failed)
        if (writtenFiles !== null && !writtenFiles.has(p.filename)) {
          skipped++;
          continue;
        }

        const localIds = localIdsByName.get(origName) ?? [];
        const sameId = localIds.includes(p.id);
        const other = sameId
          ? undefined
          : localIds.find((id) => !listIds.has(id) && !claimed.has(id));
        items.push({
          photo: p as BackupPhoto,
          strategy: sameId ? 'replace' : 'skip',
          replaceIds: other ? [other] : [],
          id: p.id,
          name: origName,
        });
        if (sameId || !taken.has(p.id)) {
          taken.add(p.id);
          claimed.add(other ?? p.id);
        }
      }

      // All the photos in one transaction; when it fails, one by one, so only the photos that fail are lost.
      const outcomes = new Map<(typeof items)[number], 'imported' | 'skipped'>();
      await writeGrouped(
        items,
        async (group) => {
          const results = await photos.importPhotos(group);
          group.forEach((item, i) => outcomes.set(item, results[i]));
        },
        (item, err) => recordFailure('photo', item.name, err),
      );
      const replaced = new Set<string>();
      for (const item of items) {
        const outcome = outcomes.get(item);
        if (outcome === 'imported') {
          imported++;
          replaced.add(item.replaceIds[0] ?? item.id);
        } else if (outcome === 'skipped') skipped++;
      }

      // The files of a replaced photo belong to no photo any more, unless a photo here or of the list names them.
      const inUse = new Set(list.flatMap(manifestFilesOf));
      for (const [id, here] of local) {
        if (!replaced.has(id)) here.files.forEach((f) => inUse.add(f));
      }
      for (const id of replaced) {
        for (const f of local.get(id)?.files ?? []) {
          if (inUse.has(f)) continue;
          await blobs
            .remove(f)
            .catch((err) => reportError('backup_import_remove_replaced_failed', err));
        }
      }
    }

    // Regenerate any missing thumbnails
    const photosToThumb = importMetadata
      ? list.filter((p) => writtenFiles === null || writtenFiles.has(p.filename))
      : [];
    for (const p of photosToThumb) {
      if (!p.id || typeof p.id !== 'string' || isRefused(p, sharing)) continue;
      const filename: string = p.filename ?? `${p.id}.jpg`;
      const thumbFilename: string = p.thumbFilename ?? thumbnailNameOf(filename);
      // The archive's own thumbnail was written with the image; otherwise the image was just written, so any thumbnail
      // already there belongs to the old file and is made again.
      if (writtenFiles?.has(thumbFilename)) continue;
      try {
        await photos.ensureThumbnail(filename, thumbFilename, writtenFiles !== null);
      } catch (thumbErr) {
        reportError('backup_import_thumbnail_failed', thumbErr);
      }
    }
    return { imported, skipped };
  }

  const makeFailureRecorder = (failed: ImportFailure[]) => {
    return (kind: ImportFailure['kind'], name: string, err: unknown): void => {
      failed.push({ kind, name });
      // The name is shown to the user in the import's result, never written to the log.
      reportError('backup_import_item_failed', err, { kind });
    };
  };

  const service: BackupService = {
    selectPhotos,

    async exportTo(writer, request, progress) {
      const options = request.options ?? {};
      const includeImages = options.includeImages !== false;
      const includeMetadata = options.includeMetadata !== false;
      const selected = await selectPhotos(request.ids);

      // Every file goes through here: a stop asked for meanwhile ends the export before the next one.
      const add = async (name: string, data: Uint8Array): Promise<void> => {
        if (progress?.cancel?.aborted) throw exportAborted();
        await writer.add(name, data);
      };
      // The photos weigh almost everything: one step per photo, and one for the files around them.
      const steps = (includeImages ? selected.length : 0) + 1;
      let stepsDone = 0;
      const stepDone = () => {
        stepsDone += 1;
        progress?.onProgress?.(Math.min(stepsDone / steps, 1));
      };

      if (includeMetadata) {
        // The header cards are not in the photo list: read them for the photos that have some.
        const records = [];
        for (const { hasFitsHeaders, ...photo } of selected) {
          records.push(
            hasFitsHeaders
              ? { ...photo, fitsHeaders: await photos.getFitsHeaders(photo.id) }
              : photo,
          );
        }
        await add('manifest.json', encode({ manifestVersion: 1, photos: records }));
      }
      if (includeImages) {
        for (const photo of selected) {
          // A name outside the photo folder (from a backup imported before names were checked) is not read.
          if (isSafeBlobName(photo.filename)) {
            const image = await blobs.get(photo.filename);
            if (image) await add(`images/${photo.filename}`, image);
            if (photo.thumbFilename && isSafeBlobName(photo.thumbFilename)) {
              const thumb = await blobs.get(photo.thumbFilename);
              if (thumb) await add(`images/${photo.thumbFilename}`, thumb);
            }
          }
          stepDone();
        }
      }
      if (options.includeDsoOverrides === true) {
        await add('dso-overrides.json', encode(await dsoOverrides.getAll()));
      }
      if (options.includeCustomGear === true) {
        await add('custom-gear.json', encode(await gear.exportCustom()));
      }
      if (options.includeSetups === true) {
        await add('gear-setups.json', encode(await gear.listSetups()));
      }
      if (options.includePoiCategories === true) {
        await add('poi-categories.json', encode(await poiCategories.list()));
      }
      if (options.includeSkyRegions === true) {
        await add('sky-regions.json', encode(await skyRegions.list()));
      }
      if (
        options.includeObservatories === true ||
        options.includePlans === true ||
        includeMetadata
      ) {
        // Ticked: every observatory. Otherwise only the ones the plans and the photos written here point at, so a
        // few photos given to a friend do not carry every observing site along.
        const used = new Set<string>();
        if (options.includePlans === true) {
          for (const p of await plans.list()) if (p.observatoryId) used.add(p.observatoryId);
        }
        if (includeMetadata) {
          for (const p of selected) if (p.observatoryId) used.add(p.observatoryId);
        }
        const all = await observatories.list();
        const sites =
          options.includeObservatories === true ? all : all.filter((o) => used.has(o.id));
        if (sites.length > 0) await add('observatories.json', encode(sites));
      }
      if (options.includePlans === true) {
        // The plan list carries mosaicId/mosaicWDeg/mosaicHDeg so tiles re-group on import.
        await add('plans.json', encode(await plans.list()));
      }
      if (
        options.includeShortcuts === true &&
        request.shortcuts &&
        typeof request.shortcuts === 'object'
      ) {
        await add('shortcuts.json', encode(request.shortcuts));
      }
      stepDone();
    },

    async preview(reader) {
      const names = await reader.names();
      await checkArchive(reader, names);
      const inspect = await inspectZipContents(await entriesOf(reader, names));

      const filenameToOriginalName = new Map(
        inspect.photos.map((p) => [p.filename, p.originalName]),
      );
      const photoOf = new Map(inspect.photos.map((p) => [p.filename, p]));
      const originalNames = inspect.photos.map((p) => p.originalName).filter(Boolean);
      const existingSet = new Set(
        originalNames.length > 0
          ? (await photos.findByOriginalNames(originalNames)).map((r) => r.originalName)
          : [],
      );

      const images = inspect.imageEntries.map((entry) => ({
        filename: entry.filename,
        originalName: filenameToOriginalName.get(entry.filename) ?? entry.filename,
        size: entry.size,
        exists: existingSet.has(filenameToOriginalName.get(entry.filename) ?? ''),
        dsoIds: photoOf.get(entry.filename)?.dsoIds ?? [],
        observationDate: photoOf.get(entry.filename)?.observationDate ?? null,
      }));

      // Keyboard shortcuts are localStorage-only, so they aren't imported here:
      // the preview returns the parsed bundle and the client applies it to localStorage.
      let hasShortcuts = false;
      let shortcuts: unknown;
      if (names.includes('shortcuts.json')) {
        try {
          const parsed = JSON.parse(
            decodeUtf8((await reader.read('shortcuts.json')) ?? new Uint8Array()),
          );
          if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
            hasShortcuts = true;
            shortcuts = parsed;
          }
        } catch {
          /* ignore invalid shortcuts.json */
        }
      }

      // Resolve name-based conflicts: a plan/setup/gear whose name already exists
      // will be replaced (not duplicated) if the user selects it for import.
      const existingPlanNames = new Set((await plans.listNames()).map((p) => p.name));
      const localSetups = await gear.listSetups();
      const existingSetupNames = new Set(localSetups.map((s) => s.name));
      const existingGearKeys = new Set(
        (await gear.listCustomNames()).map((g) => `${g.type}\u001f${g.name}`),
      );

      // Each setup of the bundle is compared with the local ones (same id, else same name);
      // each plan carries the setup id stored in the bundle.
      const bundleSetups = parseBundleSetups(await readJson(reader, names, 'gear-setups.json'));
      const planSetupIds = new Map(
        parseBundlePlanSetupIds(await readJson(reader, names, 'plans.json')).map((p) => [
          p.id,
          p.setupId,
        ]),
      );

      const planEntries = inspect.planItems.map((p) => ({
        ...p,
        exists: existingPlanNames.has(p.name),
        setupId: planSetupIds.get(p.id) ?? null,
      }));
      const setups = inspect.setupItems.map((s) => {
        const bundleSetup = bundleSetups.find((b) => b.id === s.id);
        const state = bundleSetup
          ? classifyBundleSetup(bundleSetup, localSetups)
          : { conflict: 'none' as const };
        return { ...s, exists: existingSetupNames.has(s.name), ...state };
      });
      const gearEntries = inspect.gearItems.map((g) => ({
        ...g,
        exists: existingGearKeys.has(`${g.type}\u001f${g.name}`),
      }));

      return buildZipPreviewResponse(inspect, {
        hasShortcuts,
        shortcuts,
        images,
        plans: planEntries,
        setups,
        gear: gearEntries,
      });
    },

    previewPhotoList(list) {
      if (!Array.isArray(list)) throw invalidManifest();
      return {
        hasMetadata: list.length > 0,
        photos: list.length,
        hasDsoOverrides: false,
        hasCustomGear: false,
        hasSetups: false,
        hasPoiCategories: false,
        hasSkyRegions: false,
        hasObservatories: false,
        hasPlans: false,
        hasShortcuts: false,
        images: [],
        plans: [],
        setups: [],
        gear: [],
      };
    },

    async importFrom(reader, selection, progress) {
      const importMetadata = selection.importMetadata === true;
      const importDsoOverrides = selection.importDsoOverrides === true;
      const importPoiCategories = selection.importPoiCategories === true;
      const importSkyRegions = selection.importSkyRegions === true;
      const importObservatories = selection.importObservatories === true;
      // null means "no image filter" (metadata-only import); a Set means "import only these filenames"
      const selectedImages: Set<string> | null = selection.selectedImages
        ? new Set(selection.selectedImages)
        : null;
      const selectedPlans = new Set(selection.selectedPlans ?? []);
      const selectedSetups = new Set(selection.selectedSetups ?? []);
      const selectedGear = new Set(selection.selectedGear ?? []);
      const setupChoices: Record<string, string> = selection.setupConflicts ?? {};
      const setupNames: Record<string, string> = selection.setupNames ?? {};

      let dsoOverridesImported = 0;
      // Items that could not be restored; the others are still imported.
      const failed: ImportFailure[] = [];
      const recordFailure = makeFailureRecorder(failed);
      // A stop is looked at before each part and each picture: what is written stays, the rest is not started.
      let stopped = false;
      const halt = (): boolean => (stopped ||= progress?.cancel?.aborted === true);

      const names = await reader.names();
      await checkArchive(reader, names);

      const has = (name: string): boolean => names.includes(name);
      if (
        !has('manifest.json') &&
        !has('dso-overrides.json') &&
        !has('custom-gear.json') &&
        !has('gear-setups.json') &&
        !has('poi-categories.json') &&
        !has('sky-regions.json') &&
        !has('observatories.json') &&
        !has('plans.json')
      ) {
        throw new DomainError('invalid', 'Aucun contenu reconnu dans le ZIP', {
          code: 'NO_RECOGNISED_CONTENT',
        });
      }

      let list: ManifestPhoto[] = [];
      if (has('manifest.json')) {
        const content = (await reader.read('manifest.json')) ?? new Uint8Array();
        list = parseManifestPhotos(JSON.parse(decodeUtf8(content))) as ManifestPhoto[];
      }

      // Import DSO overrides
      if (has('dso-overrides.json') && importDsoOverrides && !halt()) {
        try {
          const overrides = JSON.parse(
            decodeUtf8((await reader.read('dso-overrides.json')) ?? new Uint8Array()),
          );
          if (typeof overrides === 'object' && !Array.isArray(overrides)) {
            const entries = Object.entries(overrides).filter(
              (entry): entry is [string, object] =>
                typeof entry[0] === 'string' &&
                entry[0].length <= 100 &&
                typeof entry[1] === 'object' &&
                entry[1] !== null &&
                !Array.isArray(entry[1]),
            );
            dsoOverridesImported = (
              await writeGrouped(
                entries,
                (group) => dsoOverrides.importMany(group),
                ([id], overrideErr) => recordFailure('dsoOverride', id, overrideErr),
              )
            ).length;
          }
        } catch {
          /* ignore invalid dso-overrides.json */
        }
      }

      // Decide what happens to the setups first: a ticked plan brings its setup, and the custom
      // gear that setup uses, when the bundle has them and this machine does not.
      const rawGearList = await readJson(reader, names, 'custom-gear.json');
      const rawSetupList = await readJson(reader, names, 'gear-setups.json');
      const rawPlanList = await readJson(reader, names, 'plans.json');
      const localSetups = await gear.listSetups();
      // One snapshot of the existing gear, taken before anything is imported: it gives the ids this
      // machine has, and name-based replacement targets only pre-import rows, so two same-type+name
      // items within this bundle must not delete each other.
      const existingGear = await gear.listCustomNames();
      const setupPlan = planSetupImportActions({
        bundleSetups: parseBundleSetups(rawSetupList),
        bundlePlans: parseBundlePlanSetupIds(rawPlanList),
        bundleGearIds: Array.isArray(rawGearList)
          ? rawGearList.filter((g) => typeof g?.id === 'string').map((g) => g.id as string)
          : [],
        selectedPlans,
        selectedSetups,
        selectedGear,
        choices: setupChoices,
        names: setupNames,
        localSetups,
        localGearIds: new Set(existingGear.map((g) => g.id)),
        newId,
      });
      const gearToImport = new Set([...selectedGear, ...setupPlan.extraGearIds]);

      // Import custom gear (only the ids the user selected, plus the gear a written setup
      // needs). Name-based override: existing gear of the same type + name is deleted
      // before the imported one is written, so a re-imported item replaces rather than
      // duplicates.
      if (has('custom-gear.json') && gearToImport.size > 0 && !halt()) {
        try {
          if (Array.isArray(rawGearList)) {
            const items = rawGearList
              .filter(
                (g) =>
                  typeof g.id === 'string' && gearToImport.has(g.id) && isCustomGearType(g.type),
              )
              .map((g) => {
                const { id, type, ...data } = g;
                const name = customGearName(type, data, id);
                const sameType = existingGear.filter((r) => r.type === type);
                return {
                  item: { id, type: type as CustomGearType, data },
                  replaceIds: idsToReplaceByName(sameType, name),
                  name,
                };
              });
            assignReplaceTargets(
              items.map((it) => ({ id: it.item.id, candidates: it.replaceIds })),
            ).forEach((ids, i) => (items[i].replaceIds = ids));
            await writeGrouped(
              items,
              (group) => gear.importCustomItems(group),
              (it, itemErr) => recordFailure('gear', it.name, itemErr),
            );
          }
        } catch {
          /* ignore invalid custom-gear.json */
        }
      }

      // Import gear setups: the ticked ones and the setups of ticked plans, as decided by
      // planSetupImportActions (replace by name only when the name is non-empty — an empty
      // name must not match, and delete, every existing unnamed setup).
      if (!halt()) {
        await writeGrouped(
          setupPlan.actions.flatMap((a) =>
            a.setup ? [{ setup: a.setup, replaceIds: a.replaceIds }] : [],
          ),
          (group) => gear.importSetups(group),
          ({ setup }, setupErr) => recordFailure('setup', setup.name || setup.id, setupErr),
        );
      }

      // Import POI categories (id-based upsert: a re-imported category with the same
      // id replaces the existing one, keeping any photos' POI references valid).
      if (has('poi-categories.json') && importPoiCategories && !halt()) {
        try {
          const rawCats = JSON.parse(
            decodeUtf8((await reader.read('poi-categories.json')) ?? new Uint8Array()),
          );
          if (Array.isArray(rawCats)) {
            const categories = rawCats.flatMap((c, ci) =>
              typeof c?.id !== 'string' || typeof c?.name !== 'string'
                ? []
                : [
                    {
                      id: c.id as string,
                      name: c.name as string,
                      color: typeof c.color === 'string' && c.color.trim() ? c.color : '#888888',
                      position: Number.isFinite(c.position) ? Number(c.position) : ci,
                    },
                  ],
            );
            await writeGrouped(
              categories,
              (group) => poiCategories.importMany(group),
              (c, catErr) => recordFailure('poiCategory', c.name, catErr),
            );
          }
        } catch {
          /* ignore invalid poi-categories.json */
        }
      }

      // Import sky regions (id-based upsert: a re-imported region with the same id
      // replaces the existing one).
      if (has('sky-regions.json') && importSkyRegions && !halt()) {
        try {
          const rawRegions = JSON.parse(
            decodeUtf8((await reader.read('sky-regions.json')) ?? new Uint8Array()),
          );
          if (Array.isArray(rawRegions)) {
            const regions = rawRegions.flatMap((r, ri) =>
              typeof r?.id !== 'string' || typeof r?.name !== 'string' || !Array.isArray(r.points)
                ? []
                : [
                    {
                      id: r.id as string,
                      name: r.name as string,
                      color: typeof r.color === 'string' && r.color.trim() ? r.color : '#4ea1ff',
                      points: r.points as unknown[],
                      position: Number.isFinite(r.position) ? Number(r.position) : ri,
                    },
                  ],
            );
            await writeGrouped(
              regions,
              (group) => skyRegions.importMany(group),
              (r, regionErr) => recordFailure('skyRegion', r.name, regionErr),
            );
          }
        } catch {
          /* ignore invalid sky-regions.json */
        }
      }

      // Observatories come back when ticked, and with the plans or the photo data that point at them, under their own ids,
      // so those links still resolve. Ticked, a re-imported observatory replaces the one with the same id; otherwise
      // only the missing ones are added, and the local ones are kept as they are.
      if (
        has('observatories.json') &&
        (importObservatories || selectedPlans.size > 0 || importMetadata) &&
        !halt()
      ) {
        try {
          const raw = JSON.parse(
            decodeUtf8((await reader.read('observatories.json')) ?? new Uint8Array()),
          );
          if (Array.isArray(raw)) {
            const local = importObservatories
              ? new Set<string>()
              : new Set((await observatories.list()).map((o) => o.id));
            const valid = raw.flatMap((o, oi) =>
              typeof o?.id !== 'string' ||
              typeof o?.name !== 'string' ||
              !Number.isFinite(o.lat) ||
              !Number.isFinite(o.lon) ||
              local.has(o.id)
                ? []
                : [
                    {
                      id: o.id as string,
                      name: o.name as string,
                      lat: Number(o.lat),
                      lon: Number(o.lon),
                      elevationM: Number.isFinite(o.elevationM) ? Number(o.elevationM) : null,
                      elevationManual: o.elevationManual === true,
                      eyeHeightM: Number.isFinite(o.eyeHeightM) ? Number(o.eyeHeightM) : 1.7,
                      skyRegionId: typeof o.skyRegionId === 'string' ? o.skyRegionId : null,
                      timeZone: typeof o.timeZone === 'string' ? o.timeZone : null,
                      horizon:
                        o.horizon && typeof o.horizon === 'object' && Array.isArray(o.horizon.alts)
                          ? (o.horizon as ObservatoryData['horizon'])
                          : null,
                      position: Number.isFinite(o.position) ? Number(o.position) : oi,
                    },
                  ],
            );
            await writeGrouped(
              valid,
              (group) => observatories.importMany(group),
              (o, obsErr) => recordFailure('observatory', o.name, obsErr),
            );
          }
        } catch {
          /* ignore invalid observatories.json */
        }
      }

      // Import night plans (only the ids the user selected). Name-based override:
      // an existing plan with the same name is deleted (with its entries) before the
      // imported one is recreated, so a re-imported plan replaces rather than
      // duplicates. The bundle's id is kept so its entry/mosaic/setup refs resolve;
      // same-id collisions are handled by importPlan, which also deletes any plan with the same id.
      if (has('plans.json') && selectedPlans.size > 0 && !halt()) {
        try {
          if (Array.isArray(rawPlanList)) {
            // The local plans a plan replaces come from one snapshot taken before any is
            // written (by name, only when the name is non-empty); assignReplaceTargets then
            // keeps two same-name plans of this bundle from deleting each other.
            const existingPlans = await plans.listNames();
            const items = rawPlanList.flatMap((p, pi) =>
              typeof p.id !== 'string' || typeof p.name !== 'string' || !selectedPlans.has(p.id)
                ? []
                : [
                    {
                      plan: p,
                      options: {
                        replaceIds: p.name ? idsToReplaceByName(existingPlans, p.name) : [],
                        // A setup this import skipped or kept under another id is pointed at its local twin.
                        setupId:
                          typeof p.setupId === 'string'
                            ? (setupPlan.setupIdRemap[p.setupId] ?? p.setupId)
                            : null,
                        index: pi,
                      },
                      name: (p.name || p.id) as string,
                    },
                  ],
            );
            assignReplaceTargets(
              items.map((it) => ({ id: it.plan.id as string, candidates: it.options.replaceIds })),
            ).forEach((ids, i) => (items[i].options.replaceIds = ids));
            await writeGrouped(
              items,
              (group) => plans.importPlans(group),
              (it, planErr) => recordFailure('plan', it.name, planErr),
            );
          }
        } catch {
          /* ignore invalid plans.json */
        }
      }

      // Copy the selected image files into the blob store; a file replaces the one of its name only once fully written.
      const imageNames = names.filter((n) => n.startsWith('images/') && !n.endsWith('/'));
      const writtenFiles = new Set<string>();
      // The picture list of the preview has no thumbnails: the thumbnail of a selected image comes with it.
      const selectedThumbs = new Set<string>();
      for (const p of list) {
        if (typeof p.filename !== 'string' || !selectedImages?.has(p.filename)) continue;
        selectedThumbs.add(manifestFilesOf(p)[1]);
      }
      // Without a selection, files are written only for the photo records this same
      // request imports (all photos of the manifest); otherwise they would belong to no photo.
      const importsPhotoRecords = importMetadata && list.length > 0;
      // The photos here, whose files a picture of the archive must not take; not read when nothing is written.
      const writesFiles =
        importsPhotoRecords || (selectedImages !== null && selectedImages.size > 0);
      const local = writesFiles ? await localPhotos() : new Map<string, LocalPhoto>();
      const sharing = recordsSharingFiles(list, local);
      // The files of a record that will be skipped are not written: they would overwrite those of the photo here.
      const skippedFiles = new Set<string>();
      if (importsPhotoRecords) {
        const keptFiles = new Set<string>();
        for (const p of list) {
          const files = recordIsSkipped(p, local, sharing) ? skippedFiles : keptFiles;
          manifestFilesOf(p).forEach((f) => files.add(f));
        }
        keptFiles.forEach((f) => skippedFiles.delete(f));
      }
      // A file of a photo here is written over only for a record of that same photo (letter case ignored, as on
      // Windows); a picture with no record, or the record of another photo, would take that photo's file.
      const ownerHere = new Map<string, string>();
      for (const [id, here] of local) here.files.forEach((f) => ownerHere.set(f.toLowerCase(), id));
      const ownerInList = new Map<string, unknown>();
      for (const p of list) {
        if (isRefused(p, sharing)) continue;
        for (const f of manifestFilesOf(p)) {
          if (!ownerInList.has(f.toLowerCase())) ownerInList.set(f.toLowerCase(), p.id);
        }
      }
      const takenNames = new Set<string>();
      const toWrite: { entryName: string; baseName: string }[] = [];
      for (const entryName of imageNames) {
        if (selectedImages === null && !importsPhotoRecords) continue;
        const baseName = baseNameOf(entryName);
        const key = baseName.toLowerCase();
        if (!ALLOWED_PHOTO_EXTENSIONS.has(extNameOf(baseName).toLowerCase())) continue;
        if (!isSafeBlobName(baseName) || skippedFiles.has(baseName)) continue;
        if (ownerHere.has(key) && ownerInList.get(key) !== ownerHere.get(key)) continue;
        // Two entries of one name in different folders of the archive: the first is kept.
        if (takenNames.has(key)) continue;
        if (
          selectedImages !== null &&
          !selectedImages.has(baseName) &&
          !selectedThumbs.has(baseName)
        )
          continue;
        takenNames.add(key);
        toWrite.push({ entryName, baseName });
      }
      // The pictures weigh almost everything: one step each, and one for the photo records after them.
      const steps = toWrite.length + 1;
      for (const [i, { entryName, baseName }] of toWrite.entries()) {
        if (halt()) break;
        try {
          const bytes = await reader.read(entryName);
          if (!bytes) continue;
          if (!(await isStorablePicture(bytes))) {
            reportError(
              'backup_import_not_a_picture',
              new Error('Not a picture the apps can open: not written'),
            );
            continue;
          }
          await blobs.put(baseName, bytes);
          writtenFiles.add(baseName);
        } catch (writeErr) {
          reportError('backup_import_write_failed', writeErr);
        } finally {
          progress?.onProgress?.((i + 1) / steps);
        }
      }

      const { imported, skipped } = await importPhotoRecords(
        list,
        importMetadata,
        writtenFiles,
        recordFailure,
        local,
      );
      progress?.onProgress?.(1);
      return { imported, skipped, dsoOverridesImported, failed, ...(stopped ? { stopped } : {}) };
    },

    async previewFile(file) {
      const extension = extensionOf(file.name);
      if (extension === '.zip') return service.preview(await file.openZip());
      if (extension === '.json')
        return service.previewPhotoList(JSON.parse(decodeUtf8(await file.read())));
      throw unsupportedFormat();
    },

    async importFile(file, selection, progress) {
      const extension = extensionOf(file.name);
      if (extension === '.zip') {
        return service.importFrom(await file.openZip(), selection, progress);
      }
      if (extension === '.json') {
        const result = await service.importPhotoList(
          JSON.parse(decodeUtf8(await file.read())),
          selection,
        );
        progress?.onProgress?.(1);
        return result;
      }
      throw unsupportedFormat();
    },

    async importPhotoList(list, selection) {
      if (!Array.isArray(list)) throw invalidManifest();
      const failed: ImportFailure[] = [];
      const importMetadata = selection.importMetadata === true;
      const { imported, skipped } = await importPhotoRecords(
        list as ManifestPhoto[],
        importMetadata,
        null,
        makeFailureRecorder(failed),
        importMetadata && list.length > 0 ? await localPhotos() : new Map(),
      );
      return { imported, skipped, dsoOverridesImported: 0, failed };
    },
  };
  return service;
}
