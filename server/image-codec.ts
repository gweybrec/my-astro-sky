import sharp from 'sharp';
import type { ImageCodec } from '@myastrosky/core/ports/image-codec';

const FORMAT_OF_EXT: Record<string, 'jpeg' | 'png' | 'webp'> = {
  '.jpg': 'jpeg',
  '.jpeg': 'jpeg',
  '.png': 'png',
  '.webp': 'webp',
};

/** How a picture that must be re-encoded is written: as close to the original as its format allows. */
const BAKE_OPTIONS = {
  jpeg: { quality: 95, chromaSubsampling: '4:4:4' },
  webp: { quality: 95 },
  png: {},
} as const;

// No libvips cache, for the whole process and from start-up: a cached file handle would make Windows refuse to
// overwrite that file (an import writing over a photo sharp has read).
sharp.cache(false);

const toBytes = (b: Buffer): Uint8Array => new Uint8Array(b.buffer, b.byteOffset, b.byteLength);

/** The image codec of the server, over `sharp`. */
export function createSharpImageCodec(): ImageCodec {
  return {
    async probe(bytes) {
      const m = await sharp(bytes).metadata();
      if (!m.width || !m.height) throw new Error('Unreadable image');
      return {
        width: m.width,
        height: m.height,
        ...(m.orientation ? { orientation: m.orientation } : {}),
      };
    },

    async bakeOrientation(bytes, ext) {
      const format = FORMAT_OF_EXT[ext];
      if (!format) throw new Error(`Unsupported image format: ${ext}`);
      const meta = await sharp(bytes).metadata();
      if ((meta.orientation ?? 1) === 1 && meta.format === format) {
        // Nothing to apply: the original file is kept. It is still decoded once, so that a cut file is refused.
        await sharp(bytes).resize(1, 1).raw().toBuffer();
        return bytes;
      }
      let img = sharp(bytes).rotate();
      // Without this, sharp brings a 16-bit picture down to 8 bits. Its values stay those of its colour profile, which
      // is then needed to read them.
      if (meta.depth === 'ushort') {
        img = img.toColourspace((meta.channels ?? 3) < 3 ? 'grey16' : 'rgb16').keepIccProfile();
      }
      return toBytes(await img.toFormat(format, BAKE_OPTIONS[format]).toBuffer());
    },

    async thumbnail(bytes, maxSize, quality) {
      const m = await sharp(bytes).metadata();
      const w = m.width ?? 0;
      const h = m.height ?? 0;
      const scale = Math.min(1, maxSize / Math.max(w, h, 1));
      return toBytes(
        await sharp(bytes)
          .resize(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)))
          .jpeg({ quality })
          .toBuffer(),
      );
    },

    async decode(bytes) {
      const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
      return {
        width: info.width,
        height: info.height,
        channels: info.channels as 1 | 3 | 4,
        data: toBytes(data),
      };
    },

    async encode(raw, format, quality) {
      let img = sharp(raw.data, {
        raw: { width: raw.width, height: raw.height, channels: raw.channels },
      });
      // Without this, sharp upsamples a single-channel raw buffer to an RGB image on encode.
      if (raw.channels === 1) img = img.toColourspace('b-w');
      return toBytes(
        await (format === 'jpeg' ? img.jpeg(quality ? { quality } : {}) : img.png()).toBuffer(),
      );
    },
  };
}
