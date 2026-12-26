/**
 * The photos being worked on before they are saved: those of "Importer des photos" (`inImport`), and a photo of the
 * gallery stored without a placement ("À résoudre") while its page "Photo à ajouter" and its placement methods are open
 * (`storedId`, its record has the stored photo's id). Each keeps its picture, the metadata typed for it (`draft`) and
 * the placement found for it (`placement`). The photos of the import are also kept on the phone (`PendingStore`, the
 * WebView's IndexedDB, in the app's private data) until they are saved, so that closing the app loses neither them nor
 * the astrometry.net solve going on for them: `restorePendingPhotos` reads them back at start-up. Saving stores a photo
 * in the photo store, placed or not: a photo not placed waits "À résoudre" in the gallery, with its astrometry.net solve
 * when one runs or waits (`Photo.onlineSolve`), followed again later by `@myastrosky/app-state/stored-solve`.
 */
import { shallowRef, toRaw } from 'vue';
import { reportError } from '@myastrosky/core/platform/error-hook';
import type {
  CaptureDetails,
  ManualPlacement,
  OnlineSolve,
  Photo,
  PhotoCorrespondence,
  PhotoIntegration,
} from '@myastrosky/core/types';
import type { FitsCard } from '@myastrosky/core/fits-header';
import {
  draftFromPhoto,
  draftToMetadata,
  type PhotoMetadataDraft,
} from '@myastrosky/core/photo-metadata-draft';
import {
  getPhotoFitsHeaders,
  setPhotoFitsHeaders,
  setPhotoOnlineSolve,
  setPhotoPlacement,
  storedPhotoFile,
  updatePhotoMetadata,
  uploadPhoto,
} from '@myastrosky/app-state/api';

/**
 * `toPlace`: needs a placement method. `solving`: sent to the online solver. `offline`: sent, but its following stopped
 * for want of the network (astrometry.net goes on). `failed`: the solve did not succeed. `unfinished`: astrometry.net
 * had not finished when the app stopped following it ("En cours"); its result is fetched later. `placed`: a placement is
 * held (`placedBy`); Importer or Enregistrer stores it.
 */
export type PendingState = 'toPlace' | 'solving' | 'offline' | 'failed' | 'unfinished' | 'placed';

/** How a held placement was found: the file's own WCS, by hand on the map, by naming stars, or by astrometry.net. */
export type PlacedBy = 'file' | 'hand' | 'stars' | 'solved';

/** A placement found for a photo, kept until it is saved. */
export interface HeldPlacement {
  correspondences: PhotoCorrespondence[];
  manualPlacement?: ManualPlacement;
  /** The objects that fall in the photo, added to the typed ones when it is saved. */
  dsoIds: string[];
  by: PlacedBy;
}

export interface PendingPhoto {
  id: string;
  /** The file's name as it was picked (a stored photo: its name). */
  name: string;
  state: PendingState;
  /** When it was imported (milliseconds); the list is in this order. */
  addedAt: number;
  /** The online solver's job, while the photo is being solved. */
  jobId?: string;
  /** The astrometry.net submission of that job: it is followed again under a new job. */
  submissionId?: number;
  /** When the picture was sent to astrometry.net (ISO date). */
  sentAt?: string;
  /** The picture sent was a FITS file (its rows count from the bottom). */
  fits?: boolean;
  /** Why the solve did not succeed. */
  error?: string;
  /** The solve that did not succeed ran on the phone: its target object, focal length and pixel size are to check. */
  onPhone?: boolean;
  /** In the list of "Importer des photos": stored with the others by Importer. */
  inImport?: boolean;
  /** The stored photo this record stands for (a gallery photo "À résoudre"); Enregistrer saves it again. */
  storedId?: string;
  /** A raw file read without a plate solution, not placed since: only its capture data was taken. */
  noSolution?: boolean;
  /** How the held placement was found (state `placed`). */
  placedBy?: PlacedBy;
  /** The number of named stars of a placement `stars`. */
  starCount?: number;
}

/**
 * What the file of a photo said besides its picture (a TIFF/FITS/XISF without a plate solution): its capture data, the
 * saved setup its header points to, and its header cards. Given to the photo when it is saved.
 */
export interface PendingCapture {
  integrations?: PhotoIntegration[];
  observationDate?: string;
  captureDetails?: CaptureDetails;
  gearSetupId?: string | null;
  fitsHeaders?: FitsCard[];
}

