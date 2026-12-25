// @vitest-environment node
/** The phone codec's `convertToBlob` workaround: an animation-frame loop runs during the call, then stops. */
import sharp from 'sharp';
import { rawToBrowserCoords } from '@myastrosky/core/exif-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createBrowserImageCodec,
  turnPicture,
} from '@myastrosky/backend-local/browser-image-codec';

class FakeCanvas {
  width: number;
  height: number;
  constructor(w: number, h: number) {
    this.width = w;
    this.height = h;
  }
  getContext() {
    return { putImageData: () => undefined };
  }
  convertToBlob = vi.fn(async () => new Blob([new Uint8Array([1, 2, 3])]));
}

class FakeImageData {
  constructor(
    public data: Uint8ClampedArray,
    public width: number,
    public height: number,
  ) {}
}

const raw = { width: 1, height: 1, channels: 4 as const, data: new Uint8Array(4) };

describe('browser image codec: convertToBlob', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('runs a requestAnimationFrame loop during the call and stops it after', async () => {
    const pending: FrameRequestCallback[] = [];
    const raf = vi.fn((cb: FrameRequestCallback) => {
      pending.push(cb);
      return pending.length;
    });
    let during = 0;
    class Canvas extends FakeCanvas {
      convertToBlob = vi.fn(async () => {
        // Let the loop turn a few times while the call is pending.
        for (let i = 0; i < 3; i++) pending.splice(0).forEach((cb) => cb(0));
        during = raf.mock.calls.length;
        return new Blob([new Uint8Array([1])]);
      });
    }
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('OffscreenCanvas', Canvas);
    vi.stubGlobal('ImageData', FakeImageData);

    const out = await createBrowserImageCodec().encode(raw, 'png');
    expect(Array.from(out)).toEqual([1]);
    expect(during).toBeGreaterThan(1);

    const afterCall = raf.mock.calls.length;
    pending.splice(0).forEach((cb) => cb(0));
    expect(raf.mock.calls.length).toBe(afterCall);
  });

  it('works when requestAnimationFrame does not exist', async () => {
    vi.stubGlobal('requestAnimationFrame', undefined);
    vi.stubGlobal('OffscreenCanvas', FakeCanvas);
    vi.stubGlobal('ImageData', FakeImageData);
    const out = await createBrowserImageCodec().encode(raw, 'png');
    expect(Array.from(out)).toEqual([1, 2, 3]);
  });
});

describe('turnPicture', () => {
  afterEach(() => vi.unstubAllGlobals());

  const turned = async (ext: string, turns: 1 | 2 | 3) => {
    const calls: unknown[][] = [];
    let size: number[] = [];
    let encoded: unknown;
    const close = vi.fn();
    class Canvas extends FakeCanvas {
      getContext() {
        size = [this.width, this.height];
        return {
          putImageData: () => undefined,
          translate: (...a: number[]) => calls.push(['translate', ...a]),
          rotate: (...a: number[]) => calls.push(['rotate', ...a]),
          drawImage: (_picture: unknown, ...a: number[]) => calls.push(['draw', ...a]),
        };
      }
      convertToBlob = vi.fn(async (options?: unknown) => {
        encoded = options;
        return new Blob([new Uint8Array([5])]);
      });
    }
    vi.stubGlobal('requestAnimationFrame', undefined);
    vi.stubGlobal('OffscreenCanvas', Canvas);
    vi.stubGlobal('createImageBitmap', async () => ({ width: 40, height: 20, close }));
    const bytes = Array.from(await turnPicture(new Uint8Array([1]), ext, turns));
    expect(close).toHaveBeenCalled();
    return { bytes, calls, size, encoded };
  };

  it('a quarter swaps the width and the height, and turns about the centre', async () => {
    const { bytes, calls, size, encoded } = await turned('.jpg', 1);
    expect(bytes).toEqual([5]);
    expect(size).toEqual([20, 40]);
    expect(calls).toEqual([
      ['translate', 10, 20],
      ['rotate', Math.PI / 2],
      ['draw', -20, -10],
    ]);
    expect(encoded).toEqual({ type: 'image/jpeg', quality: 0.9 });
  });

  it('half a turn keeps the size, and a PNG stays one', async () => {
    const { size, encoded } = await turned('.png', 2);
    expect(size).toEqual([40, 20]);
    expect(encoded).toEqual({ type: 'image/png' });
  });

  it('refuses a format it cannot write', async () => {
    await expect(turnPicture(new Uint8Array([1]), '.gif', 1)).rejects.toThrow('.gif');
  });
});

describe('bakeOrientation', () => {
  afterEach(() => vi.unstubAllGlobals());

  // Chromium applies the EXIF orientation of a JPEG or a PNG but not of a WebP: the codec decodes the picture without it, and
  // turns it itself.
  it.each(
    (['jpeg', 'png', 'webp'] as const).flatMap((format) =>
      [2, 3, 4, 5, 6, 7, 8].map((orientation) => ({ format, orientation })),
    ),
  )('turns a $format of orientation $orientation as a screen shows it', async (c) => {
    const [W, H] = [40, 20];
    const source = await sharp({
      create: { width: W, height: H, channels: 3, background: { r: 9, g: 9, b: 9 } },
    })
      .withMetadata({ orientation: c.orientation })
      .toFormat(c.format)
      .toBuffer();
    let size: number[] = [];
    let transform: number[] = [];
    let decoded = new Blob();
    class Canvas extends FakeCanvas {
      getContext() {
        size = [this.width, this.height];
        return {
          putImageData: () => undefined,
          setTransform: (...m: number[]) => (transform = m),
          drawImage: () => undefined,
        };
      }
    }
    vi.stubGlobal('requestAnimationFrame', undefined);
    vi.stubGlobal('OffscreenCanvas', Canvas);
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => {
      decoded = blob;
      return { width: W, height: H, close: () => undefined };
    });
    await createBrowserImageCodec().bakeOrientation(new Uint8Array(source), `.${c.format}`);

    const stored = Buffer.from(await decoded.arrayBuffer());
    expect((await sharp(stored).metadata()).orientation).toBeUndefined();
    expect(size).toEqual(c.orientation >= 5 ? [H, W] : [W, H]);
    const [a, b, cc, d, e, f] = transform;
    for (const [x, y] of [
      [0, 0],
      [W - 1, 0],
      [7, H - 1],
    ]) {
      // The transform maps the centre of a pixel to the centre of the pixel it is shown at.
      const at = rawToBrowserCoords(x, y, W, H, c.orientation);
      const [cx, cy] = [x + 0.5, y + 0.5];
      expect([a * cx + cc * cy + e, b * cx + d * cy + f]).toEqual([at.x + 0.5, at.y + 0.5]);
    }
  });
});
