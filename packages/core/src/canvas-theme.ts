/**
 * Canvas theme: every color, font, line width, dash pattern and radius that the
 * sky-map renderer used to hardcode in `ctx.*` calls, centralized as named tokens.
 *
 * Kept separate from {@link SKY_THEME} (which owns the *sky look* — background, stars,
 * glow, grid tint), because DSO marker colors are semantic and were deliberately
 * excluded there. Render code must reference these tokens; no `ctx` call should carry
 * a literal color/font/size. Values are copied verbatim from the old inline literals —
 * changing one here changes it everywhere, which is the point.
 */
import type { DSOType } from './types';

// ── Fonts ────────────────────────────────────────────────────────────────────
export const FONTS = {
  gridLabel: '11px sans-serif',
  constellationName: '12px sans-serif',
  dsoLabel: '9px sans-serif',
  starLabel: '10px sans-serif',
  frameLabel: '11px sans-serif',
  bodyLabel: '10px sans-serif',
} as const;

/**
 * Constellation names: letter-spaced capitals that fade out when zoomed out far enough
 * to pile on top of each other (fully hidden at `hideBelowScale`, fully shown from
 * `showFromScale`, in view-scale units: px per projection unit).
 */
export const CONSTELLATION_NAMES = {
  letterSpacing: '3px',
  hideBelowScale: 200,
  showFromScale: 280,
} as const;

/** Grid line widths (equator drawn heavier than the regular declination circles). */
export const GRID = { lineWidth: 0.8, equatorLineWidth: 1.5 } as const;

// ── DSO markers ──────────────────────────────────────────────────────────────
// Each DSO type draws a distinct marker. `shape` decides whether the body is scaled
// to an ellipse (major/minor axis) or kept circular; the rest is optional fill,
// stroke, a globular-cluster cross, and a planetary-nebula inner ring.

export type MarkerShape = 'ellipse' | 'circle';

export interface GradientFill {
  /** Radial gradient stops [offset 0..1, css color]. */
  stops: Array<[number, string]>;
  /** Gradient outer radius: the major radius `rx` (default) or `max(rx, ry)`. */
  radiusMode?: 'rx' | 'max';
  /** Gradient inner radius as a fraction of `rx` (default 0 = solid centre). */
  innerRatio?: number;
}

export interface DsoMarkerStyle {
  /** `ellipse` applies a `scale(1, ry/rx)` to the body; `circle` draws at `rx`. */
  shape: MarkerShape;
  fill?: GradientFill;
  stroke?: { color: string; lineWidth: number; dash?: number[] };
  /** Globular cluster: a `+` across the body, drawn with the stroke style. */
  cross?: boolean;
  /** Planetary nebula: a second, smaller ring at `ratio * rx`. */
  innerCircle?: { ratio: number; color: string };
}