interface PendingRecord extends PendingPhoto {
  picture: Blob;
  solvePicture?: File;
  capture?: PendingCapture;
  draft?: PhotoMetadataDraft;
  placement?: HeldPlacement;
  /** The stored photo, for a record that stands for one. */
  stored?: Photo;
}

const records = new Map<string, PendingRecord>();

/** A record as the phone keeps it: the solve file as its bytes, name and type (a `File` may not survive the store). */
export interface SavedPending extends Omit<PendingRecord, 'solvePicture' | 'stored'> {
  solvePicture?: Blob;
  solveName?: string;
  solveType?: string;
}

/** Where the photos of the import are kept on the phone until they are saved. */
export interface PendingStore {
  all(): Promise<SavedPending[]>;
  put(record: SavedPending): Promise<void>;
  delete(id: string): Promise<void>;
}

const DB_NAME = 'myastrosky-pending-photos';
const OBJECT_STORE = 'photos';

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

/** The store in the WebView's database. */
export function createIndexedDbPendingStore(factory: IDBFactory): PendingStore {
  let opened: Promise<IDBDatabase> | null = null;
  const db = () => {
    opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const open = factory.open(DB_NAME, 1);
      open.onupgradeneeded = () => open.result.createObjectStore(OBJECT_STORE, { keyPath: 'id' });
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error ?? new Error('IndexedDB could not be opened'));
    });
    return opened;
  };
  const objects = async (mode: IDBTransactionMode) =>
    (await db()).transaction(OBJECT_STORE, mode).objectStore(OBJECT_STORE);
  return {
    all: async () => request<SavedPending[]>((await objects('readonly')).getAll()),
    put: async (record) => void (await request((await objects('readwrite')).put(record))),
    delete: async (id) => void (await request((await objects('readwrite')).delete(id))),
  };
}

/** Where the photos of the import are kept; none until start-up sets one (and in tests that do not). */
let store: PendingStore | null = null;

/** Sets where the photos of the import are kept (start-up, tests). */
export function configurePendingStore(next: PendingStore | null): void {
  store = next;
}

/**
 * Keeps a photo of the import on the phone as it is now. A gallery photo is not kept here: the photo store has it. A
 * failure is reported, and the photo stays in the list while the app runs.
 */
async function keep(found: PendingRecord): Promise<void> {
  if (!store || found.storedId) return;
  const { solvePicture, stored: _stored, ...rest } = found;
  const saved: SavedPending = {
    ...rest,
    ...(rest.capture ? { capture: plain(rest.capture) } : {}),
    ...(solvePicture
      ? { solvePicture, solveName: solvePicture.name, solveType: solvePicture.type }
      : {}),
  };
  try {
    await store.put(saved);
  } catch (error) {
    reportError('pending-photos.keep', error);
  }
}

/** Forgets a photo kept on the phone. */
async function forget(id: string): Promise<void> {
  if (!store) return;
  try {
    await store.delete(id);
  } catch (error) {
    reportError('pending-photos.forget', error);
  }
}

/**
 * Reads back the photos of the import kept on the phone (start-up): the import list is as it was when the app was
 * left, and a solve that was going on is followed again (`resumePendingSolves`).
 */
export async function restorePendingPhotos(): Promise<void> {
  if (!store) return;
  for (const saved of await store.all()) {
    if (records.has(saved.id) || saved.storedId) continue;
    const { solvePicture, solveName, solveType, ...rest } = saved;
    records.set(saved.id, {
      ...rest,
      ...(solvePicture
        ? {
            solvePicture: new File([solvePicture], solveName ?? rest.name, {
              type: solveType ?? '',
            }),
          }
        : {}),
    });
  }
  publish();
}

/** The photos being worked on, oldest first. */
export const pendingPhotos = shallowRef<PendingPhoto[]>([]);

const recordOf = ({
  picture: _picture,
  solvePicture: _solvePicture,
  capture: _capture,
  draft: _draft,
  placement,
  stored: _stored,
  ...record
}: PendingRecord): PendingPhoto => {
  const { placedBy: _placedBy, starCount: _starCount, ...rest } = record;
  if (!placement) return rest;
  // Placed since: its file without a solution is not worth saying any more. Kept in the record, for Annuler.
  const { noSolution: _noSolution, ...placed } = rest;
  return {
    ...placed,
    placedBy: placement.by,
    ...(placement.by === 'stars' ? { starCount: placement.correspondences.length } : {}),
  };
};

function publish() {
  pendingPhotos.value = [...records.values()].sort((a, b) => a.addedAt - b.addedAt).map(recordOf);
}

