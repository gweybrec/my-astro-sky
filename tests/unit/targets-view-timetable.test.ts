import { describe, it, expect, vi } from 'vitest';

// Backend calls the Find targets form makes while it is built.
const getGearSetups = vi.fn();
vi.mock('../../src/api', () => ({
  getGearSetups: (...args: unknown[]) => getGearSetups(...args),
  getPhotos: vi.fn().mockResolvedValue([]),
  getPlans: vi.fn().mockResolvedValue([]),
  getSkyRegions: vi.fn().mockResolvedValue([]),
  createCustomGear: vi.fn(),
  deleteCustomGear: vi.fn(),
}));
vi.mock('@myastrosky/app-state/api', () => ({
  getPlans: vi.fn().mockResolvedValue([]),
  getSkyRegions: vi.fn().mockResolvedValue([]),
  getGearSetups: (...args: unknown[]) => getGearSetups(...args),
}));
vi.mock('@myastrosky/core/gear-catalog', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getTelescopes: vi.fn().mockResolvedValue([]),
  getCameras: vi.fn().mockResolvedValue([]),
  getAccessories: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../src/error-reporter', () => ({ reportUnknownRendererError: vi.fn() }));

import { TargetsView } from '../../src/targets-view';
import type { SkyMap } from '@myastrosky/render/sky-map';
import type { PlanTargetInfo } from '@myastrosky/core/targets/plan';
import type { ObservationWindow } from '@myastrosky/core/domain/plans';

const win = { start: new Date(2026, 10, 28, 18, 30), end: new Date(2026, 10, 29, 6, 0) };
const info = {
  entryId: 'e1',
  maxAltDeg: 83,
  bestTimeUtc: new Date(2026, 10, 28, 20, 40),
  curve: [
    { time: win.start, altDeg: 60 },
    { time: win.end, altDeg: 5 },
  ],
} as unknown as PlanTargetInfo;
const ha = { id: 'w1', startFrac: 0.1, endFrac: 0.4, filter: 'Ha', color: null };

interface Parts {
  buildTimetableLine(
    info: PlanTargetInfo,
    night: typeof win,
    item: { title: string; sub: string; windows: () => ObservationWindow[] },
    opened: Set<string>,
  ): HTMLDetailsElement;
  buildPlanMore(details: HTMLDetailsElement, actions: HTMLButtonElement[]): HTMLElement;
}
const view = () => {
  document.body.innerHTML = '<div id="plans-container"></div>';
  localStorage.setItem('lang', 'fr');
  return new TargetsView({} as SkyMap, () => {}) as unknown as Parts;
};
const frame = () => new Promise((r) => requestAnimationFrame(r));

describe('TargetsView: a plan as a timetable', () => {
  it('has a line per target: its name, its lane with its windows, its highest altitude', async () => {
    let windows = [ha] as unknown as ObservationWindow[];
    const item = { title: "Galaxie d'Andromède", sub: 'M31 · AND', windows: () => windows };
    const line = view().buildTimetableLine(info, win, item, new Set());
    expect(line.open).toBe(false);
    expect(line.textContent).toBe("Galaxie d'AndromèdeM31 · ANDHa83°20:40");
    expect(line.querySelectorAll('.plan-lane-window')).toHaveLength(1);

    // A window added in the details is on the lane at once.
    windows = [...windows, { ...windows[0], id: 'w2', filter: null, startFrac: 0.5, endFrac: 0.7 }];
    line.dispatchEvent(new Event('click'));
    await frame();
    expect(line.querySelectorAll('.plan-lane-window')).toHaveLength(2);
  });

  it('keeps the details open when the list is drawn again', () => {
    const item = { title: 'M31', sub: '', windows: () => [] };
    expect(view().buildTimetableLine(info, win, item, new Set(['e1'])).open).toBe(true);
  });

  it('has the lesser actions of an open plan behind one button', () => {
    const details = document.createElement('details');
    const rename = Object.assign(document.createElement('button'), { title: 'Renommer le plan' });
    const more = view().buildPlanMore(details, [rename]);
    const [toggle, menu] = [...more.children] as HTMLElement[];
    expect(toggle.classList.contains('!hidden')).toBe(true);
    expect(menu.className).toBe('flex items-center gap-2');

    details.open = true;
    details.dispatchEvent(new Event('toggle'));
    expect(toggle.classList.contains('!hidden')).toBe(false);
    expect(menu.className).toBe('hidden');
    toggle.click();
    expect(menu.className).toContain('sheet-pop');
    expect(menu.textContent).toBe('Renommer le plan');
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(menu.className).toBe('hidden');
  });
});
