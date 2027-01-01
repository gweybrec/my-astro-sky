import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PhotoOverlay } from '../../src/photo-overlay';

const VIEW = {
  centerX: 0,
  centerY: 0,
  scale: 500,
  rotationDeg: 0,
  width: 800,
  height: 600,
};

// The batch dialog's backdrop, left open behind the manual-identify dialog.
describe('PhotoOverlay manual identify: host backdrop over the map', () => {
  let hostBackdrop: HTMLDivElement;
  let overlay: PhotoOverlay;
  let container: HTMLDivElement;
  let onPick: ((star: any) => void) | null;
  let onPoint: ((ra: number, dec: number) => void) | null;
  const skyMap = {
    enterPickingMode: vi.fn(
      (cb: (star: any) => void, pointCb?: (ra: number, dec: number) => void) => {
        onPick = cb;
        onPoint = pointCb ?? null;
      },
    ),
    exitPickingMode: vi.fn(),
    setOnViewChange: vi.fn(),
  };

  beforeEach(() => {
    onPick = null;
    hostBackdrop = document.createElement('div');
    hostBackdrop.className = 'modal-backdrop';
    document.body.appendChild(hostBackdrop);
    container = document.createElement('div');
    overlay = new PhotoOverlay(container, () => VIEW as any, skyMap as any);
    if (!URL.createObjectURL) (URL as any).createObjectURL = () => 'blob:test';
    if (!URL.revokeObjectURL) (URL as any).revokeObjectURL = () => {};
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  function open() {
    const file = new File(['x'], 'm42.jpg', { type: 'image/jpeg' });
    return overlay.openManualIdentifyModal(file, { hostBackdrop });
  }

  it('hides the host backdrop while a star is picked on the map, then restores it', () => {
    void open();
    const pickBtn = document.querySelector<HTMLButtonElement>(
      '.point-entry .search-row .btn-cancel',
    )!;
    pickBtn.click();
    expect(hostBackdrop.style.display).toBe('none');

    onPick!({ ra: 83.8, dec: -5.4, mag: 1, name: 'Test' });
    expect(hostBackdrop.style.display).toBe('');
  });

  it('restores the host backdrop when map picking is cancelled with Escape', () => {
    void open();
    document.querySelector<HTMLButtonElement>('.point-entry .search-row .btn-cancel')!.click();
    expect(hostBackdrop.style.display).toBe('none');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(hostBackdrop.style.display).toBe('');
  });

  it('Validate waits for three identified points (two cannot tell a mirrored photo)', () => {
    void open();
    const img = document.querySelector<HTMLImageElement>('.modal-photo')!;
    img.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 }) as DOMRect;
    const validate = document.querySelector<HTMLButtonElement>('.btn-confirm')!;
    const identify = (i: number, x: number, y: number) => {
      document
        .querySelector('.modal-photo-container')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }));
      document
        .querySelector<HTMLButtonElement>(
          `.point-entry[data-index="${i}"] .search-row .btn-cancel`,
        )!
        .click();
      onPoint!(80 + i, -5 + i);
    };
    identify(0, 20, 20);
    identify(1, 80, 30);
    expect(validate.disabled).toBe(true);
    identify(2, 50, 80);
    expect(validate.disabled).toBe(false);
  });

  it('shows a window with the point to pick while picking on the map', () => {
    void open();
    document
      .querySelector<HTMLButtonElement>('.point-entry[data-index="1"] .search-row .btn-cancel')!
      .click();
    const bar = document.querySelector('.star-pick-toolbar')!;
    expect(bar).not.toBeNull();
    expect(bar.querySelector('.manual-toolbar-label')!.textContent).toContain('2');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); // leave no pick open
  });

  it("the pick window's Cancel returns to the identify dialog without closing it", async () => {
    let settled = false;
    void open().then(() => (settled = true));
    const identifyBackdrop = document.querySelectorAll<HTMLElement>('.modal-backdrop')[1];
    document.querySelector<HTMLButtonElement>('.point-entry .search-row .btn-cancel')!.click();
    expect(identifyBackdrop.style.display).toBe('none');
    skyMap.exitPickingMode.mockClear();

    document.querySelector<HTMLButtonElement>('.star-pick-toolbar .btn-cancel')!.click();
    await Promise.resolve();
    expect(skyMap.exitPickingMode).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.star-pick-toolbar')).toBeNull();
    expect(identifyBackdrop.style.display).toBe('');
    expect(hostBackdrop.style.display).toBe('');
    expect(identifyBackdrop.isConnected).toBe(true);
    expect(settled).toBe(false);
  });

  it('a click on no star sets the point to that sky position', () => {
    void open();
    // Place point 1 on the photo first (happy-dom has no layout: give the image a size).
    const img = document.querySelector<HTMLImageElement>('.modal-photo')!;
    img.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 }) as DOMRect;
    document
      .querySelector('.modal-photo-container')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 50, clientY: 50 }));
    document.querySelector<HTMLButtonElement>('.point-entry .search-row .btn-cancel')!.click();

    onPoint!(83.82, -5.39);
    expect(document.querySelector('.star-pick-toolbar')).toBeNull();
    const entry = document.querySelector('.point-entry[data-index="0"]')!;
    expect(entry.classList.contains('complete')).toBe(true);
    expect(entry.querySelector('.point-status')!.textContent).toContain('83.82');
  });

  it('picking a star or Escape removes the pick window; Escape after a pick does nothing', () => {
    void open();
    document.querySelector<HTMLButtonElement>('.point-entry .search-row .btn-cancel')!.click();
    onPick!({ ra: 83.8, dec: -5.4, mag: 1, name: 'Test' });
    expect(document.querySelector('.star-pick-toolbar')).toBeNull();

    skyMap.exitPickingMode.mockClear();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(skyMap.exitPickingMode).not.toHaveBeenCalled();

    document.querySelector<HTMLButtonElement>('.point-entry .search-row .btn-cancel')!.click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.querySelector('.star-pick-toolbar')).toBeNull();
  });

  it('hides both dialogs during the free-drag placement; cancelling returns to the identify dialog', async () => {
    let settled = false;
    void open().then(() => (settled = true));
    const identifyBackdrop = document.querySelectorAll<HTMLElement>('.modal-backdrop')[1];
    document.querySelector<HTMLButtonElement>('[data-key="modal.manualButton"]')!.click();
    expect(hostBackdrop.style.display).toBe('none');
    expect(identifyBackdrop.style.display).toBe('none');

    document.querySelector<HTMLButtonElement>('.manual-toolbar-buttons .btn-cancel')!.click();
    await Promise.resolve();
    expect(hostBackdrop.style.display).toBe('');
    expect(identifyBackdrop.style.display).toBe('');
    expect(identifyBackdrop.isConnected).toBe(true);
    expect(settled).toBe(false);
  });

  it('hands the placement back on validate without saving the photo', async () => {
    const result = open();
    document.querySelector<HTMLButtonElement>('[data-key="modal.manualButton"]')!.click();
    const img = container.querySelector<HTMLImageElement>('.manual-placement-img')!;
    Object.defineProperty(img, 'naturalWidth', { value: 1000 });
    Object.defineProperty(img, 'naturalHeight', { value: 800 });
    img.onload!(new Event('load'));
    document.querySelector<HTMLButtonElement>('.manual-toolbar .btn-confirm')!.click();

    const r = await result;
    expect(r.action).toBe('manual-placement');
    if (r.action !== 'manual-placement') return;
    expect(r.correspondences.length).toBeGreaterThanOrEqual(2);
    expect(r.placement.projPerPx).toBeGreaterThan(0);
    expect(document.querySelector('.manual-toolbar')).toBeNull();
    expect(hostBackdrop.style.display).toBe('');
  });
});
