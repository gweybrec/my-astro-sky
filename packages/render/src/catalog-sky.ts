/**
 * The sky of one catalogue, for the statistics: a small oval of the whole sky (`drawSkyOval`) and a map to move and
 * zoom (`CatalogSkyMap`). Every object of the catalogue is a mark, lit once photographed. The map keeps its own view
 * and its own stereographic projection around the pole of the user's hemisphere, so it never touches the sky map's.
 *
 * Cost of a frame of the map: one pass over the catalogue's objects (NGC, the largest: 7 329), over the constellation
 * lines (about 700 segments) and over the naked-eye stars down to magnitude 5 (about 1 600), and a placement of at most
 * `MAX_LABELS` labels. A frame is drawn only when something changed.
 */
import type { CatalogEntry } from '@myastrosky/core/catalog/dso-registry';
import {
  getConstellationInfos,
  getConstellationLines,
  getStars,
} from '@myastrosky/core/catalog/star-registry';
import { formatCatalogId } from '@myastrosky/core/dso-label';
import { getHemisphere } from '@myastrosky/core/projection';
import { CATALOG_SKY as C } from '@myastrosky/core/canvas-theme';

const RAD = Math.PI / 180;

// ── The oval ─────────────────────────────────────────────────────────────────────────────────────

/**
 * The Mollweide projection (equal areas) with RA 0h in the middle and RA growing to the left, as in the sky: `x` in
 * [-1, 1] and `y` in [-1, 1], up.
 */
export function mollweide(raDeg: number, decDeg: number): { x: number; y: number } {
  const lat = decDeg * RAD;
  let lon = ((raDeg % 360) + 360) % 360;
  if (lon > 180) lon -= 360;
  let theta = lat;
  if (Math.abs(decDeg) < 89.9) {
    // Newton's method on 2θ + sin 2θ = π sin(lat).
    for (let i = 0; i < 6; i++)
      theta -=
        (2 * theta + Math.sin(2 * theta) - Math.PI * Math.sin(lat)) / (2 + 2 * Math.cos(2 * theta));
  }
  return { x: (-lon / 180) * Math.cos(theta), y: Math.sin(theta) };
}

/** RA/Dec of a point of the galactic equator, at galactic longitude `l`. */
export function galacticEquator(lDeg: number): { ra: number; dec: number } {
  const a = (lDeg - 122.932) * RAD;
  const poleDec = 27.128 * RAD;
  const dec = Math.asin(Math.cos(poleDec) * Math.cos(a));
  const ra = Math.atan2(-Math.sin(a), -Math.sin(poleDec) * Math.cos(a)) / RAD + 192.859;
  return { ra: ((ra % 360) + 360) % 360, dec: dec / RAD };
}

/** Fits the canvas's drawing buffer to its size on screen; its size in CSS px, or null while it has none. */
function fitCanvas(canvas: HTMLCanvasElement): { w: number; h: number; dpr: number } | null {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return null;
  const dpr = window.devicePixelRatio || 1;
  const bw = Math.round(w * dpr);
  const bh = Math.round(h * dpr);
  if (canvas.width !== bw) canvas.width = bw;
  if (canvas.height !== bh) canvas.height = bh;
  return { w, h, dpr };
}

/** Draws the whole sky as an oval filling the canvas, with the Milky Way's band and the catalogue's objects. */
export function drawSkyOval(canvas: HTMLCanvasElement, entries: readonly CatalogEntry[]): void {
  const size = fitCanvas(canvas);
  const ctx = canvas.getContext('2d');
  if (!size || !ctx) return;
  const { w, h, dpr } = size;
  const rx = w / 2 - 1;
  const ry = h / 2 - 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(w / 2, h / 2, rx, ry, 0, 0, 2 * Math.PI);
  ctx.fillStyle = C.ovalFill;
  ctx.fill();
  ctx.clip();
  // The Milky Way: three strokes of its middle line, one on the other, so it is brighter in the middle.
  ctx.strokeStyle = C.milkyWay;
  ctx.lineJoin = 'round';
  for (const share of [0.22, 0.15, 0.08]) {
    ctx.lineWidth = h * share;
    ctx.beginPath();
    let last: number | null = null;
    for (let l = 0; l <= 360; l += 3) {
      const g = galacticEquator(l);
      const p = mollweide(g.ra, g.dec);
      const x = w / 2 + p.x * rx;
      const y = h / 2 - p.y * ry;
      // The band leaves the oval on one side and comes back on the other.
      if (last === null || Math.abs(x - last) > rx) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      last = x;
    }
    ctx.stroke();
  }
  const dot = Math.max(1, w / 260);
  const marks = (photographed: boolean, radius: number, colour: string) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    for (const e of entries) {
      if (e.photographed !== photographed) continue;
      const p = mollweide(e.dso.ra, e.dso.dec);
      const x = w / 2 + p.x * rx;
      const y = h / 2 - p.y * ry;
      ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, 2 * Math.PI);
    }
    ctx.fill();
  };
  // A small catalogue has room for larger marks.
  marks(false, entries.length > 1500 ? dot * 0.45 : dot * 0.8, C.missing);
  marks(true, dot * (entries.length > 1500 ? 1.35 : 1.7), C.photographed);
  ctx.restore();
  ctx.beginPath();
  ctx.ellipse(w / 2, h / 2, rx, ry, 0, 0, 2 * Math.PI);
  ctx.strokeStyle = C.ovalStroke;
  ctx.lineWidth = 1;
  ctx.stroke();
}