/** One marker style per DSO type (GxS and Gx share the galaxy look). */
export const DSO_MARKER_STYLES: Record<DSOType, DsoMarkerStyle> = {
  // Spiral / unclassified galaxy: filled ellipse, golden gradient.
  Gx: {
    shape: 'ellipse',
    fill: {
      stops: [
        [0, 'rgba(220, 180, 100, 0.8)'],
        [0.5, 'rgba(180, 140, 70, 0.5)'],
        [1, 'rgba(150, 100, 40, 0)'],
      ],
    },
    stroke: { color: 'rgba(220, 180, 100, 0.6)', lineWidth: 0.8 },
  },
  GxS: {
    shape: 'ellipse',
    fill: {
      stops: [
        [0, 'rgba(220, 180, 100, 0.8)'],
        [0.5, 'rgba(180, 140, 70, 0.5)'],
        [1, 'rgba(150, 100, 40, 0)'],
      ],
    },
    stroke: { color: 'rgba(220, 180, 100, 0.6)', lineWidth: 0.8 },
  },
  // Elliptical galaxy: rounder, bluer-white gradient (gradient spans the larger axis).
  GxE: {
    shape: 'ellipse',
    fill: {
      stops: [
        [0, 'rgba(210, 210, 255, 0.8)'],
        [0.5, 'rgba(160, 160, 220, 0.4)'],
        [1, 'rgba(120, 120, 180, 0)'],
      ],
      radiusMode: 'max',
    },
    stroke: { color: 'rgba(180, 180, 240, 0.5)', lineWidth: 0.8 },
  },
  // Lenticular galaxy (S0): a disk like a spiral's, in a pale warm white between the
  // spiral's gold and the elliptical's blue-white (old stars, no arms).
  GxL: {
    shape: 'ellipse',
    fill: {
      stops: [
        [0, 'rgba(240, 225, 195, 0.8)'],
        [0.5, 'rgba(200, 185, 155, 0.45)'],
        [1, 'rgba(160, 140, 110, 0)'],
      ],
    },
    stroke: { color: 'rgba(230, 215, 185, 0.55)', lineWidth: 0.8 },
  },
  // Irregular galaxy: greenish/teal, amorphous (circular, no rotation).
  GxI: {
    shape: 'circle',
    fill: {
      stops: [
        [0, 'rgba(140, 230, 180, 0.7)'],
        [0.5, 'rgba(100, 180, 140, 0.35)'],
        [1, 'rgba(60, 140, 100, 0)'],
      ],
    },
    stroke: { color: 'rgba(100, 200, 150, 0.5)', lineWidth: 0.8 },
  },
  // Open cluster: dashed circle, warm neutral.
  OC: {
    shape: 'circle',
    stroke: { color: 'rgba(200, 185, 160, 0.6)', lineWidth: 1, dash: [3, 3] },
  },
  // Globular cluster: filled circle with gradient + cross.
  GC: {
    shape: 'circle',
    fill: {
      stops: [
        [0, 'rgba(255, 220, 100, 0.7)'],
        [0.6, 'rgba(220, 160, 60, 0.4)'],
        [1, 'rgba(180, 120, 30, 0)'],
      ],
    },
    stroke: { color: 'rgba(255, 200, 80, 0.6)', lineWidth: 0.7 },
    cross: true,
  },
  // Emission nebula: reddish ellipse gradient.
  EN: {
    shape: 'ellipse',
    fill: {
      stops: [
        [0, 'rgba(255, 80, 80, 0.4)'],
        [0.5, 'rgba(200, 50, 80, 0.2)'],
        [1, 'rgba(180, 30, 60, 0)'],
      ],
    },
    stroke: { color: 'rgba(220, 80, 80, 0.4)', lineWidth: 0.7 },
  },
  // Reflection nebula: cool neutral ellipse.
  RN: {
    shape: 'ellipse',
    fill: {
      stops: [
        [0, 'rgba(100, 115, 140, 0.35)'],
        [0.5, 'rgba(80, 95, 120, 0.15)'],
        [1, 'rgba(60, 75, 100, 0)'],
      ],
    },
    stroke: { color: 'rgba(160, 175, 185, 0.45)', lineWidth: 0.7 },
  },
  // Planetary nebula: double circle, blue-cyan.
  PN: {
    shape: 'circle',
    stroke: { color: 'rgba(80, 200, 220, 0.8)', lineWidth: 1 },
    innerCircle: { ratio: 0.4, color: 'rgba(80, 200, 220, 0.5)' },
  },
  // Protoplanetary nebula: the planetary nebula's double circle, in warm amber-pink (mostly scattered starlight).
  PPN: {
    shape: 'circle',
    stroke: { color: 'rgba(235, 150, 120, 0.8)', lineWidth: 1 },
    innerCircle: { ratio: 0.4, color: 'rgba(235, 150, 120, 0.5)' },
  },
  // Supernova remnant: green-teal ellipse, hollow centre (inner-radius gradient).
  SNR: {
    shape: 'ellipse',
    fill: {
      stops: [
        [0, 'rgba(80, 200, 150, 0)'],
        [0.7, 'rgba(80, 200, 150, 0.2)'],
        [1, 'rgba(60, 180, 120, 0.5)'],
      ],
      innerRatio: 0.6,
    },
    stroke: { color: 'rgba(80, 200, 150, 0.5)', lineWidth: 0.8 },
  },
  // Dark nebula: simple dark outline ellipse.
  DN: {
    shape: 'ellipse',
    stroke: { color: 'rgba(120, 120, 140, 0.5)', lineWidth: 0.7 },
  },
  // Unknown: simple circle outline.
  '?': {
    shape: 'circle',
    stroke: { color: 'rgba(160, 160, 160, 0.4)', lineWidth: 0.7 },
  },
  // Multiple star: synthetic recommender-only target, never drawn on the map — this
  // entry exists solely to satisfy the exhaustive Record<DSOType, …>.
  MS: {
    shape: 'circle',
    stroke: { color: 'rgba(160, 160, 160, 0.4)', lineWidth: 0.7 },
  },
  // Unrelated pair of stars that is itself a real catalogued DSO (e.g. M40): a stellar
  // point, not an extended object, so a plain pale circle rather than a nebula/galaxy gradient.
  PS: {
    shape: 'circle',
    fill: { stops: [[0, 'rgba(230, 220, 200, 0.5)']] },
    stroke: { color: 'rgba(230, 220, 200, 0.6)', lineWidth: 0.7 },
  },
};

