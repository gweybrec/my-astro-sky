/**
 * The phone's `ImageCodec`, over the WebView's `createImageBitmap` and `OffscreenCanvas`.
 *
 * Differences from the server's `sharp` codec (accepted):
 * - `probe` reads the file's header (`image-header.ts`) and decodes nothing.
 * - `decode` always gives 4 channels (a canvas has no other form); the horizon service reads the channel
 *   count it is given.
 * Every bitmap is closed as soon as it has been drawn, and canvases are released (size 0) after use.
 */
import { readImageHeader } from '@myastrosky/core/image-header';
import { shownSize } from '@myastrosky/core/exif-utils';
import { stripMetadata } from '@myastrosky/core/strip-metadata';
import type { ImageCodec } from '@myastrosky/core/ports/image-codec';

const MIME_OF_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

/** The canvas transform that shows a `w` x `h` picture stored with this EXIF orientation the right way up. */
const TURN_OF: Record<
  number,
  (w: number, h: number) => [number, number, number, number, number, number]
> = {
  2: (w) => [-1, 0, 0, 1, w, 0],
  3: (w, h) => [-1, 0, 0, -1, w, h],
  4: (_w, h) => [1, 0, 0, -1, 0, h],
  5: () => [0, 1, 1, 0, 0, 0],
  6: (_w, h) => [0, 1, -1, 0, h, 0],
  7: (w, h) => [0, -1, -1, 0, h, w],
  8: (w) => [0, -1, 1, 0, 0, w],
};

/** The JPEG quality of a re-encoded picture. */
const BAKE_QUALITY = 0.9;

const asBlob = (bytes: Uint8Array): Blob => new Blob([bytes as BlobPart]);

async function canvasToBytes(
  canvas: OffscreenCanvas,
  type: string,
  quality?: number,
): Promise<Uint8Array> {
  // On the phone's WebView `convertToBlob` waits ~4 s when no animation frame is produced, and takes ~40 ms
  // while a requestAnimationFrame loop runs; workers and Node have no such function and call it directly.
  let on = typeof requestAnimationFrame === 'function';
  if (on) {
    const tick = () => {
      if (on) requestAnimationFrame(tick);
    };
    tick();
  }
  try {
    const blob = await canvas.convertToBlob(quality === undefined ? { type } : { type, quality });
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    on = false;
    canvas.width = 0;
    canvas.height = 0;
  }
}

function context2d(canvas: OffscreenCanvas, readBack = false): OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', readBack ? { willReadFrequently: true } : undefined);
  if (!ctx) throw new Error('No 2D canvas available');
  return ctx;
}

/**
 * A picture turned `quarterTurns` quarters to the right, in its own format (`ext`: the lower-case file extension, with
 * its dot). A stored photo has no EXIF orientation left: it was applied at import.
 */
export async function turnPicture(
  bytes: Uint8Array,
  ext: string,
  quarterTurns: 1 | 2 | 3,
): Promise<Uint8Array> {
  const mime = MIME_OF_EXT[ext];
  if (!mime) throw new Error(`Unsupported image format: ${ext}`);
  const bitmap = await createImageBitmap(asBlob(bytes), { imageOrientation: 'from-image' });
  try {
    const { width, height } = bitmap;
    const sideways = quarterTurns !== 2;
    const canvas = new OffscreenCanvas(sideways ? height : width, sideways ? width : height);
    const ctx = context2d(canvas);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((quarterTurns * Math.PI) / 2);
    ctx.drawImage(bitmap, -width / 2, -height / 2);
    return await canvasToBytes(canvas, mime, mime === 'image/png' ? undefined : BAKE_QUALITY);
  } finally {
    bitmap.close();
  }
}

export interface BrowserImageCodecOptions {
  /** The quality of the resize that makes a thumbnail (default 'high'). */
  thumbnailResizeQuality?: 'pixelated' | 'low' | 'medium' | 'high';
}