// ── The map ──────────────────────────────────────────────────────────────────────────────────────

/** How far the view zooms in, in px per projection unit (1° is about 140 px at the pole). */
const MAX_SCALE = 16000;
/** The radius of the sky shown when the map opens, and the farthest the view may go, in projection units. */
const OPEN_RADIUS = 1.75;
const FAR_RADIUS = 5;
/** The scale from which objects have their name, beside the constellations' names. */
const LABEL_SCALE = 250;
/** The scale from which objects are drawn with their size, and constellation names go. */
const DETAIL_SCALE = 900;
/** A catalogue of more objects than this keeps small dots, without names, for the missing ones up to `DETAIL_SCALE`. */
const CROWDED = 1500;
const OBJECT_SCALE = 2600;
const MAX_LABELS = 120;
const STAR_MAX_MAG = 5;
/** A finger or a pointer that moved no further than this is a tap, and picks a mark no further than `PICK_PX`. */
const TAP_SLOP_PX = 8;
const PICK_PX = 24;
const WHEEL_ZOOM = 0.0016;

/** One object of the map, placed once. */
interface Mark {
  entry: CatalogEntry;
  x: number;
  y: number;
}

export interface CatalogSkyOptions {
  /** A tap: the object under it, or null on an empty place. */
  onPick(entry: CatalogEntry | null): void;
}

export class CatalogSkyMap {
  private marks: Mark[] = [];
  private lines: { x: number; y: number }[][] = [];
  private stars: { x: number; y: number; r: number }[] = [];
  private names: { text: string; x: number; y: number }[] = [];
  private scale = 0;
  private cx = 0;
  private cy = 0;
  private selected: string | null = null;
  private frame = 0;
  private readonly observer: ResizeObserver | null;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private moved = false;
  private readonly south = getHemisphere() === 'south';

  private readonly canvas: HTMLCanvasElement;
  private readonly options: CatalogSkyOptions;