/** DSO label text color per type. Galaxy subtypes (GxS/GxE/GxL/GxI) intentionally fall
 * back to {@link DEFAULT_DSO_LABEL_COLOR} — matching the original `TYPE_COLORS` map. */
export const DSO_LABEL_COLORS: Partial<Record<DSOType, string>> = {
  Gx: 'rgba(220, 180, 100, 0.8)',
  OC: 'rgba(200, 185, 160, 0.8)',
  GC: 'rgba(255, 200, 80, 0.8)',
  EN: 'rgba(220, 100, 100, 0.8)',
  RN: 'rgba(160, 175, 185, 0.75)',
  PN: 'rgba(80, 200, 220, 0.9)',
  PPN: 'rgba(235, 150, 120, 0.9)',
  SNR: 'rgba(80, 200, 150, 0.8)',
  DN: 'rgba(120, 120, 140, 0.6)',
  PS: 'rgba(230, 220, 200, 0.8)',
  '?': 'rgba(160, 160, 160, 0.6)',
};
export const DEFAULT_DSO_LABEL_COLOR = 'rgba(160, 160, 160, 0.7)';

// ── Highlights & misc sky overlays ───────────────────────────────────────────
/** The selection colour (#00FFFF), the only one: every selection mark takes it from here, at its own opacity. */
const SELECTION_RGB = '0, 255, 255';

/** The selection colour at an opacity (0 to 1). */
export function selectionColor(alpha: number): string {
  return `rgba(${SELECTION_RGB}, ${alpha})`;
}

/**
 * The selection ring around the selected DSO or star, the one style for it on the desktop and the phone, over a photo
 * or the sky (`renderSelectionRing`, above the photo layer), with a glow; `minAxisPx` keeps a tiny DSO's ring visible.
 */
export const SELECTION_RING = {
  color: selectionColor(0.9),
  glow: selectionColor(0.55),
  glowBlur: 6,
  lineWidth: 2,
  gapPx: 4,
  minAxisPx: 7,
} as const;

/**
 * The selected object's path across the local-sky dome (see sky-trajectory.ts).
 * Deliberately in the selection colour, as the ring above, so the ring and the arc
 * read as one object. Drawn over the photo layer, so the line and the marker labels
 * carry a dark halo to stay legible against a bright astrophoto.
 */
export const TRAJECTORY = {
  color: SELECTION_RING.color,
  lineWidth: 2,
  dash: [2, 6] as number[],
  halo: 'rgba(0, 0, 0, 0.85)',
  haloBlur: 4,
  markerRadius: 3,
  markerFill: selectionColor(0.95),
  markerEdge: 'rgba(0, 0, 0, 0.8)',
  labelColor: 'rgba(190, 255, 255, 0.95)',
  labelFont: 'bold 11px sans-serif',
} as const;

/** Astrophoto outline + its edge label (same accent orange, softer stroke). */
export const PHOTO_OUTLINE = {
  stroke: 'rgba(192, 120, 48, 0.55)',
  label: 'rgba(192, 120, 48, 0.85)',
  lineWidth: 1.5,
  dash: [6, 4] as number[],
} as const;

/** The outline of a photo of a visited sky (someone else's): a cool blue, told at a glance from the user's own. */
export const VISIT_OUTLINE = {
  stroke: 'rgba(96, 165, 220, 0.6)',
  label: 'rgba(96, 165, 220, 0.9)',
} as const;

/** The border ring around the visible hemisphere disc. */
export const BORDER_RING = { color: 'rgba(200, 185, 168, 0.3)', lineWidth: 1.5 } as const;

/** The horizon curve drawn in date mode when an observer location is set. */
export const HORIZON_LINE = { lineWidth: 1.5 } as const;

/**
 * The terrain (mountain) horizon silhouette + fill, drawn in date mode when the
 * user has computed/imported a horizon profile. A warm earthy stroke over a
 * translucent fill so the blocked band reads as "ground" without fully hiding
 * stars near the skyline. Canvas draw constants (not CSS), like BORDER_RING.
 */
