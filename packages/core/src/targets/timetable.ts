import type { AltSample } from '../sky-geometry';
import type { ObservationWindow } from '../domain/plans';
import { altChartScale } from './alt-chart';

/**
 * A plan as a timetable: one lane per target over the same hours, with the target's altitude as a curve and each
 * observation window as the part of the area under it. Pure geometry, drawn by the desktop and the phone in a box of
 * `LANE_WIDTH` × `LANE_HEIGHT` stretched to the lane.
 */
export const LANE_WIDTH = 1000;
export const LANE_HEIGHT = 100;
/** Room over the highest curve, so that its line is not cut. */
const LANE_TOP = 4;
/** Under this height of the area (of 100) a window's filter is written over the curve instead of inside. */
const LABEL_ROOM = 45;

export interface TimetableWindow {
  path: string;
  color: string;
  label: string;
  /** Where the label is, as a percentage of the lane from its left and from its bottom. */
  labelX: number;
  labelY: number;
}

export interface TimetableLane {
  line: string;
  area: string;
  windows: TimetableWindow[];
}

/** The lane of a target: its curve over the night and its windows, in the colour `colorOf` gives them. */
export function timetableLane(
  curve: AltSample[],
  win: { start: Date; end: Date },
  windows: readonly ObservationWindow[],
  colorOf: (w: ObservationWindow) => string,
): TimetableLane {
  const box = { left: 0, right: LANE_WIDTH, top: LANE_TOP, bottom: LANE_HEIGHT };
  const { xAt, yAt } = altChartScale(win, box);
  const points = curve
    .map((s) => ({ x: xAt(s.time), y: yAt(s.altDeg) }))
    .filter((p) => p.x >= 0 && p.x <= LANE_WIDTH);
  if (points.length === 0) return { line: '', area: '', windows: [] };
  // The samples can stop a little before the night's end: the curve goes on flat to it.
  const last = points[points.length - 1];
  if (last.x < LANE_WIDTH) points.push({ x: LANE_WIDTH, y: last.y });

  const yOf = (x: number): number => {
    const i = points.findIndex((p) => p.x >= x);
    if (i <= 0) return points[i < 0 ? points.length - 1 : 0].y;
    const [a, b] = [points[i - 1], points[i]];
    return a.y + ((x - a.x) / (b.x - a.x || 1)) * (b.y - a.y);
  };
  const draw = (ps: { x: number; y: number }[]) =>
    ps.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
  const under = (ps: { x: number; y: number }[]) =>
    `${draw(ps)}L${ps[ps.length - 1].x.toFixed(1)} ${LANE_HEIGHT}L${ps[0].x.toFixed(1)} ${LANE_HEIGHT}Z`;

  return {
    line: draw(points),
    area: under(points),
    windows: windows.map((w) => {
      const from = w.startFrac * LANE_WIDTH;
      const to = w.endFrac * LANE_WIDTH;
      const middle = (from + to) / 2;
      const height = LANE_HEIGHT - yOf(middle);
      return {
        path: under([
          { x: from, y: yOf(from) },
          ...points.filter((p) => p.x > from && p.x < to),
          { x: to, y: yOf(to) },
        ]),
        color: colorOf(w),
        label: w.filter ?? '',
        labelX: (middle / LANE_WIDTH) * 100,
        labelY: height >= LABEL_ROOM ? 0 : height,
      };
    }),
  };
}

/**
 * The hours written over the lanes: the night's start and end, and between them the whole hours of the clock every
 * `stepHours`, without those closer to an end than `room` (a fraction of the night). `x` is a percentage of the lane.
 */
export function timetableHours(
  win: { start: Date; end: Date },
  stepHours: number,
  room = 0.1,
): { x: number; time: Date }[] {
  const start = win.start.getTime();
  const span = win.end.getTime() - start || 1;
  const out = [{ x: 0, time: win.start }];
  const at = new Date(start);
  at.setMinutes(0, 0, 0);
  for (; at.getTime() < win.end.getTime(); at.setHours(at.getHours() + 1)) {
    const frac = (at.getTime() - start) / span;
    if (at.getHours() % stepHours === 0 && frac >= room && frac <= 1 - room)
      out.push({ x: frac * 100, time: new Date(at) });
  }
  out.push({ x: 100, time: win.end });
  return out;
}
