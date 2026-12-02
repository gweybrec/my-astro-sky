import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { stripExtension, getFileDimensions } from '../../src/file-utils';

describe('stripExtension', () => {
  it('removes a simple extension', () => {
    expect(stripExtension('M1_CCD_siril.fit')).toBe('M1_CCD_siril');
  });

  it('removes .jpg extension', () => {
    expect(stripExtension('M31_andromeda.jpg')).toBe('M31_andromeda');
  });

  it('removes .fits extension', () => {
    expect(stripExtension('LDN1235.fits')).toBe('LDN1235');
  });

  it('removes .jpeg extension', () => {
    expect(stripExtension('photo.jpeg')).toBe('photo');
  });

  it('removes .png extension', () => {
    expect(stripExtension('nebula.png')).toBe('nebula');
  });

  it('removes only the last extension when multiple dots are present', () => {
    expect(stripExtension('M1.CCD.siril.fit')).toBe('M1.CCD.siril');
  });

  it('returns the string unchanged when there is no extension', () => {
    expect(stripExtension('myfile')).toBe('myfile');
  });

  it('strips everything when the only dot is the leading one (dotfile)', () => {
    // The regex matches the leading dot as an extension separator, leaving ''
    expect(stripExtension('.hidden')).toBe('');
  });

  it('handles an empty string', () => {
    expect(stripExtension('')).toBe('');
  });
});

describe('getFileDimensions', () => {
  const mockCreateObjectURL = vi.fn().mockReturnValue('blob:mock-url');
  const mockRevokeObjectURL = vi.fn();

  beforeEach(() => {
    vi.spyOn(URL, 'createObjectURL').mockImplementation(mockCreateObjectURL);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(mockRevokeObjectURL);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('resolves with naturalWidth and naturalHeight on successful load', async () => {
    class MockImage {
      naturalWidth = 1920;
      naturalHeight = 1080;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_: string) {
        Promise.resolve().then(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', MockImage);

    const file = new File([''], 'photo.jpg', { type: 'image/jpeg' });
    const result = await getFileDimensions(file);
    expect(result).toEqual({ width: 1920, height: 1080 });
    expect(mockCreateObjectURL).toHaveBeenCalledWith(file);
    expect(mockRevokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
  });

  it('resolves with {width:0, height:0} on load error', async () => {
    class MockImage {
      naturalWidth = 0;
      naturalHeight = 0;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_: string) {
        Promise.resolve().then(() => this.onerror?.());
      }
    }
    vi.stubGlobal('Image', MockImage);

    const file = new File([''], 'broken.jpg', { type: 'image/jpeg' });
    const result = await getFileDimensions(file);
    expect(result).toEqual({ width: 0, height: 0 });
    expect(mockRevokeObjectURL).toHaveBeenCalled();
  });
});

describe('saveBlob', () => {
  afterEach(() => {
    delete (window as { electronAPI?: unknown }).electronAPI;
    vi.restoreAllMocks();
  });

  it('downloads the file and says nothing of where in a browser', async () => {
    const { saveBlob } = await import('../../src/file-utils');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await expect(saveBlob(new Blob(['x']), 'a.zip')).resolves.toBeUndefined();
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('answers the path the desktop app saved it at, or null when its dialog was closed', async () => {
    vi.resetModules();
    let tell: (download: { name: string; path: string | null }) => void = () => {};
    (window as { electronAPI?: unknown }).electronAPI = {
      getLocation: vi.fn(),
      onDownloadDone: (callback: typeof tell) => {
        tell = callback;
      },
    };
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const { saveBlob } = await import('../../src/file-utils');
    const saved = saveBlob(new Blob(['x']), 'sky-export-1.zip');
    const closed = saveBlob(new Blob(['y']), 'sky-export-2.zip');
    tell({ name: 'sky-export-2.zip', path: null });
    tell({ name: 'sky-export-1.zip', path: 'C:\Users\astro\Documents\sky-export-1.zip' });
    await expect(saved).resolves.toBe('C:\Users\astro\Documents\sky-export-1.zip');
    await expect(closed).resolves.toBeNull();
  });
});