/** Forgets every record (tests). */
export function resetPendingPhotos(): void {
  records.clear();
  openedAs.clear();
  pendingPhotos.value = [];
}

/** The phone's database stores no Vue proxy: what a form or a list holds is copied as plain data. */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(toRaw(value))) as T;

/** What a new photo is kept with besides its picture. */
export interface PendingOptions {
  inImport?: boolean;
  /** The placement its file gives (a solved TIFF/FITS/XISF): the photo is `placed` at once. */
  placement?: HeldPlacement;
  noSolution?: boolean;
  /** Its place in the lists (the moment it was picked); now by default. */
  addedAt?: number;
  /** The objects its file names, put in its metadata. */
  dsoIds?: string[];
}

/** Keeps a picture that is not stored yet, with what its file said (`capture`), if anything. */
export async function addPendingPhoto(
  picture: Blob,
  name: string,
  capture?: PendingCapture,
  solveFile?: File,
  options: PendingOptions = {},
): Promise<PendingPhoto> {
  const record: PendingRecord = {
    id: crypto.randomUUID(),
    name,
    state: options.placement ? 'placed' : 'toPlace',
    addedAt: options.addedAt ?? Date.now(),
    ...(options.inImport ? { inImport: true } : {}),
    ...(options.noSolution ? { noSolution: true } : {}),
    ...(options.placement ? { placement: plain(options.placement) } : {}),
    draft: draftOf(name, capture, options.dsoIds),
    picture,
    ...(solveFile ? { solvePicture: solveFile } : {}),
    ...(capture ? { capture } : {}),
  };
  records.set(record.id, record);
  publish();
  await keep(record);
  return recordOf(record);
}

/** The state a stored photo's online solve gives its record. */
function stateOfSolve(solve: OnlineSolve | undefined): PendingState {
  if (!solve) return 'toPlace';
  return solve.state;
}

/**
 * Opens a stored photo "À résoudre" for its page: its record has the photo's id, its picture is read from the store, and
 * its astrometry.net solve (if any) comes with it. A record already open is kept as it is.
 */
export async function openStoredPhoto(photo: Photo): Promise<PendingPhoto> {
  const open = records.get(photo.id);
  if (open) return recordOf(open);
  const picture = await storedPhotoFile(photo);
  const solve = photo.onlineSolve;
  const record: PendingRecord = {
    id: photo.id,
    name: photo.originalName,
    state: stateOfSolve(solve),
    addedAt: Date.parse(photo.createdAt) || Date.now(),
    storedId: photo.id,
    stored: photo,
    picture,
    draft: draftFromPhoto(photo),
    ...(solve?.submissionId ? { submissionId: solve.submissionId } : {}),
    ...(solve?.jobId ? { jobId: solve.jobId } : {}),
    ...(solve?.sentAt ? { sentAt: solve.sentAt } : {}),
    ...(solve?.fits ? { fits: true } : {}),
    ...(solve?.error ? { error: solve.error } : {}),
  };
  records.set(record.id, record);
  publish();
  return recordOf(record);
}

/** The metadata a new photo starts with: its name, and what its file said. */
function draftOf(
  name: string,
  capture?: PendingCapture,
  dsoIds: string[] = [],
): PhotoMetadataDraft {
  return {
    displayName: stripExtension(name),
    dsoIds: [...dsoIds],
    labels: [],
    pointsOfInterest: [],
    integrations: capture?.integrations ? capture.integrations.map((row) => ({ ...row })) : [],
    observationDate: capture?.observationDate ?? '',
    captureDetails: capture?.captureDetails ? { ...capture.captureDetails } : {},
    gearSetupId: capture?.gearSetupId ?? null,
    observatoryId: null,
    notes: '',
  };
}

/** The metadata typed for a photo; null when it is not kept. */
export async function pendingDraft(id: string): Promise<PhotoMetadataDraft | null> {
  const found = records.get(id);
  if (!found) return null;
  return found.draft ?? draftOf(found.name, found.capture);
}

/** Keeps the metadata typed for a photo. */
export async function setPendingDraft(id: string, draft: PhotoMetadataDraft): Promise<void> {
  const found = records.get(id);
  if (!found) return;
  found.draft = plain(draft);
  await keep(found);
}

/** Keeps the header cards of a file read for a photo ("Charger un fichier WCS"), saved with it. */
export async function setPendingFitsHeaders(id: string, cards: FitsCard[]): Promise<void> {
  const found = records.get(id);
  if (!found) return;
  found.capture = { ...found.capture, fitsHeaders: plain(cards) };
  await keep(found);
}

