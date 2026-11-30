/**
 * The two device features the Réglages screens use, behind one function each, so the screens run unchanged in a
 * phone-sized desktop browser: the observer's position (Capacitor Geolocation on the phone, the browser's
 * geolocation otherwise) and picking a file or a picture of the phone's gallery (the file picker plugin on the phone,
 * a file input otherwise).
 * `isNativePlatform()` of `platform-init.ts` is the only test of which platform this is.
 */
import { Capacitor, SystemBars, SystemBarType } from '@capacitor/core';
import { RAW_COMPANION_ACCEPT } from '@myastrosky/core/photo-formats';
import { isNativePlatform } from './platform-init';

export interface DevicePosition {
  latitude: number;
  longitude: number;
}

/** The rejection of {@link getCurrentPosition} when the app may not use the position (refused permission). */
export class LocationDeniedError extends Error {
  constructor() {
    super('Location permission was denied');
    this.name = 'LocationDeniedError';
  }
}

/**
 * Whether the app may read the precise position, which the phone's satellite clock needs too; null outside the phone
 * (a browser has no such choice).
 */
export async function hasPreciseLocation(): Promise<boolean | null> {
  if (!isNativePlatform()) return null;
  const { Geolocation } = await import('@capacitor/geolocation');
  return (await Geolocation.checkPermissions()).location === 'granted';
}

/**
 * The current position (coordinates only). Rejects with a {@link LocationDeniedError} when the permission is refused,
 * with another error when no position is available.
 */
export async function getCurrentPosition(): Promise<DevicePosition> {
  if (isNativePlatform()) {
    const { Geolocation } = await import('@capacitor/geolocation');
    // A refusal is an expected answer: ask for the permission first (it resolves with the state), so that the native
    // bridge's console error of a rejected position request never happens.
    const isGranted = (p: { location: string; coarseLocation: string }) =>
      p.location === 'granted' || p.coarseLocation === 'granted';
    let permission = await Geolocation.checkPermissions();
    // Asked again while only the approximate position is allowed: Android then offers the precise one.
    if (permission.location !== 'granted') permission = await Geolocation.requestPermissions();
    if (!isGranted(permission)) throw new LocationDeniedError();
    const { coords } = await Geolocation.getCurrentPosition({
      enableHighAccuracy: false,
      timeout: 15000,
    });
    return { latitude: coords.latitude, longitude: coords.longitude };
  }
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation is not available'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
      (error) =>
        reject(
          error.code === error.PERMISSION_DENIED
            ? new LocationDeniedError()
            : new Error(error.message),
        ),
    );
  });
}

/** What a picker may offer: MIME types for the phone's picker, extensions for the browser's input. */
export interface FileTypes {
  mimeTypes: string[];
  extensions: string[];
}

/** A backup bundle: a ZIP, or the metadata-only JSON list. */
export const BACKUP_FILE_TYPES: FileTypes = {
  mimeTypes: ['application/zip', 'application/x-zip-compressed', 'application/json'],
  extensions: ['.zip', '.json'],
};

/**
 * A shared sky: a `.myastrosky` file, or a ZIP a messaging app renamed (the content decides). The extension has no
 * MIME type, so the phone's picker offers every file.
 */
export const SHARED_SKY_FILE_TYPES: FileTypes = {
  mimeTypes: [],
  extensions: ['.myastrosky', '.zip'],
};

/** A horizon file: CSV or the planetarium's polygonal text. */
export const HORIZON_FILE_TYPES: FileTypes = {
  mimeTypes: ['text/csv', 'text/plain', 'text/comma-separated-values', 'application/octet-stream'],
  extensions: ['.csv', '.txt', '.hor', '.horizon'],
};

/** Photos: JPEG, PNG, WebP and the solved astro formats. FITS has no MIME type, so the phone's picker offers every file. */
export const PHOTO_FILE_TYPES: FileTypes = {
  mimeTypes: [],
  extensions: ['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.fit', '.fits', '.xisf'],
};

/** A solved companion file (WCS, FITS, TIFF, XISF) whose header fills a photo's metadata. */
export const WCS_FILE_TYPES: FileTypes = {
  mimeTypes: [],
  extensions: RAW_COMPANION_ACCEPT.split(','),
};

/** What the plugin's pickers answer with. */
interface PickedFiles {
  files: { blob?: Blob; path?: string; name: string; mimeType: string }[];
}

/** The picked files as `File`s; empty when the picker was closed without a choice (the plugin rejects then). */
async function pickedFiles(pick: () => Promise<PickedFiles>): Promise<File[]> {
  let result;
  try {
    result = await pick();
  } catch (error) {
    if (error instanceof Error && /cancel/i.test(error.message)) return [];
    throw error;
  }
  const files: File[] = [];
  for (const picked of result.files) {
    if (picked.blob) {
      files.push(new File([picked.blob], picked.name, { type: picked.mimeType }));
    } else if (picked.path) {
      // The file stays where it is: it is read through the WebView's address of the picked content.
      const blob = await (await fetch(Capacitor.convertFileSrc(picked.path))).blob();
      files.push(new File([blob], picked.name, { type: picked.mimeType }));
    }
  }
  return files;
}

/** A file input of the browser, opened at once. */
function pickWithInput(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = multiple;
    input.accept = accept;
    input.addEventListener('change', () => resolve(Array.from(input.files ?? [])));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}

/** Lets the user pick files (one, or several with `multiple`); empty when the picker is cancelled. */
export async function pickFiles(types: FileTypes, multiple = false): Promise<File[]> {
  if (isNativePlatform()) {
    const { FilePicker } = await import('@capawesome/capacitor-file-picker');
    return pickedFiles(() =>
      FilePicker.pickFiles({ types: types.mimeTypes, limit: multiple ? 0 : 1 }),
    );
  }
  return pickWithInput(types.extensions.join(','), multiple);
}

/** Lets the user pick pictures in the phone's own photo picker (its gallery); empty when it is cancelled. */
export async function pickGalleryPhotos(): Promise<File[]> {
  if (isNativePlatform()) {
    const { FilePicker } = await import('@capawesome/capacitor-file-picker');
    return pickedFiles(() => FilePicker.pickImages({ limit: 0 }));
  }
  return pickWithInput('image/*', true);
}

/** Lets the user pick one file; null when the picker is cancelled. */
export async function pickFile(types: FileTypes): Promise<File | null> {
  return (await pickFiles(types))[0] ?? null;
}

/**
 * Hides or shows Android's status bar (the clock and the battery). A photo's own screen hides it, so that its top bar
 * and the photo have the room; nothing happens in a browser. Capacitor's own system bars tool, no extra plugin.
 */
export async function setStatusBarHidden(hidden: boolean): Promise<void> {
  if (!isNativePlatform()) return;
  try {
    const options = { bar: SystemBarType.StatusBar };
    await (hidden ? SystemBars.hide(options) : SystemBars.show(options));
  } catch {
    // The bar stays as it is: the screen works with it shown.
  }
}

/** Hands a file to the user: the share sheet on the phone, a download in a browser. */
export async function saveFile(name: string, blob: Blob): Promise<void> {
  if (isNativePlatform()) {
    const { shareNativeFile } = await import('./phone-backend');
    await shareNativeFile(name, new Uint8Array(await blob.arrayBuffer()));
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
