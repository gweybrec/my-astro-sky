// @vitest-environment node
/**
 * A photo with an EXIF rotation solved online: its reference points must be on the photo as it is stored and shown
 * (rotation applied), for a new solve, one followed again and a solution reused. A fake astrometry.net, on the real
 * image codec, solves the pixels it is sent. Nothing leaves the machine.
 */
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import type { HttpRequest, HttpResponse } from '@myastrosky/core/ports/http-client';
import { rawToBrowserCoords } from '@myastrosky/core/exif-utils';
import { fitPhotoSkyModel, tangentToSky } from '@myastrosky/core/photo-sky-model';
import { createNovaSolveService } from '@myastrosky/core/services/nova-solve';
import type { NovaCorrespondence } from '@myastrosky/core/domain/solve';
import { pictureSize } from '@myastrosky/app-state/api';
import { createSharpImageCodec } from '../../server/image-codec';

/** The picture as its file stores it, before the rotation. */
const W = 120;
const H = 80;
const RA0 = 83.8;
const DEC0 = -5.4;
const DEG_PER_PX = 0.01;

/** The true sky position of a pixel of the stored file: north up, east to the left, tangent at (60, 40). */
const skyOfStored = (x: number, y: number) => {
  const rad = (DEG_PER_PX * Math.PI) / 180;
  return tangentToSky(-(x - 60) * rad, -(y - 40) * rad, RA0, DEC0);
};

/** A picture with that EXIF orientation. A red mark in the stored top-left corner tells which way up its pixels are. */
async function photo(
  orientation: number,
  format: 'jpeg' | 'png' | 'webp' = 'jpeg',
): Promise<Uint8Array> {
  const pixels = Buffer.alloc(W * H * 3, 20);
  for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) pixels[(y * W + x) * 3] = 250;
  return new Uint8Array(
    await sharp(pixels, { raw: { width: W, height: H, channels: 3 } })
      .withMetadata({ orientation })
      .toFormat(format, { quality: 95 })
      .toBuffer(),
  );
}

/** The WCS header astrometry.net answers for a picture whose pixels are the stored ones turned by `orientation`. */
function wcsOfPicture(orientation: number, width: number, height: number): string {
  const at = (x: number, y: number) => rawToBrowserCoords(x, y, W, H, orientation);
  const [o, px, py] = [at(60, 40), at(61, 40), at(60, 41)];
  // d(picture)/d(stored) is a turn or a mirror: its inverse is its transpose.
  const [a, b, c, d] = [px.x - o.x, py.x - o.x, px.y - o.y, py.y - o.y];
  const cards = {
    CRPIX1: o.x + 1,
    CRPIX2: o.y + 1,
    CRVAL1: RA0,
    CRVAL2: DEC0,
    CD1_1: -DEG_PER_PX * a,
    CD1_2: -DEG_PER_PX * c,
    CD2_1: -DEG_PER_PX * b,
    CD2_2: -DEG_PER_PX * d,
    IMAGEW: width,
    IMAGEH: height,
  };
  return Object.entries(cards)
    .map(([k, v]) => `${k.padEnd(8)}= ${v}`.padEnd(80))
    .concat('END'.padEnd(80))
    .join('');
}

/** How the picture sent is turned from the stored one, from where its red mark is; 1 when it is not turned. */
async function turnOf(bytes: Uint8Array, orientation: number): Promise<number> {
  const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
  const isTurned = (o: number) => {
    const mark = rawToBrowserCoords(10, 10, W, H, o);
    const size = o >= 5 ? { width: H, height: W } : { width: W, height: H };
    if (info.width !== size.width || info.height !== size.height) return false;
    return data[(mark.y * info.width + mark.x) * info.channels] > 150;
  };
  return isTurned(1) ? 1 : isTurned(orientation) ? orientation : Number.NaN;
}

const reply = (body: unknown): HttpResponse => ({
  status: 200,
  headers: {},
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  bytes: async () => new Uint8Array(),
});

/** The service on a fake astrometry.net; `solvedAs`: the turn of a picture solved before, for a solution reused. */
function setup(orientation: number, solvedAs = 1, withWcs = true) {
  let turn = solvedAs;
  const sent: Uint8Array[] = [];
  const http = async (req: HttpRequest): Promise<HttpResponse> => {
    if (req.url.endsWith('/login')) return reply({ status: 'success', session: 's' });
    if (req.url.endsWith('/upload')) {
      const [, part] = (req.body as { form: { bytes: Uint8Array }[] }).form;
      sent.push(part.bytes);
      turn = await turnOf(part.bytes, orientation);
      return reply({ status: 'success', subid: 7 });
    }
    if (req.url.endsWith('/submissions/7')) return reply({ jobs: [70] });
    if (req.url.includes('wcs_file')) {
      if (!withWcs) return reply('');
      return reply(wcsOfPicture(turn, turn >= 5 ? H : W, turn >= 5 ? W : H));
    }
    if (req.url.endsWith('/objects_in_field/')) return reply({ objects_in_field: [] });
    if (req.url.endsWith('/calibration/')) {
      return reply({ ra: RA0, dec: DEC0, pixscale: DEG_PER_PX * 3600, orientation: 0, parity: 1 });
    }
    if (req.url.endsWith('/jobs/70')) return reply({ status: 'success' });
    if (req.url.endsWith('/jobs/70/info/')) return reply({ original_filename: 'm42.jpg' });
    throw new Error(`Unexpected request: ${req.url}`);
  };
  let ids = 0;
  const service = createNovaSolveService({
    http,
    settings: { get: async () => 'key' },
    images: createSharpImageCodec(),
    now: () => 0,
    newId: () => `job-${++ids}`,
    sleep: async () => undefined,
  });
  const solved = async (id: string): Promise<NovaCorrespondence[]> => {
    for (let i = 0; i < 100; i++) {
      const job = await service.getJob(id);
      if (job.status === 'solved') return job.correspondences!;
      await new Promise((r) => setTimeout(r, 1));
    }
    throw new Error('not solved');
  };
  return { service, solved, sent };
}