/** The header cards of the photo's file, when it was one with a header (a FITS, TIFF or XISF). */
export async function pendingCards(id: string): Promise<FitsCard[]> {
  const found = records.get(id);
  if (found?.capture?.fitsHeaders) return found.capture.fitsHeaders;
  return found?.stored?.hasFitsHeaders ? getPhotoFitsHeaders(found.stored.id) : [];
}

/** The placement held for a photo; null when it has none. */
export async function pendingPlacement(id: string): Promise<HeldPlacement | null> {
  return records.get(id)?.placement ?? null;
}

/** Holds the placement found for a photo: it is `placed`, not stored yet. */
export async function holdPendingPlacement(id: string, placement: HeldPlacement): Promise<void> {
  const found = records.get(id);
  if (!found) return;
  delete found.jobId;
  delete found.submissionId;
  delete found.error;
  delete found.onPhone;
  delete found.sentAt;
  found.state = 'placed';
  found.placement = plain(placement);
  publish();
  await keep(found);
}

const PICTURE_EXTENSIONS: Record<string, string[]> = {
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
};

/**
 * The name of a kept picture: the file's name, with the extension of what is kept. A TIFF/FITS/XISF is kept as the
 * PNG made from it, and the photo store and the solvers read a file by its extension.
 */
export function pictureName(name: string, type: string): string {
  const extensions = PICTURE_EXTENSIONS[type];
  if (!extensions) return name;
  const lower = name.toLowerCase();
  if (extensions.some((ext) => lower.endsWith(ext))) return name;
  return `${stripExtension(name)}${extensions[0]}`;
}

const pictureOf = (found: PendingRecord) =>
  new File([found.picture], pictureName(found.name, found.picture.type), {
    type: found.picture.type,
  });

/** The picture of a photo as a file to place or solve; null when it is not kept. */
export async function pendingPhotoFile(id: string): Promise<File | null> {
  const found = records.get(id);
  return found ? pictureOf(found) : null;
}

/** The original raw file for astrometry.net, or the kept picture when there is no separate solve file. */
export async function pendingPhotoSolveFile(id: string): Promise<File | null> {
  const found = records.get(id);
  if (!found) return null;
  return found.solvePicture ?? pictureOf(found);
}

/** The online solve a photo not placed is stored with, or null (none, or nothing astrometry.net still has). */
export function onlineSolveOf(p: PendingPhoto): OnlineSolve | null {
  if (p.state === 'toPlace' || p.state === 'placed') return null;
  if (p.state !== 'failed' && !p.submissionId) return null;
  return {
    state: p.state,
    sentAt: p.sentAt ?? new Date().toISOString(),
    ...(p.submissionId ? { submissionId: p.submissionId } : {}),
    ...(p.jobId ? { jobId: p.jobId } : {}),
    ...(p.fits ? { fits: true } : {}),
    ...(p.error ? { error: p.error } : {}),
  };
}

/**
 * Changes where a photo stands; the solver's job, its submission and the failure reason are those given, or none. A
 * stored photo keeps its solve with it, so that it is followed again if the app stops.
 */
export async function setPendingState(
  id: string,
  state: PendingState,
  details: {
    jobId?: string;
    submissionId?: number;
    error?: string;
    sentAt?: string;
    fits?: boolean;
    onPhone?: boolean;
  } = {},
): Promise<void> {
  const found = records.get(id);
  if (!found) return;
  delete found.jobId;
  delete found.submissionId;
  delete found.error;
  delete found.onPhone;
  // A placement is held only while the photo is `placed`.
  if (state !== 'placed') delete found.placement;
  Object.assign(found, { state }, details);
  publish();
  await keep(found);
  if (found.storedId && state !== 'placed') {
    await setPhotoOnlineSolve(found.storedId, onlineSolveOf(found));
  }
}

// ── The page "Photo à ajouter": what it changed, given up by Annuler ────────────────────────────────

/** Where a photo stood when its page opened: its state, its solve and its held placement. */
type StandingFields = Pick<
  PendingRecord,
  'state' | 'jobId' | 'submissionId' | 'sentAt' | 'fits' | 'error' | 'onPhone' | 'placement'
>;
const STANDING_KEYS = [
  'state',
  'jobId',
  'submissionId',
  'sentAt',
  'fits',
  'error',
  'onPhone',
  'placement',
] as const satisfies readonly (keyof StandingFields)[];
const standingOf = (found: PendingRecord): StandingFields =>
  plain(Object.fromEntries(STANDING_KEYS.map((key) => [key, found[key]])) as StandingFields);