export const MOUNTAIN_HORIZON = {
  lineWidth: 1.5,
  // Terrain rendered as solid shaded masses (no outline lines): each distance shell
  // is filled with a tone lerped near→far along this ramp, back-to-front, so near
  // terrain is dark/warm and distant ranges fade to a muted hazy blue-grey — smooth
  // atmospheric depth. `formShadow` darkens each mass toward its base (the alt=0
  // rim) for a bit of body. `fill`/`stroke` are the single-silhouette fallback for
  // profiles with no `layers` (imported/manual) and the stereo view.
  groundNear: 'rgb(24, 20, 17)',
  groundFar: 'rgb(58, 64, 78)',
  formShadow: 'rgba(0, 0, 0, 0.28)',
  stroke: 'rgba(150, 110, 74, 0.95)',
  fill: 'rgba(30, 24, 19, 0.92)',
} as const;

/**
 * Cardinal-point labels (N/E/S/W) drawn in red at the horizon in date mode, to
 * orient the local-sky view and check the terrain horizon against reality.
 * `altDeg` lifts the labels just off the rim so they aren't clipped by the disc.
 */
export const CARDINAL_POINTS = {
  color: '#ff4d4d',
  font: 'bold 15px sans-serif',
  altDeg: 2,
} as const;

/**
 * Small, subtle marker dots on named summits along the terrain skyline — a muted
 * warm dot with a thin dark edge, sized so it doesn't dominate the ridge. Hover
 * shows the peak's name + height (no always-on labels — this is a sky app).
 */
// Summits are drawn as a small upward **triangle** (a peak mark), not a dot — a
// round dot reads as a star. Tinted from the terrain shade at the summit's distance
// (see drawSummitDots), lightened toward `tintTo` by `tintAmount` so it matches the
// mass it sits on while staying legible; a thin dark edge defines it on any tone.
// `fill` is the fallback when a profile has no layers.
export const SUMMIT_DOT = {
  halfWidth: 3.4, // base half-width (px)
  riseUp: 3.8, // apex above the summit point (px)
  dropDown: 2.2, // base below the summit point (px)
  tintTo: 'rgb(236, 232, 226)',
  tintAmount: 0.42,
  fill: 'rgba(180, 140, 100, 0.9)',
  edge: 'rgba(12, 9, 6, 0.85)',
  edgeWidth: 1,
} as const;

/** Circular background disc + radius for a mosaic tile's delete/add button. */
export const TILE_BUTTON = { bg: 'rgba(15, 15, 18, 0.78)', radius: 11 } as const;

/** Radius of a tile's delete/add button. */
export const TILE_TRASH_R = TILE_BUTTON.radius;

// ── FOV frame UI ─────────────────────────────────────────────────────────────
// Frames prefer live CSS variables (--fov-frame-stroke, --accent-color, …); these
// are the fallbacks + the structural sizes/dashes for handles and overlays.
export const FRAME = {
  strokeFallback: 'rgba(220,60,60,0.85)',
  labelFallback: 'rgba(220,90,90,0.9)',
  dangerFallback: '#cc7777',
  lineWidth: 1.5,
  lineWidthActive: 2,
  dashOutline: [8, 4] as number[],
  dashDraft: [6, 4] as number[],
  handleRadius: 5,
  moveDotRadius: 4,
  cornerHalf: 3,
  rotateNeedleLen: 24,
  pinSize: 16,
  snapDotRadius: 5,
  /** Elastic snap line: width = base + tension*add; alpha = 0.5 + 0.5*tension. */
  elasticWidthBase: 1.5,
  elasticWidthTension: 1.5,
  /** Hide the frame's name label when its longest edge is shorter than this (px). */
  labelMinEdgePx: 48,
} as const;

/** The maps of a catalogue in the statistics: every object of it as a mark, the photographed ones lit. */
export const CATALOG_SKY = {
  background: '#070b12',
  ovalFill: 'rgba(14, 26, 48, 0.55)',
  ovalStroke: 'rgba(120, 150, 200, 0.55)',
  milkyWay: 'rgba(150, 175, 215, 0.07)',
  line: 'rgba(111, 148, 207, 0.32)',
  star: 'rgba(233, 240, 251, 0.75)',
  missing: 'rgba(159, 179, 207, 0.5)',
  missingOutline: 'rgba(139, 157, 184, 0.75)',
  missingRing: 'rgba(176, 194, 220, 0.9)',
  photographed: '#8cc0ff',
  photographedHalo: 'rgba(27, 79, 156, 0.55)',
  photographedFill: 'rgba(110, 175, 255, 0.42)',
  photographedOutline: '#9ccaff',
  selected: '#ffffff',
  constellationName: '#7f9cc9',
  missingLabel: '#9aabc4',
  photographedLabel: '#cfe4ff',
  constellationFont: '11px Outfit, sans-serif',
  missingFont: '12px Outfit, sans-serif',
  photographedFont: '500 13px Outfit, sans-serif',
} as const;
