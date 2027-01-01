import { describe, it, expect } from 'vitest';
import { planProgram } from '@myastrosky/core/targets/plan-program';
import type { PlanTargetInfo } from '@myastrosky/core/targets/plan';
import type { ObservationWindow } from '@myastrosky/core/domain/plans';
import type { DSO } from '@myastrosky/core/types';

// A night of ten hours, from 20:00 to 06:00.
const win = { start: new Date(2026, 10, 28, 20, 0), end: new Date(2026, 10, 29, 6, 0) };
const at = (id: string, startFrac: number, endFrac: number, frameSeconds: number | null = null) =>
  ({
    id,
    startFrac,
    endFrac,
    filter: null,
    color: null,
    frameSeconds,
    snap: false,
  }) as ObservationWindow;
const info = (entryId: string, dso: Partial<DSO>, mosaicId?: string) =>
  ({ entryId, mosaicId, dso: { id: entryId, catalogs: [], ...dso } }) as PlanTargetInfo;

const andromeda = info('a', { displayName: "Galaxie d'Andromède", catalogs: ['M31'] });
const orion = info('o', { displayName: 'M42', catalogs: ['M42'] });

describe('planProgram', () => {
  it('lists every window in time order, whatever target it is of', () => {
    const lines = planProgram(
      {
        entries: [
          { id: 'o', observationWindows: [at('o2', 0.6, 0.7), at('o1', 0.2, 0.3)] },
          { id: 'a', observationWindows: [at('a1', 0.4, 0.5)] },
        ],
      },
      { win, infos: [andromeda, orion] },
    );
    expect(lines.map((l) => [l.window.id, l.itemId, l.from, l.to])).toEqual([
      ['o1', 'o', '22:00', '23:00'],
      ['a1', 'a', '00:00', '01:00'],
      ['o2', 'o', '02:00', '03:00'],
    ]);
  });

  it('puts the window that ends first before another starting at the same time', () => {
    const lines = planProgram(
      {
        entries: [
          { id: 'o', observationWindows: [at('long', 0.2, 0.5)] },
          { id: 'a', observationWindows: [at('short', 0.2, 0.3)] },
        ],
      },
      { win, infos: [andromeda, orion] },
    );
    expect(lines.map((l) => l.window.id)).toEqual(['short', 'long']);
  });

  it('gives the duration, and the exposures only with an exposure time', () => {
    const [with180, without] = planProgram(
      { entries: [{ id: 'a', observationWindows: [at('w1', 0, 0.1, 180), at('w2', 0.2, 0.3)] }] },
      { win, infos: [andromeda] },
    );
    expect([with180.duration, with180.frames]).toEqual(['1h', '20 × 180 s']);
    expect([without.duration, without.frames]).toEqual(['1h', '']);
  });

  it('gives the catalogue name only when the name is not that already', () => {
    const lines = planProgram(
      {
        entries: [
          { id: 'a', observationWindows: [at('w1', 0, 0.1)] },
          { id: 'o', observationWindows: [at('w2', 0.2, 0.3)] },
        ],
      },
      { win, infos: [andromeda, orion] },
    );
    expect(lines.map((l) => [l.name, l.catalogId])).toEqual([
      ["Galaxie d'Andromède", 'M31'],
      ['M42', ''],
    ]);
  });

  it("takes a mosaic's own windows, not those of its tiles", () => {
    const lines = planProgram(
      {
        entries: [{ id: 'tile', mosaicId: 'm', observationWindows: [at('t', 0, 0.1)] }],
        mosaics: [{ id: 'm', observationWindows: [at('w', 0.2, 0.3)] }],
      },
      {
        win,
        infos: [info('m', { displayName: 'Amérique du Nord', catalogs: ['NGC7000'] }, 'm')],
      },
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ itemId: 'm', isMosaic: true, catalogId: '' });
  });

  it('is empty without a window, and leaves out a target that is not known', () => {
    const night = { win, infos: [andromeda] };
    expect(planProgram({ entries: [{ id: 'a' }] }, night)).toEqual([]);
    expect(
      planProgram({ entries: [{ id: 'gone', observationWindows: [at('w', 0, 0.1)] }] }, night),
    ).toEqual([]);
  });
});