export function createBrowserImageCodec(options: BrowserImageCodecOptions = {}): ImageCodec {
  const resizeQuality = options.thumbnailResizeQuality ?? 'high';
  return {
    async probe(bytes) {
      const h = readImageHeader(bytes);
      return {
        width: h.width,
        height: h.height,
        ...(h.orientation ? { orientation: h.orientation } : {}),
      };
    },

    async bakeOrientation(bytes, ext) {
      const mime = MIME_OF_EXT[ext];
      if (!mime) throw new Error(`Unsupported image format: ${ext}`);
      const { orientation } = readImageHeader(bytes);
      // Nothing to apply: the phone keeps the original file.
      if (!orientation || orientation === 1) return bytes;
      // Chromium applies the EXIF orientation of a JPEG or a PNG, not of a WebP: the picture is decoded without its
      // metadata, as it is stored, and turned here, the same for every format.
      const bitmap = await createImageBitmap(asBlob(stripMetadata(bytes)));
      try {
        const { width, height } = bitmap;
        const shown = shownSize({ width, height, orientation });
        const canvas = new OffscreenCanvas(shown.width, shown.height);
        const ctx = context2d(canvas);
        ctx.setTransform(...TURN_OF[orientation](width, height));
        ctx.drawImage(bitmap, 0, 0);
        return await canvasToBytes(canvas, mime, mime === 'image/png' ? undefined : BAKE_QUALITY);
      } finally {
        bitmap.close();
      }
    },

    async thumbnail(bytes, maxSize, quality) {
      // Same rule as the server: the stored size, longer side at most `maxSize`, never enlarged.
      const { width: w, height: h } = readImageHeader(bytes);
      const scale = Math.min(1, maxSize / Math.max(w, h, 1));
      const width = Math.max(1, Math.round(w * scale));
      const height = Math.max(1, Math.round(h * scale));
      // Decoded straight at the reduced size: a large picture is never held at full size.
      const bitmap = await createImageBitmap(asBlob(bytes), {
        resizeWidth: width,
        resizeHeight: height,
        resizeQuality,
        imageOrientation: 'none',
      });
      try {
        const canvas = new OffscreenCanvas(width, height);
        context2d(canvas).drawImage(bitmap, 0, 0, width, height);
        // `quality` is the 1..100 of the server; the canvas takes 0..1.
        return await canvasToBytes(canvas, 'image/jpeg', quality / 100);
      } finally {
        bitmap.close();
      }
    },

    async encode(raw, format, quality) {
      const { width, height, channels, data } = raw;
      const rgba = new Uint8ClampedArray(width * height * 4);
      for (let i = 0, n = width * height; i < n; i++) {
        const s = i * channels;
        const d = i * 4;
        if (channels === 1) {
          rgba[d] = rgba[d + 1] = rgba[d + 2] = data[s];
          rgba[d + 3] = 255;
        } else {
          rgba[d] = data[s];
          rgba[d + 1] = data[s + 1];
          rgba[d + 2] = data[s + 2];
          rgba[d + 3] = channels === 4 ? data[s + 3] : 255;
        }
      }
      const canvas = new OffscreenCanvas(width, height);
      context2d(canvas).putImageData(new ImageData(rgba, width, height), 0, 0);
      return canvasToBytes(
        canvas,
        format === 'jpeg' ? 'image/jpeg' : 'image/png',
        format === 'jpeg' && quality ? quality / 100 : undefined,
      );
    },

    async decode(bytes) {
      readImageHeader(bytes); // rejects what is not a JPEG, PNG or WebP
      // Values must stay exact (terrain tiles carry data in the colours): no colour conversion, no premultiplying.
      const bitmap = await createImageBitmap(asBlob(bytes), {
        imageOrientation: 'none',
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
      });
      try {
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = context2d(canvas, true);
        ctx.drawImage(bitmap, 0, 0);
        const image = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
        const out = {
          width: image.width,
          height: image.height,
          channels: 4 as const,
          data: new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength),
        };
        canvas.width = 0;
        canvas.height = 0;
        return out;
      } finally {
        bitmap.close();
      }
    },
  };
}
