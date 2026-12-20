/**
 * The observatories store (elevation looked up on create and on a move, kept when typed by hand; the one-time move
 * of the single location to observatories) and the pure helpers of core `observatory-site.ts`.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';

vi.mock('@myastrosky/app-state/api', () => ({
  getObservatories: vi.fn(),
  createObservatory: vi.fn(),
  updateObservatory: vi.fn().mockResolvedValue(undefined),
  deleteObservatoryAPI: vi.fn().mockResolvedValue(undefined),
  getGroundElevation: vi.fn(),
  updatePlanObservatoryAPI: vi.fn().mockResolvedValue(undefined),
}));

import {
  OBSERVATORIES_MIGRATED_KEY,
  OBSERVATORIES_MIGRATING_KEY,
  useObservatoriesStore,
} from '@myastrosky/app-state/stores/observatories';
import {
  createObservatory,
  getGroundElevation,
  getObservatories,
  updateObservatory,
  updatePlanObservatoryAPI,
} from '@myastrosky/app-state/api';
import type { ObservatoryData } from '@myastrosky/core/domain/observatories';
import { configureStorage, createMemoryStore, storage } from '@myastrosky/core/platform/storage';
import { TARGETS_PREFS_KEY } from '@myastrosky/core/observer-location';
import {
  distanceKm,
  nearestObservatory,
  planObservatoryMigration,
  planPlace,
  withObservatoryPlace,
} from '@myastrosky/core/observatory-site';

const obs = (o: Partial<ObservatoryData>): ObservatoryData => ({
  id: 'obs-1',
  name: 'Jardin',
  lat: 48.58,
  lon: 7.75,
  elevationM: null,
  elevationManual: false,
  eyeHeightM: 1.7,
  skyRegionId: null,
  timeZone: null,
  horizon: null,
  position: 0,
  ...o,
});

describe('observatory-site helpers', () => {
  it('measures distances on the sphere', () => {
    expect(distanceKm({ lat: 0, lon: 0 }, { lat: 0, lon: 1 })).toBeCloseTo(111.19, 1);
    expect(distanceKm({ lat: 48.58, lon: 7.75 }, { lat: 48.58, lon: 7.75 })).toBe(0);
  });

  it('finds the nearest observatory within the distance only', () => {
    const list = [obs({ id: 'a' }), obs({ id: 'b', lat: 48.585 })];
    expect(nearestObservatory(list, { lat: 48.584, lon: 7.75 })?.id).toBe('b');
    expect(nearestObservatory(list, { lat: 49, lon: 7.75 })).toBeNull();
  });

  it("gives a plan its observatory's place, else its own coordinates, else the fallback", () => {
    const byId = new Map([['obs-1', obs({})]]);
    const fallback = { lat: 1, lon: 2 };
    expect(planPlace({ observatoryId: 'obs-1', lat: 3, lon: 4 }, byId, fallback)).toEqual({
      lat: 48.58,
      lon: 7.75,
    });
    expect(planPlace({ observatoryId: 'gone', lat: 3, lon: 4 }, byId, fallback)).toEqual({
      lat: 3,
      lon: 4,
    });
    expect(planPlace({ lat: null, lon: null }, byId, fallback)).toEqual(fallback);
  });

  it('turns the single location and the plan coordinates into observatories', () => {
    const m = planObservatoryMigration(
      { lat: 48.58, lon: 7.75 },
      [
        { id: 'p1', name: 'Au jardin', lat: 48.5801, lon: 7.7501 },
        { id: 'p2', name: 'Donon', lat: 48.51, lon: 7.16 },
        { id: 'p3', name: 'Donon bis', lat: 48.5102, lon: 7.1601 },
        { id: 'p4', name: 'Sans lieu', lat: null, lon: null },
        { id: 'p5', name: 'Déjà lié', observatoryId: 'obs-x', lat: 1, lon: 1 },
      ],
      'Mon lieu',
    );
    expect(m.main).toEqual({ lat: 48.58, lon: 7.75, name: 'Mon lieu' });
    // A plan with no place of its own used the single location.
    expect(m.mainPlanIds).toEqual(['p1', 'p4']);
    expect(m.others).toEqual([{ lat: 48.51, lon: 7.16, name: 'Donon', planIds: ['p2', 'p3'] }]);
  });

  it('reuses the observatories already made within 100 m (a move that stopped half-way)', () => {
    const m = planObservatoryMigration(
      { lat: 48.58, lon: 7.75 },
      [
        { id: 'p2', name: 'Donon', lat: 48.51, lon: 7.16 },
        { id: 'p3', name: 'Vosges', lat: 48.3, lon: 7.0 },
      ],
      'Mon lieu',
      [obs({ id: 'obs-main' }), obs({ id: 'obs-donon', name: 'Donon', lat: 48.5101, lon: 7.16 })],
    );
    expect(m.main).toEqual({ lat: 48.58, lon: 7.75, name: 'Mon lieu', existingId: 'obs-main' });
    expect(m.others).toEqual([
      { lat: 48.51, lon: 7.16, name: 'Donon', planIds: ['p2'], existingId: 'obs-donon' },
      { lat: 48.3, lon: 7.0, name: 'Vosges', planIds: ['p3'] },
    ]);
  });

  it("gives search settings their observatory's position, the copy they keep otherwise", () => {
    const byId = new Map([['obs-1', obs({ lat: 45, lon: 6 })]]);
    expect(withObservatoryPlace({ observatoryId: 'obs-1', lat: 48, lon: 7 }, byId)).toEqual({
      observatoryId: 'obs-1',
      lat: 45,
      lon: 6,
    });
    const gone = { observatoryId: 'gone', lat: 48, lon: 7 };
    expect(withObservatoryPlace(gone, byId)).toBe(gone);
  });

  it('makes no main observatory when there was no location', () => {
    const m = planObservatoryMigration({ lat: null, lon: null }, [], 'Mon lieu');
    expect(m).toEqual({ main: null, others: [], mainPlanIds: [] });
  });
});

describe('observatories store', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    configureStorage(createMemoryStore());
    vi.clearAllMocks();
    vi.mocked(getObservatories).mockResolvedValue([]);
    vi.mocked(getGroundElevation).mockResolvedValue(142);
  });

  it('looks the elevation up after creating an observatory without one', async () => {
    vi.mocked(createObservatory).mockResolvedValue({ id: 'obs-1' });
    vi.mocked(getObservatories).mockResolvedValue([obs({})]);
    const store = useObservatoriesStore();
    expect(await store.create({ name: 'Jardin', lat: 48.58, lon: 7.75 })).toBe('obs-1');
    expect(getGroundElevation).toHaveBeenCalledExactlyOnceWith(48.58, 7.75);
    expect(updateObservatory).toHaveBeenCalledWith('obs-1', { elevationM: 142 });
  });

  it('keeps a typed elevation: no lookup on create or on a move', async () => {
    vi.mocked(createObservatory).mockResolvedValue({ id: 'obs-1' });
    const store = useObservatoriesStore();
    await store.create({ name: 'Jardin', lat: 1, lon: 2, elevationM: 300, elevationManual: true });
    vi.mocked(getObservatories)
      .mockResolvedValueOnce([obs({ elevationManual: true })])
      .mockResolvedValue([obs({ lat: 50, elevationManual: true })]);
    await store.load();
    await store.update('obs-1', { lat: 50 });
    expect(getGroundElevation).not.toHaveBeenCalled();
  });

  it('looks the elevation up again when an observatory moves', async () => {
    vi.mocked(getObservatories)
      .mockResolvedValueOnce([obs({ elevationM: 142 })])
      .mockResolvedValue([obs({ lat: 48.51, lon: 7.16, elevationM: 142 })]);
    vi.mocked(getGroundElevation).mockResolvedValue(727);
    const store = useObservatoriesStore();
    await store.load();
    await store.update('obs-1', { lat: 48.51, lon: 7.16 });
    expect(getGroundElevation).toHaveBeenCalledExactlyOnceWith(48.51, 7.16);
    expect(updateObservatory).toHaveBeenLastCalledWith('obs-1', { elevationM: 727 });
  });

  it('leaves the elevation empty when the lookup fails, without throwing', async () => {
    vi.mocked(createObservatory).mockResolvedValue({ id: 'obs-1' });
    vi.mocked(getGroundElevation).mockRejectedValue(new Error('offline'));
    const store = useObservatoriesStore();
    await expect(store.create({ name: 'Jardin', lat: 1, lon: 2 })).resolves.toBe('obs-1');
    expect(updateObservatory).not.toHaveBeenCalled();
  });

  describe('the order', () => {
    const three = () => ['a', 'b', 'c'].map((id, position) => obs({ id, name: id, position }));
    const order = (store: ReturnType<typeof useObservatoriesStore>) =>
      store.observatories.map((o) => o.id).join('');

    it('shows the new order at once and saves only the places that changed', async () => {
      vi.mocked(getObservatories).mockResolvedValue(three());
      const store = useObservatoriesStore();
      await store.load();
      const saved = store.reorder(['b', 'a', 'c']);
      expect(order(store)).toBe('bac');
      await saved;
      expect(vi.mocked(updateObservatory).mock.calls).toEqual([
        ['b', { position: 0 }],
        ['a', { position: 1 }],
      ]);
    });

    it('keeps an observatory the order does not name, after the others', async () => {
      vi.mocked(getObservatories).mockResolvedValue(three());
      const store = useObservatoriesStore();
      await store.load();
      await store.reorder(['c', 'gone', 'b']);
      expect(order(store)).toBe('cba');
    });

    it('saves two orders one after the other', async () => {
      vi.mocked(getObservatories).mockResolvedValue(three());
      const store = useObservatoriesStore();
      await store.load();
      await Promise.all([store.reorder(['b', 'a', 'c']), store.reorder(['b', 'c', 'a'])]);
      expect(
        vi.mocked(updateObservatory).mock.calls.map(([id, c]) => `${id}${c.position}`),
      ).toEqual(['b0', 'a1', 'c1', 'a2']);
    });

    it('brings the stored order back when it is not saved, and says so', async () => {
      vi.mocked(getObservatories).mockImplementation(() => Promise.resolve(three()));
      vi.mocked(updateObservatory).mockRejectedValueOnce(new Error('disk full'));
      const store = useObservatoriesStore();
      await store.load();
      await expect(store.reorder(['c', 'b', 'a'])).rejects.toThrow('disk full');
      expect(order(store)).toBe('abc');
      await store.reorder(['b', 'a', 'c']);
      expect(order(store)).toBe('bac');
    });
  });

  it('moves the single location and the plan coordinates to observatories once', async () => {
    storage().set(TARGETS_PREFS_KEY, JSON.stringify({ lat: 48.58, lon: 7.75 }));
    let n = 0;
    vi.mocked(createObservatory).mockImplementation(async () => ({ id: `obs-${++n}` }));
    const store = useObservatoriesStore();
    const plans = [
      { id: 'p1', name: 'Jardin', lat: 48.58, lon: 7.75 },
      { id: 'p2', name: 'Donon', lat: 48.51, lon: 7.16 },
    ];
    expect(await store.migrateLegacyLocation(plans, 'Mon lieu')).toEqual({ mainId: 'obs-1' });
    expect(vi.mocked(createObservatory).mock.calls.map(([i]) => i.name)).toEqual([
      'Mon lieu',
      'Donon',
    ]);
    expect(vi.mocked(updatePlanObservatoryAPI).mock.calls).toEqual([
      ['p1', 'obs-1'],
      ['p2', 'obs-2'],
    ]);
    expect(storage().get(OBSERVATORIES_MIGRATED_KEY)).toBe('1');

    vi.clearAllMocks();
    expect(await store.migrateLegacyLocation(plans, 'Mon lieu')).toBeNull();
    expect(createObservatory).not.toHaveBeenCalled();
  });

  it('does not migrate when observatories already exist (a restored backup, another device)', async () => {
    storage().set(TARGETS_PREFS_KEY, JSON.stringify({ lat: 48.58, lon: 7.75 }));
    vi.mocked(getObservatories).mockResolvedValue([obs({})]);
    const store = useObservatoriesStore();
    expect(await store.migrateLegacyLocation([], 'Mon lieu')).toBeNull();
    expect(createObservatory).not.toHaveBeenCalled();
    expect(storage().get(OBSERVATORIES_MIGRATED_KEY)).toBe('1');
  });

  it('resumes a move this device started, reusing what it made', async () => {
    storage().set(TARGETS_PREFS_KEY, JSON.stringify({ lat: 48.58, lon: 7.75 }));
    storage().set(OBSERVATORIES_MIGRATING_KEY, '1');
    vi.mocked(getObservatories).mockResolvedValue([obs({ id: 'obs-1', elevationM: 142 })]);
    vi.mocked(createObservatory).mockResolvedValue({ id: 'obs-2' });
    const store = useObservatoriesStore();
    const plans = [
      { id: 'p1', name: 'Jardin', lat: 48.58, lon: 7.75, observatoryId: 'obs-1' },
      { id: 'p2', name: 'Donon', lat: 48.51, lon: 7.16 },
    ];
    expect(await store.migrateLegacyLocation(plans, 'Mon lieu')).toEqual({ mainId: 'obs-1' });
    expect(vi.mocked(createObservatory).mock.calls.map(([i]) => i.name)).toEqual(['Donon']);
    expect(vi.mocked(updatePlanObservatoryAPI).mock.calls).toEqual([['p2', 'obs-2']]);
  });

  it('waits for the next start when the plans could not be read', async () => {
    storage().set(TARGETS_PREFS_KEY, JSON.stringify({ lat: 48.58, lon: 7.75 }));
    const store = useObservatoriesStore();
    expect(await store.migrateLegacyLocation([], 'Mon lieu', false)).toBeNull();
    expect(createObservatory).not.toHaveBeenCalled();
    expect(storage().get(OBSERVATORIES_MIGRATED_KEY)).toBeNull();
  });

  it('tells the screens that follow it about a change, and takes an elevation that comes with a move', async () => {
    vi.mocked(getObservatories)
      .mockResolvedValueOnce([obs({ elevationM: 142 })])
      .mockResolvedValue([obs({ lat: 48.51, lon: 7.16, elevationM: 727 })]);
    const store = useObservatoriesStore();
    await store.load();
    const seen: number[] = [];
    store.onChanged((o) => seen.push(o.lat));
    await store.update('obs-1', { lat: 48.51, lon: 7.16, elevationM: 727 });
    expect(seen).toEqual([48.51]);
    expect(getGroundElevation).not.toHaveBeenCalled();
  });
});