/** The largest error, in pixels, of the photo's place on the sky, over its corners and centre as it is shown. */
function placementError(points: readonly NovaCorrespondence[], orientation: number): number {
  const turned = orientation >= 5;
  const model = fitPhotoSkyModel(
    points.map((c) => ({ x: c.photoX, y: c.photoY })),
    points.map((c) => ({ ra: c.starRa!, dec: c.starDec! })),
    turned ? H : W,
    turned ? W : H,
  );
  const errors = [
    [0, 0],
    [W - 1, 0],
    [0, H - 1],
    [W - 1, H - 1],
    [60, 40],
  ].map(([x, y]) => {
    const shown = rawToBrowserCoords(x, y, W, H, orientation);
    const sky = skyOfStored(x, y);
    const found = model.toSky(shown.x, shown.y);
    const dRa = (((found.ra - sky.ra + 540) % 360) - 180) * Math.cos((sky.dec * Math.PI) / 180);
    return Math.hypot(dRa, found.dec - sky.dec) / DEG_PER_PX;
  });
  return Math.max(...errors);
}

const ORIENTATIONS = [1, 2, 3, 4, 5, 6, 7, 8];

describe('a photo with an EXIF orientation solved by astrometry.net', () => {
  it.each(ORIENTATIONS)('is placed as it is shown by a new solve (orientation %i)', async (o) => {
    const { service, solved } = setup(o);
    const id = await service.submit({ fileName: 'm42.jpg', bytes: await photo(o) });
    expect(placementError(await solved(id), o)).toBeLessThan(0.1);
  });

  it.each(['png', 'webp'] as const)('is placed as it is shown when it is a %s', async (format) => {
    const { service, solved } = setup(6);
    const id = await service.submit({ fileName: `m42.${format}`, bytes: await photo(6, format) });
    expect(placementError(await solved(id), 6)).toBeLessThan(0.1);
  });

  it('is sent turned, and with its very pixels when it has no rotation', async () => {
    const [turned, plain] = [setup(6), setup(1)];
    await turned.service.submit({ fileName: 'm42.jpg', bytes: await photo(6) });
    expect(await turnOf(turned.sent[0], 6)).toBe(6);
    expect((await sharp(turned.sent[0]).metadata()).orientation).toBeUndefined();

    const source = await photo(1);
    await plain.service.submit({ fileName: 'm42.jpg', bytes: source });
    const pixels = (b: Uint8Array) => sharp(b).raw().toBuffer();
    expect((await pixels(plain.sent[0])).equals(await pixels(source))).toBe(true);
  });

  it.each(ORIENTATIONS)('is placed by a solve followed again (orientation %i)', async (o) => {
    const { service, solved } = setup(o);
    const bytes = await photo(o);
    await service.submit({ fileName: 'm42.jpg', bytes });
    // Not stored yet: the size is read from the file. Stored meanwhile: it is the stored picture's.
    const stored = o >= 5 ? { width: H, height: W } : { width: W, height: H };
    // A wrong size places the photo right all the same with a WCS file, with points outside it: it is checked itself.
    expect(await pictureSize(new Blob([bytes as BlobPart]))).toEqual(stored);
    const points = await solved(await service.resume(stored, 7));
    expect(placementError(points, o)).toBeLessThan(0.1);
    expect(points.every((c) => c.photoX <= stored.width && c.photoY <= stored.height)).toBe(true);
  });

  it('is centred on its calibration when astrometry.net gives no WCS file', async () => {
    const { service, solved } = setup(6, 1, false);
    const id = await service.submit({ fileName: 'm42.jpg', bytes: await photo(6) });
    const points = await solved(id);
    const model = fitPhotoSkyModel(
      points.map((c) => ({ x: c.photoX, y: c.photoY })),
      points.map((c) => ({ ra: c.starRa!, dec: c.starDec! })),
      H,
      W,
    );
    const centre = model.toSky(H / 2, W / 2);
    expect(centre.ra).toBeCloseTo(RA0, 1);
    expect(centre.dec).toBeCloseTo(DEC0, 1);
    expect(points.every((c) => c.photoX <= H && c.photoY <= W)).toBe(true);
    expect(points.some((c) => c.photoY > H)).toBe(true);
  });

  it.each(['avif', 'tiff'] as const)(
    'goes as a PNG without its metadata when it is a %s, whatever its name',
    async (format) => {
      const { service, sent } = setup(1);
      const bytes = await sharp(await photo(1))
        .withExif({ IFD0: { Artist: 'TESTOWNER' } })
        .toFormat(format)
        .toBuffer();
      await service.submit({ fileName: 'm42.jpg', bytes: new Uint8Array(bytes) });
      const meta = await sharp(sent[0]).metadata();
      expect(meta).toMatchObject({ format: 'png', width: W, height: H });
      expect([meta.exif, meta.xmp]).toEqual([undefined, undefined]);
      expect(Buffer.from(sent[0]).includes('TESTOWNER')).toBe(false);
    },
  );

  it.each([5, 6, 7, 8])(
    'is placed by a solution reused, solved as stored or as shown (orientation %i)',
    async (o) => {
      for (const solvedAs of [1, o]) {
        const { service } = setup(o, solvedAs);
        const r = await service.reuse({ fileName: 'm42.jpg', bytes: await photo(o) }, 70);
        expect(r.success).toBe(true);
        expect(placementError(r.correspondences!, o)).toBeLessThan(0.1);
      }
    },
  );
});
