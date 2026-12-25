// @vitest-environment node
/** The metadata is taken out of a picture sent to an outside service, and the picture itself does not change. */
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { stripMetadata } from '@myastrosky/core/strip-metadata';
import { METADATA_MARKS, pictureWithMetadata, withPngChunk } from '../fixtures/picture-metadata';

const has = (bytes: Uint8Array, text: string) => Buffer.from(bytes).includes(text);
const pixelsOf = (bytes: Uint8Array) => sharp(bytes).raw().toBuffer();
const concat = (...parts: (Uint8Array | string)[]) =>
  new Uint8Array(Buffer.concat(parts.map((p) => Buffer.from(p as string, 'latin1'))));

describe('stripMetadata', () => {
  it.each(['jpeg', 'png', 'webp'] as const)(
    'takes the EXIF and XMP data out of a %s and keeps its pixels and colour profile',
    async (format) => {
      const source = await pictureWithMetadata(format);
      const before = await sharp(source).metadata();
      expect(before).toMatchObject({ orientation: 6 });
      expect(before.exif && before.xmp && before.icc).toBeTruthy();
      for (const mark of METADATA_MARKS[format]) expect(has(source, mark)).toBe(true);

      const stripped = stripMetadata(source);
      const after = await sharp(stripped).metadata();
      expect([after.exif, after.xmp, after.orientation]).toEqual([undefined, undefined, undefined]);
      for (const mark of METADATA_MARKS[format]) expect(has(stripped, mark)).toBe(false);
      expect(after).toMatchObject({ format, width: 60, height: 30 });
      expect(after.icc!.equals(before.icc!)).toBe(true);
      expect((await pixelsOf(stripped)).equals(await pixelsOf(source))).toBe(true);
      // Nothing more to take out.
      expect(Buffer.from(stripMetadata(stripped)).equals(Buffer.from(stripped))).toBe(true);
    },
  );

  it('keeps every scan of a progressive JPEG', async () => {
    const source = new Uint8Array(
      await sharp(await pictureWithMetadata('png'))
        .jpeg({ progressive: true })
        .toBuffer(),
    );
    expect((await pixelsOf(stripMetadata(source))).equals(await pixelsOf(source))).toBe(true);
  });

  it('takes out the comments of a JPEG and what follows its picture', async () => {
    const jpeg = await pictureWithMetadata('jpeg');
    const comment = new Uint8Array([0xff, 0xfe, 0, 8]);
    const source = concat(jpeg.subarray(0, 2), comment, 'SECRET', jpeg.subarray(2), 'TRAILER');
    const stripped = stripMetadata(source);
    expect([has(stripped, 'SECRET'), has(stripped, 'TRAILER')]).toEqual([false, false]);
    expect((await pixelsOf(stripped)).equals(await pixelsOf(jpeg))).toBe(true);
  });

  it('takes out the texts and the date of a PNG and keeps its transparency', async () => {
    const pixels = Buffer.alloc(8 * 8 * 4).map((_, i) => (i * 11) % 256);
    const png = new Uint8Array(
      await sharp(pixels, { raw: { width: 8, height: 8, channels: 4 } })
        .png()
        .toBuffer(),
    );
    const source = withPngChunk(withPngChunk(png, 'tEXt', 'Comment\0SECRET'), 'tIME', '1234567');
    const stripped = stripMetadata(source);
    expect([has(stripped, 'tEXt'), has(stripped, 'tIME')]).toEqual([false, false]);
    expect((await pixelsOf(stripped)).equals(pixels)).toBe(true);
  });

  it('gives back a file that is not a JPEG, PNG or WebP, and does not fail on a cut one', async () => {
    const other = new Uint8Array([1, 2, 3]);
    expect(stripMetadata(other)).toBe(other);
    expect(stripMetadata(new Uint8Array(0))).toHaveLength(0);
    for (const format of ['jpeg', 'png', 'webp'] as const) {
      const source = await pictureWithMetadata(format);
      for (let n = 0; n < source.length; n += 7) {
        expect(() => stripMetadata(source.subarray(0, n))).not.toThrow();
      }
    }
  });
});
