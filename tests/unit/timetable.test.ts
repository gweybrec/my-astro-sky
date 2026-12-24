import { describe, expect, it } from 'vitest';
import { timetableHours, timetableLane } from '@myastrosky/core/targets/timetable';
import type { ObservationWindow } from '@myastrosky/core/domain/plans';

const win = { start: new Date(2026, 10, 28, 18, 30), end: new Date(2026, 10, 29, 6, 0) };
const at = (frac: number) =>
  new Date(win.start.getTime() + frac * (win.end.getTime() - win.start.getTime()));
const curve = [
  { time: at(0), altDeg: 0 },
  { time: at(0.5), altDeg: 90 },
  { time: at(0.98), altDeg: 0 },
];
const obs = (over: Partial<ObservationWindow>): ObservationWindow => ({
  id: 'w',
  startFrac: 0.4,
  endFrac: 0.6,
  filter: 'Ha',
  color: null,
  frameSeconds: null,
  snap: false,
  ...over,
});

describe('a plan as a timetable', () => {
  it("draws a target's altitude over the whole night, and the area under it", () => {
    const lane = timetableLane(curve, win, [], () => 'red');
    expect(lane.line).toBe('M0.0 100.0L500.0 4.0L980.0 100.0L1000.0 100.0');
    expect(lane.area).toBe(`${lane.line}L1000.0 100L0.0 100Z`);
  });

  it('fills a window under the curve, its filter inside when the target is high', () => {
    const [w] = timetableLane(curve, win, [obs({})], () => 'red').windows;
    expect(w.path).toBe('M400.0 23.2L500.0 4.0L600.0 24.0L600.0 100L400.0 100Z');
    expect(w).toMatchObject({ color: 'red', label: 'Ha', labelX: 50, labelY: 0 });
  });

  it('writes the filter over the curve when the target is low, and nothing without a filter', () => {
    const low = timetableLane(curve, win, [obs({ startFrac: 0, endFrac: 0.1 })], () => 'red');
    expect(low.windows[0].labelY).toBeCloseTo(9.6);
    const bare = timetableLane(curve, win, [obs({ filter: null })], () => 'red');
    expect(bare.windows[0].label).toBe('');
  });

  it('has nothing to draw without a curve', () => {
    expect(timetableLane([], win, [obs({})], () => 'red')).toEqual({
      line: '',
      area: '',
      windows: [],
    });
  });

  it('marks the ends of the night and the hours between, not those too close to an end', () => {
    const hours = timetableHours(win, 2).map((h) => `${h.time.getHours()}:${h.time.getMinutes()}`);
    expect(hours).toEqual(['18:30', '20:0', '22:0', '0:0', '2:0', '4:0', '6:0']);
    expect(timetableHours(win, 4)[0].x).toBe(0);
    expect(timetableHours(win, 4)).toHaveLength(5);
  });
});
