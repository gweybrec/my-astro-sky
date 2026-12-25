/**
 * Takes every piece of metadata (EXIF with the position and the camera, XMP, IPTC, comments, texts, dates) out of a
 * JPEG, PNG or WebP before it is sent to an outside service or put in a shared sky. The picture is not decoded nor re-encoded: its data and
 * what its colours need (ICC profile, gamma, transparency) are copied as they are. The EXIF orientation goes with the
 * rest, so the picture is the one stored in the file, before any rotation, as `ImageCodec.probe` measures it.
 */
import { bytesToAscii7 } from './raw-decode/ascii';

const textAt = (b: Uint8Array, at: number, length: number): string =>
  bytesToAscii7(b, at, Math.min(at + length, b.length));

function join(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Whether a JPEG segment is needed to show the picture: anything but the application data and the comments, except the JFIF header, the ICC profile and Adobe's colour transform. */
function keepsSegment(b: Uint8Array, marker: number, data: number): boolean {
  if (marker === 0xe0) return textAt(b, data, 5) === 'JFIF\0';
  if (marker === 0xe2) return textAt(b, data, 12) === 'ICC_PROFILE\0';
  if (marker === 0xee) return textAt(b, data, 5) === 'Adobe';
  return !(marker >= 0xe1 && marker <= 0xef) && marker !== 0xfe;
}

/** Where the compressed data of a JPEG that starts at `pos` ends: at the next marker that is not part of it. */
export function endOfScan(b: Uint8Array, pos: number): number {
  for (let i = b.indexOf(0xff, pos); i >= 0 && i + 1 < b.length; i = b.indexOf(0xff, i + 1)) {
    const next = b[i + 1];
    if (next !== 0x00 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) return i;
  }
  return b.length;
}

function stripJpeg(b: Uint8Array): Uint8Array {
  const parts = [b.subarray(0, 2)];
  let pos = 2;
  while (pos + 4 <= b.length) {
    const marker = b[pos + 1];
    // Fill bytes, and stray ones between two segments: skipped, as a decoder does.
    if (b[pos] !== 0xff || marker === 0xff || marker === 0x00) {
      pos++;
      continue;
    }
    // Markers without a length.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      pos += 2;
      continue;
    }
    // The end of the picture: what a phone or a camera adds after it (a preview, a video) is left out.
    if (marker === 0xd9) break;
    const length = (b[pos + 2] << 8) | b[pos + 3];
    if (length < 2) break;
    let end = pos + 2 + length;
    if (marker === 0xda) end = endOfScan(b, end);
    if (keepsSegment(b, marker, pos + 4)) parts.push(b.subarray(pos, end));
    pos = end;
  }
  parts.push(new Uint8Array([0xff, 0xd9]));
  return join(parts);
}

/** The PNG chunks, besides those every reader needs (upper-case first letter), that say how the picture is shown. */
const PNG_DISPLAY_CHUNKS = new Set([
  'tRNS',
  'gAMA',
  'cHRM',
  'sRGB',
  'iCCP',
  'sBIT',
  'cICP',
  'pHYs',
]);

function stripPng(b: Uint8Array): Uint8Array {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const parts = [b.subarray(0, 8)];
  let pos = 8;
  while (pos + 12 <= b.length) {
    const type = textAt(b, pos + 4, 4);
    const end = pos + 12 + view.getUint32(pos);
    if (/^[A-Z]/.test(type) || PNG_DISPLAY_CHUNKS.has(type)) parts.push(b.subarray(pos, end));
    if (type === 'IEND') break;
    pos = end;
  }
  return join(parts);
}

const WEBP_PICTURE_CHUNKS = new Set(['VP8X', 'VP8 ', 'VP8L', 'ALPH', 'ICCP', 'ANIM', 'ANMF']);
/** The flags of a VP8X chunk that announce an EXIF and an XMP chunk. */
const WEBP_METADATA_FLAGS = 0x08 | 0x04;

function stripWebp(b: Uint8Array): Uint8Array {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const parts = [b.slice(0, 12)];
  let pos = 12;
  while (pos + 8 <= b.length) {
    const type = textAt(b, pos, 4);
    const length = view.getUint32(pos + 4, true);
    const end = pos + 8 + length + (length & 1);
    if (WEBP_PICTURE_CHUNKS.has(type)) {
      const chunk = b.slice(pos, end);
      if (type === 'VP8X' && chunk.length > 8) chunk[8] &= ~WEBP_METADATA_FLAGS;
      parts.push(chunk);
    }
    pos = end;
  }
  const out = join(parts);
  // The size of what follows the first 8 bytes.
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return out;
}

/** The bytes of a JPEG, PNG or WebP without its metadata; any other file comes back as it is (the same array). */
export function stripMetadata(bytes: Uint8Array): Uint8Array {
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) return stripJpeg(bytes);
  if (bytes.length >= 8 && bytes[0] === 0x89 && textAt(bytes, 1, 7) === 'PNG\r\n\x1a\n') {
    return stripPng(bytes);
  }
  if (textAt(bytes, 0, 4) === 'RIFF' && textAt(bytes, 8, 4) === 'WEBP') return stripWebp(bytes);
  return bytes;
}
