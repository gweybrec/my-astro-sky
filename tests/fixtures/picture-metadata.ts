import sharp from 'sharp';
import { crc32 } from '@myastrosky/core/zip-writer';

const XMP =
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
  '<rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="48,51.5N"/></rdf:RDF></x:xmpmeta>';

/** Texts a picture of `pictureWithMetadata` holds: the camera of its EXIF, its XMP (compressed in the PNG). */
export const METADATA_MARKS = {
  jpeg: ['TESTCAMERA', 'GPSLatitude'],
  png: ['TESTCAMERA', 'XML:com.adobe.xmp'],
  webp: ['TESTCAMERA', 'GPSLatitude'],
};

/** A 60 x 30 picture with a colour profile, EXIF data (camera, GPS position, orientation 6) and XMP data. */
export async function pictureWithMetadata(format: 'jpeg' | 'png' | 'webp'): Promise<Uint8Array> {
  const pixels = Buffer.alloc(60 * 30 * 3).map((_, i) => (i * 7) % 256);
  const picture = await sharp(pixels, { raw: { width: 60, height: 30, channels: 3 } })
    .withIccProfile('p3')
    .withExifMerge({
      IFD0: { Model: 'TESTCAMERA' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '48/1 51/1 2999/100' },
    })
    .withXmp(XMP)
    .withMetadata({ orientation: 6 })
    .toFormat(format)
    .toBuffer();
  return new Uint8Array(picture);
}

/** The PNG `png` with one more chunk of this type before its end. */
export function withPngChunk(
  png: Uint8Array,
  type: string,
  content: string | Uint8Array,
): Uint8Array {
  const body = Buffer.concat([Buffer.from(type), Buffer.from(content as string, 'latin1')]);
  const chunk = Buffer.alloc(body.length + 8);
  chunk.writeUInt32BE(content.length, 0);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(body), body.length + 4);
  return new Uint8Array(Buffer.concat([png.subarray(0, -12), chunk, png.subarray(-12)]));
}
