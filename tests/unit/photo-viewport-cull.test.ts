import { describe, it, expect } from 'vitest';
import { PhotoOverlay } from '../../src/photo-overlay';
import { getProjectionGeneration } from '@myastrosky/core/projection';

// The viewport cull only trusts a cached projCentroid when its projGen matches the
// current projection generation (a hemisphere/mode/center switch remaps every point,
// so a stale centroid must not be trusted). applyTransform always stamps both together;
// these tests seed the cache by hand, so they must stamp projGen to match.
const CURRENT_GEN = () => getProjectionGeneration();

// Minimal Photo with no correspondences (applyTransform exits early — no side-effects
// beyond what updateTransforms itself does, which is exactly what we want to test).
function makePhoto(id: string) {
  return {
    id,
    filename: `${id}.jpg`,
    originalName: `photo-${id}`,
    width: 800,
    height: 600,
    correspondences: [],
    labels: [],
  } as any;
}

// A 1400×900 canvas looking straight at the NCP (projection center = 0,0).
// toCanvas(px, py, VIEW) = { x: 700 + px*500, y: 450 - py*500 }
const BASE_VIEW = {
  centerX: 0,
  centerY: 0,
  scale: 500,
  rotationDeg: 0,
  width: 1400,
  height: 900,
};

function makeOverlay(getView: () => any) {
  return new PhotoOverlay(document.createElement('div'), getView);
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('PhotoOverlay viewport culling — updateTransforms()', () => {
  it('does not cull when projCentroid has not been computed yet (null)', () => {
    const overlay = makeOverlay(() => BASE_VIEW);
    overlay.loadPhotos([makePhoto('a')]);
    const [placed] = overlay.getPlacedPhotos();

    expect(placed.projCentroid).toBeNull();
    overlay.updateTransforms();

    expect(placed.viewportCulled).toBe(false);
    expect(placed.imgEl.style.display).not.toBe('none');
  });

  it('does not cull a photo whose centroid projects to the canvas centre', () => {
    const overlay = makeOverlay(() => BASE_VIEW);
    overlay.loadPhotos([makePhoto('b')]);
    const [placed] = overlay.getPlacedPhotos();

    // canvasX = 700 + 0*500 = 700, canvasY = 450 — dead centre
    placed.projCentroid = { x: 0, y: 0 };
    placed.projHalfDiag = 0.1;
    placed.projGen = CURRENT_GEN();
    overlay.updateTransforms();

    expect(placed.viewportCulled).toBe(false);
    expect(placed.imgEl.style.display).not.toBe('none');
  });

  it('culls a photo whose centroid is far off-screen to the right', () => {
    const overlay = makeOverlay(() => BASE_VIEW);
    overlay.loadPhotos([makePhoto('c')]);
    const [placed] = overlay.getPlacedPhotos();

    // canvasX = 700 + 5*500 = 3200; margin = 0.1*500 + 20 = 70; 3200-70=3130 > 1400 → cull
    placed.projCentroid = { x: 5, y: 0 };
    placed.projHalfDiag = 0.1;
    placed.projGen = CURRENT_GEN();
    overlay.updateTransforms();

    expect(placed.viewportCulled).toBe(true);
    expect(placed.imgEl.style.display).toBe('none');
  });

  it('culls a photo whose centroid is far off-screen to the left', () => {
    const overlay = makeOverlay(() => BASE_VIEW);
    overlay.loadPhotos([makePhoto('d')]);
    const [placed] = overlay.getPlacedPhotos();

    // canvasX = 700 - 5*500 = -1800; margin=70; -1800+70=-1730 < 0 → cull
    placed.projCentroid = { x: -5, y: 0 };
    placed.projHalfDiag = 0.1;
    placed.projGen = CURRENT_GEN();
    overlay.updateTransforms();

    expect(placed.viewportCulled).toBe(true);
    expect(placed.imgEl.style.display).toBe('none');
  });

  it('culls a photo whose centroid is far above the canvas', () => {
    const overlay = makeOverlay(() => BASE_VIEW);
    overlay.loadPhotos([makePhoto('e')]);
    const [placed] = overlay.getPlacedPhotos();

    // canvasY = 450 - 5*500 = -2050; margin=70; -2050+70=-1980 < 0 → cull
    placed.projCentroid = { x: 0, y: 5 };
    placed.projHalfDiag = 0.1;
    placed.projGen = CURRENT_GEN();
    overlay.updateTransforms();

    expect(placed.viewportCulled).toBe(true);
    expect(placed.imgEl.style.display).toBe('none');
  });

  it('culls a photo whose centroid is far below the canvas', () => {
    const overlay = makeOverlay(() => BASE_VIEW);
    overlay.loadPhotos([makePhoto('f')]);
    const [placed] = overlay.getPlacedPhotos();

    // canvasY = 450 + 5*500 = 3000 (py negative → y increases); margin=70; 3000-70=2930 > 900 → cull
    placed.projCentroid = { x: 0, y: -5 };
    placed.projHalfDiag = 0.1;
    placed.projGen = CURRENT_GEN();
    overlay.updateTransforms();

    expect(placed.viewportCulled).toBe(true);
    expect(placed.imgEl.style.display).toBe('none');
  });

  it('does NOT cull when projHalfDiag is large enough to reach the screen', () => {
    const overlay = makeOverlay(() => BASE_VIEW);
    overlay.loadPhotos([makePhoto('g')]);
    const [placed] = overlay.getPlacedPhotos();

    // canvasX = 700 + 1.5*500 = 1450 (just off right edge)
    // margin = 0.5*500 + 20 = 270; cull condition: 1450 - 270 = 1180 > 1400? No → NOT culled
    placed.projCentroid = { x: 1.5, y: 0 };
    placed.projHalfDiag = 0.5;
    placed.projGen = CURRENT_GEN();
    overlay.updateTransforms();

    expect(placed.viewportCulled).toBe(false);
  });

  it('culls a photo whose whole footprint is past the edge, however close', () => {
    const overlay = makeOverlay(() => BASE_VIEW);
    overlay.loadPhotos([makePhoto('g2')]);
    const [placed] = overlay.getPlacedPhotos();

    // canvasX = 700 + 2.4*500 = 1900; its nearest edge at 1900 - 0.5*500 = 1650, past 1400 + 20 → cull
    placed.projCentroid = { x: 2.4, y: 0 };
    placed.projHalfDiag = 0.5;
    placed.projGen = CURRENT_GEN();
    overlay.updateTransforms();

    expect(placed.viewportCulled).toBe(true);
  });

  it('un-culls when the view pans to bring the photo back on screen', () => {
    let view = { ...BASE_VIEW };
    const overlay = makeOverlay(() => view);
    overlay.loadPhotos([makePhoto('h')]);
    const [placed] = overlay.getPlacedPhotos();

    placed.projCentroid = { x: 5, y: 0 };
    placed.projHalfDiag = 0.1;
    placed.projGen = CURRENT_GEN();

    // First pass: centroid is off-screen → culled
    overlay.updateTransforms();
    expect(placed.viewportCulled).toBe(true);

    // Pan view so that projection centroid x=5 is now near canvas centre
    view = { ...BASE_VIEW, centerX: 5 };
    overlay.updateTransforms();
    expect(placed.viewportCulled).toBe(false);
  });

  it('hidden (visible=false) photos are never processed by the cull check', () => {
    const overlay = makeOverlay(() => BASE_VIEW);
    overlay.loadPhotos([makePhoto('i')]);
    const [placed] = overlay.getPlacedPhotos();

    placed.projCentroid = { x: 0, y: 0 };
    placed.projHalfDiag = 0.1;
    placed.visible = false;

    overlay.updateTransforms();

    // The loop skips non-visible photos entirely — viewportCulled stays at its initial value
    expect(placed.viewportCulled).toBe(false);
  });
});
