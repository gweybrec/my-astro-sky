import type { Photo } from '@myastrosky/core/types';
import { quarterTurnsOf } from '@myastrosky/core/photo-rotation';
import { stripGps } from '@myastrosky/core/strip-gps';
import { turnPicture } from '@myastrosky/backend-local/browser-image-codec';
import { photoFileUrl } from '@myastrosky/app-state/api';
import { saveFile } from './platform-device';

/** The longest name given to a shared file, without its extension: a file system holds 255 bytes. */
const MAX_NAME_LENGTH = 80;

/**
 * The name of a shared photo: the gallery's, with the extension of the stored picture (a photo read from a `.fits` is
 * stored as a JPEG). What a file name cannot hold becomes `-`, and so do `! ~ ' *`: with them in the address, Android
 * does not find the file's type, and offers the apps for any file instead of those for a picture.
 */
export function sharedPhotoName(photo: Pick<Photo, 'originalName' | 'filename'>): string {
  const extension = /\.[^.]+$/.exec(photo.filename)?.[0].toLowerCase() ?? '.jpg';
  const base = [...photo.originalName.replace(/\.(jpe?g|png|webp|tiff?|fits?|xisf)$/i, '')]
    .filter((c) => c.charCodeAt(0) >= 0x20)
    .slice(0, MAX_NAME_LENGTH)
    .join('')
    .replace(/[<>:"/\\|?*#!~']+/g, '-')
    .replace(/^[-.\s]+|[-.\s]+$/g, '');
  return `${base || 'photo'}${extension}`;
}

/**
 * Hands a photo to the phone's share sheet (a download in a browser): its picture at full size, turned as the user
 * turned it, without the position a camera wrote in it. A photo that was not turned is its stored file, not re-encoded.
 */
export async function sharePhoto(
  photo: Pick<Photo, 'originalName' | 'filename' | 'quarterTurns'>,
): Promise<void> {
  const response = await fetch(photoFileUrl(photo.filename));
  if (!response.ok) throw new Error(`The picture could not be read (${response.status})`);
  const stored = await response.blob();
  const name = sharedPhotoName(photo);
  const turns = quarterTurnsOf(photo);
  let bytes: Uint8Array = new Uint8Array(await stored.arrayBuffer());
  if (turns) bytes = await turnPicture(bytes, name.slice(name.lastIndexOf('.')), turns);
  await saveFile(name, new Blob([stripGps(bytes) as BlobPart], { type: stored.type }));
}
