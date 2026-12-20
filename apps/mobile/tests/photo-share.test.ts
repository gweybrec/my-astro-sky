import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const saveFile = vi.fn((_name: string, _blob: Blob) => Promise.resolve());
const turnPicture = vi.fn();
const stripGps = vi.fn((bytes: Uint8Array) => bytes);
vi.mock('../src/platform-device', () => ({
  saveFile: (name: string, blob: Blob) => saveFile(name, blob),
}));
vi.mock('@myastrosky/app-state/api', () => ({
  photoFileUrl: (name: string) => `/uploads/${name}`,
}));
vi.mock('@myastrosky/backend-local/browser-image-codec', () => ({
  turnPicture: (...a: unknown[]) => turnPicture(...a),
}));
vi.mock('@myastrosky/core/strip-gps', () => ({ stripGps: (b: Uint8Array) => stripGps(b) }));

import { sharedPhotoName, sharePhoto } from '../src/photo-share';

const name = (originalName: string, filename = 'id1.jpg') =>
  sharedPhotoName({ originalName, filename });
const photo = { originalName: 'M31.png', filename: 'id1.png' };
const shared = async () => {
  const [fileName, blob] = saveFile.mock.calls[0];
  return { fileName, type: blob.type, bytes: [...new Uint8Array(await blob.arrayBuffer())] };
};

describe("a shared photo's file name", () => {
  it("is the gallery's, with the stored picture's extension", () => {
    expect(name('M31_stack.jpg')).toBe('M31_stack.jpg');
    expect(name('M31_stack.FITS')).toBe('M31_stack.jpg');
    expect(name('M31.tif', 'id1.PNG')).toBe('M31.png');
    expect(name('Cygnus_2025-08-23')).toBe('Cygnus_2025-08-23.jpg');
  });

  it('keeps a dot that starts no extension, and accents', () => {
    expect(name('M31 2.5h')).toBe('M31 2.5h.jpg');
    expect(name('Nébuleuse.jpg')).toBe('Nébuleuse.jpg');
  });

  it('replaces what a file name, or Android’s search of its type, cannot take', () => {
    expect(name("Galaxie d'Andromède: L/R*.jpg")).toBe('Galaxie d-Andromède- L-R.jpg');
    expect(name('../../x.jpg')).toBe('x.jpg');
    expect(name('???.jpg')).toBe('photo.jpg');
    expect(name('é'.repeat(255)).length).toBe(84);
  });
});

describe('sharing a photo', () => {
  beforeEach(() => {
    saveFile.mockClear();
    turnPicture.mockReset().mockResolvedValue(new Uint8Array([9, 8]));
    stripGps.mockReset().mockImplementation((b) => b);
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } }),
      ),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('hands over the stored file as it is', async () => {
    await sharePhoto(photo);
    expect(fetch).toHaveBeenCalledWith('/uploads/id1.png');
    expect(turnPicture).not.toHaveBeenCalled();
    expect(await shared()).toEqual({ fileName: 'M31.png', type: 'image/png', bytes: [1, 2, 3] });
  });

  it('turns the picture as the user turned the photo', async () => {
    await sharePhoto({ ...photo, quarterTurns: 3 });
    expect(turnPicture).toHaveBeenCalledWith(new Uint8Array([1, 2, 3]), '.png', 3);
    expect((await shared()).bytes).toEqual([9, 8]);
  });

  it('takes the position out of the picture', async () => {
    stripGps.mockReturnValue(new Uint8Array([7]));
    await sharePhoto(photo);
    expect((await shared()).bytes).toEqual([7]);
  });

  it('shares nothing when the picture cannot be read', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 404 })),
    );
    await expect(sharePhoto(photo)).rejects.toThrow('404');
    expect(saveFile).not.toHaveBeenCalled();
  });
});
