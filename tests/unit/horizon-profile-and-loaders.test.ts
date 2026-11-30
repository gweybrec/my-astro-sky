import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { configureStorage, createMemoryStore, storage } from '@myastrosky/core/platform/storage';
import { HORIZON_SETTINGS_KEY } from '@myastrosky/core/horizon-settings';
import { setBackend } from '@myastrosky/app-state/backend';
import {
  OBSERVATORY_HORIZONS_KEY,
  useHorizonProfileStore,
} from '@myastrosky/app-state/stores/horizon-profile';
import { useObservatoriesStore } from '@myastrosky/app-state/stores/observatories';

const setDsoCatalog = vi.fn();
vi.mock('@myastrosky/core/catalog/dso-registry', () => ({
  setDsoCatalog: (...a: unknown[]) => setDsoCatalog(...a),
}));

import { loadDsoCatalogData } from '@myastrosky/app-state/catalog-loaders';

const profile = { lat: 48.58, lon: 7.75, azStepDeg: 90, alts: [1, 2, 3, 4], source: 'auto' };
const site = { id: 'obs-1', lat: 48.58, lon: 7.75, eyeHeightM: 1.7 };
const obs = (horizon: unknown = null) => ({
  id: 'obs-1',
  name: 'Jardin',
  lat: 48.58,
  lon: 7.75,
  elevationM: null,
  elevationManual: false,
  eyeHeightM: 1.7,
  skyRegionId: null,
  timeZone: null,
  horizon,
  position: 0,
});

describe('the shared horizon store', () => {
  const getProfile = vi.fn();
  const list = vi.fn();
  const update = vi.fn();
  beforeEach(async () => {
    configureStorage(createMemoryStore());
    setActivePinia(createPinia());
    getProfile.mockReset();
    list.mockReset().mockResolvedValue([obs()]);
    update.mockReset().mockResolvedValue(undefined);
    setBackend({ horizon: { getProfile }, observatories: { list, update } } as never);
    await useObservatoriesStore().load();
  });

  it("computes an observatory's horizon, keeps it with the observatory and shows it when the map uses it", async () => {
    getProfile.mockResolvedValue(profile);
    const store = useHorizonProfileStore();
    store.useObservatory(site);
    expect(await store.computeForObservatory(site)).toBe(true);
    expect(getProfile).toHaveBeenCalledWith(
      expect.objectContaining({ lat: 48.58, lon: 7.75, obsHeightM: 1.7 }),
    );
    expect(update).toHaveBeenCalledWith('obs-1', { horizon: profile });
    expect(store.profileFor('obs-1')).toEqual(profile);
    expect(store.profile).toEqual(profile);
    expect(store.enabled).toBe(true);
    expect(JSON.parse(storage().get(HORIZON_SETTINGS_KEY)!)).toMatchObject({ enabled: true });
  });

  it('keeps an error and stores nothing when the computation fails', async () => {
    getProfile.mockRejectedValue(new Error('boom'));
    const store = useHorizonProfileStore();
    expect(await store.computeForObservatory(site)).toBe(false);
    expect(store.error).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
  });

  it('imports a file for an observatory, refuses one it cannot read, and clears it', async () => {
    const store = useHorizonProfileStore();
    store.useObservatory(site);
    expect(await store.importForObservatory(site, 'not a horizon')).toBe(false);
    expect(store.error).toBeTruthy();
    expect(await store.importForObservatory(site, '0 5\n90 10\n180 5\n270 8')).toBe(true);
    expect(store.profileFor('obs-1')).not.toBeNull();
    await store.clearForObservatory('obs-1');
    expect(update).toHaveBeenLastCalledWith('obs-1', { horizon: null });
    expect(store.profile).toBeNull();
    expect(store.enabled).toBe(false);
  });

  it('moves the horizons kept on the device into their observatories, once', async () => {
    storage().set(OBSERVATORY_HORIZONS_KEY, JSON.stringify({ 'obs-1': profile, gone: profile }));
    const store = useHorizonProfileStore();
    await store.moveLocalHorizons(null);
    expect(update).toHaveBeenCalledExactlyOnceWith('obs-1', { horizon: profile });
    expect(storage().get(OBSERVATORY_HORIZONS_KEY)).toBeNull();
    update.mockClear();
    await store.moveLocalHorizons(null);
    expect(update).not.toHaveBeenCalled();
  });

  it('gives the single horizon of before to the observatory where it was made', async () => {
    storage().set(HORIZON_SETTINGS_KEY, JSON.stringify({ enabled: true, profile }));
    setActivePinia(createPinia());
    list.mockResolvedValue([obs(), { ...obs(), id: 'obs-2', lat: 45, lon: 6 }]);
    await useObservatoriesStore().load();
    await useHorizonProfileStore().moveLocalHorizons('obs-2');
    expect(update).toHaveBeenCalledExactlyOnceWith('obs-1', { horizon: profile });
  });
});

describe('the shared deep-sky loader', () => {
  beforeEach(() => {
    setDsoCatalog.mockReset();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ json: async () => ({ data: [] }) }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('loads the file with the overrides', async () => {
    await loadDsoCatalogData({ lang: 'fr', getOverrides: async () => ({ M1: {} }) });
    expect(setDsoCatalog).toHaveBeenCalledWith({ data: [] }, { M1: {} }, 'fr');
  });

  it('loads without the overrides when they cannot be read', async () => {
    await loadDsoCatalogData({
      lang: 'en',
      getOverrides: async () => {
        throw new Error('x');
      },
    });
    expect(setDsoCatalog).toHaveBeenCalledWith({ data: [] }, {}, 'en');
  });
});