const openedAs = new Map<string, StandingFields>();
/** A solve going on is not counted: it goes on when the page is left, as it does from the list. */
const movedSince = (found: PendingRecord, before: StandingFields) =>
  found.state !== 'solving' && JSON.stringify(standingOf(found)) !== JSON.stringify(before);

/**
 * Notes where a photo stands when its page opens. The page opens again after each placement method: the first note is
 * kept until the page is saved or given up (`endPendingEdit`).
 */
export function beginPendingEdit(id: string): void {
  const found = records.get(id);
  if (found && !openedAs.has(id)) openedAs.set(id, standingOf(found));
}

/** The page is saved or given up: nothing is kept to go back to. */
export function endPendingEdit(id: string): void {
  openedAs.delete(id);
}

/** The photo was placed, or its solve changed, since its page opened (a solve going on is not counted). */
export function pendingEditChanged(id: string): boolean {
  const found = records.get(id);
  const before = openedAs.get(id);
  return !!found && !!before && movedSince(found, before);
}

/**
 * Annuler: the photo goes back to where it stood when its page opened (a placement found there is dropped). A solve
 * going on is left to end. A gallery photo's stored solve is set back with it.
 */
export async function discardPendingEdit(id: string): Promise<void> {
  const found = records.get(id);
  const before = openedAs.get(id);
  openedAs.delete(id);
  if (!found || !before || !movedSince(found, before)) return;
  for (const key of STANDING_KEYS) delete found[key];
  Object.assign(found, plain(before));
  publish();
  await keep(found);
  if (found.storedId) await setPhotoOnlineSolve(found.storedId, onlineSolveOf(found));
}

/** Forgets a photo here (saved, given up, or deleted). */
export async function removePendingPhoto(id: string): Promise<void> {
  openedAs.delete(id);
  records.delete(id);
  publish();
  await forget(id);
}

const stripExtension = (name: string) => name.replace(/\.[^.]+$/, '');

/**
 * Saves a photo with the metadata typed for it (the objects found in it added), its held placement if it has one, and
 * what its file said (header cards), then forgets it here. A new photo is stored, placed or not; a stored one ("À
 * placer") gets its metadata and, once placed, its placement. The header cards are informative: the photo stays saved
 * when they cannot be.
 */
export async function storePendingPhoto(id: string): Promise<Photo> {
  const found = records.get(id);
  if (!found) throw new Error(`No photo ${id} to save`);
  const { placement, capture } = found;
  const metadata = draftToMetadata(
    found.draft ?? draftOf(found.name, capture),
    stripExtension(found.name),
  );
  const dsoIds = [...new Set([...metadata.dsoIds, ...(placement?.dsoIds ?? [])])];
  const captureDetails = Object.keys(metadata.captureDetails).length
    ? metadata.captureDetails
    : null;
  let photo: Photo;
  if (found.storedId) {
    await updatePhotoMetadata(found.storedId, { ...metadata, dsoIds, captureDetails });
    photo = { ...found.stored!, ...metadata, dsoIds, captureDetails };
    if (placement) {
      const placed = await setPhotoPlacement(found.storedId, {
        correspondences: placement.correspondences,
        manualPlacement: placement.manualPlacement ?? null,
      });
      photo = { ...placed, ...metadata, dsoIds, captureDetails };
    }
  } else {
    // The online solve goes with the photo, in the same request: a photo is never stored without it.
    const solve = placement ? null : onlineSolveOf(found);
    photo = await uploadPhoto(
      pictureOf(found),
      placement?.correspondences ?? [],
      placement?.manualPlacement,
      undefined,
      {
        dsoIds,
        labels: metadata.labels,
        pointsOfInterest: metadata.pointsOfInterest,
        integrations: metadata.integrations,
        notes: metadata.notes,
        displayName: metadata.originalName,
        observationDate: metadata.observationDate,
        captureDetails,
        gearSetupId: metadata.gearSetupId,
        observatoryId: metadata.observatoryId,
        ...(solve ? { onlineSolve: solve } : {}),
      },
    );
    // Stored: it is no longer kept on the phone, so that a restart does not offer to import it again.
    await forget(id);
  }
  if (capture?.fitsHeaders?.length && !found.stored?.hasFitsHeaders) {
    try {
      await setPhotoFitsHeaders(photo.id, capture.fitsHeaders);
      photo = { ...photo, hasFitsHeaders: true };
    } catch {
      // The photo is saved; only its header cards are missing.
    }
  }
  await removePendingPhoto(id);
  return photo;
}