  constructor(canvas: HTMLCanvasElement, options: CatalogSkyOptions) {
    this.canvas = canvas;
    this.options = options;
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.observer =
      typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.render()) : null;
    this.observer?.observe(canvas);
    // The names are measured in the app's font: drawn again once it is loaded.
    void document.fonts?.ready.then(() => this.render());
  }

  destroy(): void {
    this.observer?.disconnect();
    if (this.frame) cancelAnimationFrame(this.frame);
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.onDown);
    c.removeEventListener('pointermove', this.onMove);
    c.removeEventListener('pointerup', this.onUp);
    c.removeEventListener('pointercancel', this.onUp);
    c.removeEventListener('wheel', this.onWheel);
  }

  /** The objects shown. The constellations' names follow: those with photographed objects come first. */
  setEntries(entries: readonly CatalogEntry[]): void {
    this.marks = entries.map((entry) => ({ entry, ...this.place(entry.dso.ra, entry.dso.dec) }));
    // The best objects first: they take their label first.
    this.marks.sort(
      (a, b) =>
        Number(b.entry.photographed) - Number(a.entry.photographed) ||
        (b.entry.dso.rating ?? 0) - (a.entry.dso.rating ?? 0) ||
        (a.entry.dso.mag ?? 99) - (b.entry.dso.mag ?? 99),
    );
    const weight = new Map<string, number>();
    for (const { dso, photographed } of entries)
      if (dso.constellation)
        weight.set(
          dso.constellation,
          (weight.get(dso.constellation) ?? 0) + (photographed ? 1000 : 1),
        );
    this.names = getConstellationInfos()
      .filter((c) => weight.has(c.id))
      .sort((a, b) => weight.get(b.id)! - weight.get(a.id)!)
      .map((c) => ({ text: c.displayName, ...this.place(c.ra, c.dec) }));
    this.lines = getConstellationLines().flatMap((line) =>
      line.segments.map((s) => s.map(([ra, dec]) => this.place(ra, dec))),
    );
    this.stars = [];
    for (const s of getStars()) {
      if (s.mag > STAR_MAX_MAG) break;
      this.stars.push({ ...this.place(s.ra, s.dec), r: Math.max(0.4, 1.7 - s.mag * 0.28) });
    }
    this.render();
  }

  /** Rings an object, or none. */
  select(dsoId: string | null): void {
    this.selected = dsoId;
    this.render();
  }

  /** Brings an object to the middle, near enough to see its size and its name. */
  goTo(dsoId: string): void {
    const mark = this.marks.find((m) => m.entry.dso.id === dsoId);
    if (!mark) return;
    this.cx = mark.x;
    this.cy = mark.y;
    this.scale = Math.max(this.scale, OBJECT_SCALE);
    this.select(dsoId);
  }

  /** The whole catalogue again. */
  reset(): void {
    this.scale = 0;
    this.cx = 0;
    this.cy = 0;
    this.render();
  }

  render(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  /** Stereographic, the pole at the origin, y up; the sky map's own layout at rest. */
  private place(ra: number, dec: number): { x: number; y: number } {
    const r = Math.tan(((90 - (this.south ? -dec : dec)) / 2) * RAD);
    return { x: r * Math.sin(ra * RAD), y: r * Math.cos(ra * RAD) };
  }

  private toScreen(p: { x: number; y: number }, w: number, h: number): [number, number] {
    return [w / 2 + (p.x - this.cx) * this.scale, h / 2 - (p.y - this.cy) * this.scale];
  }

  private zoomAt(factor: number, sx: number, sy: number): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const min = Math.min(w, h) / 2 / FAR_RADIUS;
    const next = Math.min(MAX_SCALE, Math.max(min, this.scale * factor));
    // The place under the fingers stays under them.
    this.cx += (sx - w / 2) * (1 / this.scale - 1 / next);
    this.cy -= (sy - h / 2) * (1 / this.scale - 1 / next);
    this.scale = next;
    this.keepInSky();
  }

  private keepInSky(): void {
    const r = Math.hypot(this.cx, this.cy);
    if (r > FAR_RADIUS) {
      this.cx *= FAR_RADIUS / r;
      this.cy *= FAR_RADIUS / r;
    }
  }

  private readonly at = (e: PointerEvent | WheelEvent) => {
    const box = this.canvas.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };

  private readonly onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.canvas.setPointerCapture?.(e.pointerId);
    if (this.pointers.size === 0) this.moved = false;
    else this.moved = true;
    this.pointers.set(e.pointerId, this.at(e));
  };

  private readonly onMove = (e: PointerEvent) => {
    const before = this.pointers.get(e.pointerId);
    if (!before) return;
    const now = this.at(e);
    const others = [...this.pointers].filter(([id]) => id !== e.pointerId);
    if (others.length === 0) {
      if (!this.moved && Math.hypot(now.x - before.x, now.y - before.y) < TAP_SLOP_PX) return;
      this.moved = true;
      this.cx -= (now.x - before.x) / this.scale;
      this.cy += (now.y - before.y) / this.scale;
      this.keepInSky();
    } else {
      const other = others[0][1];
      const was = Math.hypot(before.x - other.x, before.y - other.y);
      const is = Math.hypot(now.x - other.x, now.y - other.y);
      this.cx -= (now.x - before.x) / 2 / this.scale;
      this.cy += (now.y - before.y) / 2 / this.scale;
      if (was > 0 && is > 0) this.zoomAt(is / was, (now.x + other.x) / 2, (now.y + other.y) / 2);
    }
    this.pointers.set(e.pointerId, now);
    this.render();
  };

  private readonly onUp = (e: PointerEvent) => {
    if (!this.pointers.delete(e.pointerId)) return;
    if (this.moved || this.pointers.size > 0 || e.type === 'pointercancel') return;
    const p = this.at(e);
    this.options.onPick(this.pick(p.x, p.y));
  };

  private readonly onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const p = this.at(e);
    this.zoomAt(Math.exp(-e.deltaY * WHEEL_ZOOM), p.x, p.y);
    this.render();
  };

  /** The object nearest to a point, inside its drawn shape or close to it. */
  pick(sx: number, sy: number): CatalogEntry | null {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    let best: CatalogEntry | null = null;
    let bestDistance = Infinity;
    for (const m of this.marks) {
      const [x, y] = this.toScreen(m, w, h);
      const d = Math.hypot(x - sx, y - sy) - (m.entry.photographed ? 3 : 0);
      const reach = Math.max(PICK_PX, this.scale >= DETAIL_SCALE ? this.size(m)[0] : 0);
      if (d <= reach && d < bestDistance) {
        best = m.entry;
        bestDistance = d;
      }
    }
    return best;
  }

  /** The half axes an object is drawn with, in px: its size in the sky, at least the size of a mark. */
  private size(m: Mark): [number, number] {
    // Px per arcminute there: the projection's own scale grows away from the pole.
    const k = (this.scale * 0.5 * (1 + m.x * m.x + m.y * m.y) * RAD) / 60;
    const least =
      Math.min(1, this.scale / DETAIL_SCALE / 2 + 0.2) * (m.entry.photographed ? 7 : 4.5);
    const { majAxis, minAxis } = m.entry.dso;
    const rx = Math.max(least, ((majAxis ?? 0) * k) / 2);
    return [rx, Math.max(least, Math.min(rx, ((minAxis ?? majAxis ?? 0) * k) / 2))];
  }

  private draw(): void {
    const fitted = fitCanvas(this.canvas);
    const ctx = this.canvas.getContext('2d');
    if (!fitted || !ctx) return;
    const { w, h, dpr } = fitted;
    if (!this.scale) this.scale = Math.min(w, h) / 2 / OPEN_RADIUS;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = C.background;
    ctx.fillRect(0, 0, w, h);
    const seen = (x: number, y: number, margin: number) =>
      x > -margin && x < w + margin && y > -margin && y < h + margin;

    ctx.strokeStyle = C.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const line of this.lines) {
      for (let i = 1; i < line.length; i++) {
        const [ax, ay] = this.toScreen(line[i - 1], w, h);
        const [bx, by] = this.toScreen(line[i], w, h);
        if (Math.max(ax, bx) < 0 || Math.min(ax, bx) > w) continue;
        if (Math.max(ay, by) < 0 || Math.min(ay, by) > h) continue;
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
      }
    }
    ctx.stroke();

    const near = Math.min(2, Math.max(1, this.scale / 500));
    ctx.fillStyle = C.star;
    ctx.beginPath();
    for (const s of this.stars) {
      const [x, y] = this.toScreen(s, w, h);
      if (!seen(x, y, 4)) continue;
      ctx.moveTo(x + s.r * near, y);
      ctx.arc(x, y, s.r * near, 0, 2 * Math.PI);
    }
    ctx.fill();

    const visible: { m: Mark; x: number; y: number }[] = [];
    for (const m of this.marks) {
      const [x, y] = this.toScreen(m, w, h);
      if (seen(x, y, 120)) visible.push({ m, x, y });
    }
    if (this.scale < DETAIL_SCALE) this.drawDots(ctx, visible);
    else this.drawShapes(ctx, visible);
    this.drawSelected(ctx, visible);
    const names = this.scale < DETAIL_SCALE ? this.drawNames(ctx, w, h) : [];
    if (this.scale >= LABEL_SCALE) this.drawLabels(ctx, visible, w, h, names);
  }

  private drawDots(
    ctx: CanvasRenderingContext2D,
    visible: { m: Mark; x: number; y: number }[],
  ): void {
    const dots = (photographed: boolean, r: number, colour: string) => {
      ctx.fillStyle = colour;
      ctx.beginPath();
      for (const { m, x, y } of visible) {
        if (m.entry.photographed !== photographed) continue;
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, 2 * Math.PI);
      }
      ctx.fill();
    };
    const grown = Math.min(2, Math.max(1, this.scale / 250));
    if (this.marks.length > CROWDED) dots(false, 1.1 * grown, C.missing);
    else {
      // A missing object is a ring: never taken for a star, which is a full dot.
      const r = Math.min(3.2, 2.6 * grown);
      ctx.strokeStyle = C.missingRing;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (const { m, x, y } of visible) {
        if (m.entry.photographed) continue;
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, 2 * Math.PI);
      }
      ctx.stroke();
    }
    dots(true, 4 * grown, C.photographedHalo);
    dots(true, 2.1 * grown, C.photographed);
  }

  private drawShapes(
    ctx: CanvasRenderingContext2D,
    visible: { m: Mark; x: number; y: number }[],
  ): void {
    // The missing ones first: a photographed object is never under one.
    for (const photographed of [false, true]) {
      ctx.fillStyle = C.photographedFill;
      ctx.strokeStyle = photographed ? C.photographedOutline : C.missingOutline;
      ctx.lineWidth = photographed ? 1.8 : 1.1;
      for (const { m, x, y } of visible) {
        if (m.entry.photographed !== photographed) continue;
        const [rx, ry] = this.size(m);
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, this.angle(m), 0, 2 * Math.PI);
        if (photographed) ctx.fill();
        ctx.stroke();
      }
    }
  }

  /** The angle of an object's long axis on the screen: its position angle, from the celestial north there. */
  private angle(m: Mark): number {
    const { ra, dec, pa } = m.entry.dso;
    const step = dec > 89 ? -0.1 : 0.1;
    const north = this.place(ra, dec + step);
    const towards = Math.atan2(-(north.y - m.y), north.x - m.x) + (step < 0 ? Math.PI : 0);
    // Seen from inside, the east is at the left of the north: anticlockwise.
    return towards - (this.south ? -1 : 1) * pa * RAD;
  }

  private drawSelected(
    ctx: CanvasRenderingContext2D,
    visible: { m: Mark; x: number; y: number }[],
  ): void {
    const found = this.selected && visible.find(({ m }) => m.entry.dso.id === this.selected);
    if (!found) return;
    ctx.strokeStyle = C.selected;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(found.x, found.y, this.size(found.m)[0] + 7, 0, 2 * Math.PI);
    ctx.stroke();
  }

  /** The constellations' names; the places they take. */
  private drawNames(ctx: CanvasRenderingContext2D, w: number, h: number): Box[] {
    ctx.font = C.constellationFont;
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = C.background;
    ctx.fillStyle = C.constellationName;
    const taken: Box[] = [];
    for (const n of this.names) {
      const [x, y] = this.toScreen(n, w, h);
      const half = ctx.measureText(n.text).width / 2 + 4;
      const box: Box = [x - half, y - 13, x + half, y + 5];
      if (!inside(box, w, h) || taken.some((t) => overlap(t, box))) continue;
      taken.push(box);
      ctx.strokeText(n.text, x, y);
      ctx.fillText(n.text, x, y);
    }
    return taken;
  }

  private drawLabels(
    ctx: CanvasRenderingContext2D,
    visible: { m: Mark; x: number; y: number }[],
    w: number,
    h: number,
    names: Box[],
  ): void {
    ctx.textAlign = 'left';
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = C.background;
    const taken: Box[] = [...names];
    for (const { m, x, y } of visible)
      if (m.entry.photographed) taken.push([x - 7, y - 7, x + 7, y + 7]);
    let placed = 0;
    // Nearer, the fainter objects have the room for their names too.
    const leastRating = this.scale < 1800 ? 4 : this.scale < 4000 ? 3 : 0;
    const litOnly = this.marks.length > CROWDED && this.scale < DETAIL_SCALE;
    for (const { m, x, y } of visible) {
      if (placed >= MAX_LABELS) break;
      const lit = m.entry.photographed;
      const chosen = m.entry.dso.id === this.selected;
      if (!lit && !chosen && (litOnly || (m.entry.dso.rating ?? 0) < leastRating)) continue;
      ctx.font = lit ? C.photographedFont : C.missingFont;
      const text = formatCatalogId(m.entry.designation, m.entry.dso);
      const width = ctx.measureText(text).width;
      // Clear of the object's own place in `taken`.
      const [rx, ry] = this.size(m).map((r) => Math.max(r, lit ? 5 : 0));
      const ring = chosen ? 7 : 0;
      for (const [lx, ly] of [
        [x + rx + 5 + ring, y + 4],
        [x - rx - 5 - ring - width, y + 4],
        [x - width / 2, y - ry - 6 - ring],
        [x - width / 2, y + ry + 14 + ring],
      ]) {
        const box: Box = [lx - 2, ly - 12, lx + width + 2, ly + 4];
        if (!inside(box, w, h) || taken.some((t) => overlap(t, box))) continue;
        taken.push(box);
        ctx.strokeText(text, lx, ly);
        ctx.fillStyle = lit ? C.photographedLabel : C.missingLabel;
        ctx.fillText(text, lx, ly);
        placed++;
        break;
      }
    }
  }
}

type Box = [left: number, top: number, right: number, bottom: number];
const overlap = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const inside = (b: Box, w: number, h: number) =>
  b[0] >= 2 && b[2] <= w - 2 && b[1] >= 2 && b[3] <= h - 2;
