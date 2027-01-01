/**
 * An open plan on the desktop: the night's programme over the targets, both in the same order, and the actions behind
 * one button.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const window_ = (id: string, startFrac: number, endFrac: number) => ({
  id,
  startFrac,
  endFrac,
  filter: 'Ha',
  color: null,
  frameSeconds: 180,
  snap: false,
});
const entry = (id: string, dsoId: string, windows: object[]) => ({
  id,
  dsoId,
  position: 0,
  paDeg: null,
  ra: null,
  dec: null,
  notes: null,
  mosaicId: null,
  mosaicWDeg: null,
  mosaicHDeg: null,
  observationWindows: windows,
});
const makePlan = (windowsOfM42: object[]) => ({
  id: 'p1',
  name: 'Nuit d’hiver',
  position: 0,
  nightOf: '2026-11-28',
  setupId: null,
  observatoryId: null,
  lat: 48.58,
  lon: 7.75,
  sortBy: 'window',
  archived: false,
  mosaics: [],
  entries: [entry('e1', 'M42', windowsOfM42), entry('e2', 'M31', [window_('w1', 0.1, 0.3)])],
});

const api = vi.hoisted(() => ({ getPlans: vi.fn() }));
vi.mock('../../src/api', () => ({
  getGearSetups: vi.fn().mockResolvedValue([]),
  getPhotos: vi.fn().mockResolvedValue([]),
  getPlans: api.getPlans,
  getSkyRegions: vi.fn().mockResolvedValue([]),
}));
vi.mock('@myastrosky/app-state/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getPlans: api.getPlans,
  getSkyRegions: vi.fn().mockResolvedValue([]),
  getGearSetups: vi.fn().mockResolvedValue([]),
  getObservatories: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../src/dso-catalog', async (importOriginal) => {
  const dso = (id: string, ra: number, dec: number, displayName: string) => ({
    id,
    ra,
    dec,
    displayName,
    type: 'EN',
    majAxis: 60,
    minAxis: 60,
    pa: 0,
    mag: 4,
    catalogs: [id],
    emissionLines: null,
    constellation: 'ORI',
    rating: 5,
    difficulty: 1,
    containerId: null,
    priority: 0,
  });
  const known = [
    dso('M31', 10.7, 41.3, 'Andromeda Galaxy'),
    dso('M42', 83.8, -5.4, 'Orion Nebula'),
  ];
  return {
    ...(await importOriginal<object>()),
    getDSOById: (id: string) => known.find((d) => d.id === id),
  };
});
vi.mock('../../src/error-reporter', () => ({ reportUnknownRendererError: vi.fn() }));

import { setActivePinia } from 'pinia';
import { pinia } from '../../src/pinia-instance';
import { usePlansStore } from '@myastrosky/app-state/stores/plans';
import { TargetsView } from '../../src/targets-view';
import type { SkyMap } from '@myastrosky/render/sky-map';

const flush = () => new Promise((r) => setTimeout(r, 5));

async function open(windowsOfM42: object[]) {
  const plan = makePlan(windowsOfM42);
  api.getPlans.mockResolvedValue([plan]);
  const store = usePlansStore(pinia);
  store.plans = [plan] as never;
  const view = new TargetsView({} as SkyMap, () => {});
  await flush();
  const details = document.querySelector<HTMLDetailsElement>('.targets-plan-section')!;
  details.open = true;
  details.dispatchEvent(new Event('toggle'));
  await flush();
  return { view, details, store };
}
const names = (root: ParentNode) =>
  [...root.querySelectorAll('.plan-program-row')].map(
    (r) => /Andromeda|Orion/.exec(r.textContent ?? '')?.[0],
  );
const rows = (root: ParentNode) =>
  [...root.querySelectorAll<HTMLElement>('[data-item-id]')].map((r) => r.dataset.itemId);

beforeEach(() => {
  // The plan's own evening: its night has not passed (only the clock is pinned, the timers run).
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 10, 28, 18, 0));
  localStorage.clear();
  setActivePinia(pinia);
  document.body.innerHTML = '<div id="plans-container"></div>';
});
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('an open plan on the desktop', () => {
  it("lists the night's windows in time order, and the targets in the same order", async () => {
    const { details } = await open([window_('w3', 0.8, 0.9), window_('w2', 0.4, 0.5)]);
    expect(details.textContent).toContain('Night schedule');
    expect(names(details)).toEqual(['Andromeda', 'Orion', 'Orion']);
    expect(rows(details)).toEqual(['e2', 'e1']);
    expect(details.querySelector('.plan-program-row')!.textContent).toMatch(/× 180 s$/);
  });

  it('shows a target of the programme on a press', async () => {
    const { details } = await open([window_('w2', 0.4, 0.5)]);
    const row = details.querySelector<HTMLElement>('[data-item-id="e1"]')!;
    row.scrollIntoView = vi.fn();
    details.querySelectorAll<HTMLButtonElement>('.plan-program-row')[1].click();
    expect(row.scrollIntoView).toHaveBeenCalled();
  });

  it('puts the programme and the targets in order again when a window is added, without rebuilding them', async () => {
    const { details } = await open([]);
    expect(names(details)).toEqual(['Andromeda']);
    const row = details.querySelector<HTMLElement>('[data-item-id="e1"]')!;
    [...row.querySelectorAll('button')].find((b) => /window/i.test(b.textContent ?? ''))!.click();
    await flush();
    expect(names(details)).toHaveLength(2);
    expect(details.querySelector('[data-item-id="e1"]')).toBe(row);
    expect(rows(details)[0]).toBe(names(details)[0] === 'Orion' ? 'e1' : 'e2');
  });

  it('says so when no target has a window', async () => {
    const { details, store } = await open([]);
    store.plans[0].entries[1].observationWindows = [];
    document.body.innerHTML = '<div id="plans-container"></div>';
    new TargetsView({} as SkyMap, () => {});
    await flush();
    expect(document.querySelectorAll('.plan-program-row')).toHaveLength(0);
    expect(document.body.textContent).toContain('No observation window yet');
  });

  it('keeps the less used actions as icons on a folded plan, behind one button once it is open', async () => {
    const { details } = await open([]);
    const more = details.querySelector<HTMLButtonElement>('button[aria-label="Plan actions"]')!;
    const menu = more.nextElementSibling as HTMLElement;
    expect(menu.querySelectorAll('button')).toHaveLength(4);
    expect(menu.className).toBe('hidden');
    more.click();
    expect(menu.className).toContain('plan-more-menu');
    expect(more.getAttribute('aria-expanded')).toBe('true');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(menu.className).toBe('hidden');
    details.open = false;
    details.dispatchEvent(new Event('toggle'));
    expect(menu.className).toBe('flex items-center gap-2');
    expect(more.classList.contains('!hidden')).toBe(true);
  });
});
