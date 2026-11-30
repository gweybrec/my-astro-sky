import { defineStore } from 'pinia';
import { ref } from 'vue';
import { t } from '@myastrosky/core/i18n/index';
import { parseHorizonFile, type HorizonProfile } from '@myastrosky/core/horizon-io';
import { loadHorizonSettings, saveHorizonSettings } from '@myastrosky/core/horizon-settings';
import { nearestObservatory } from '@myastrosky/core/observatory-site';
import { reportError } from '@myastrosky/core/platform/error-hook';
import { storage } from '@myastrosky/core/platform/storage';
import { fetchHorizonProfile } from '../api';
import { useObservatoriesStore } from './observatories';

/**
 * Where an earlier build kept each observatory's horizon on the device, by observatory id. Read once by
 * `moveLocalHorizons`, which puts them in the observatories themselves.
 */
export const OBSERVATORY_HORIZONS_KEY = 'observatory-horizons-v1';
/** Set once the horizons kept on the device have been moved into the observatories. */
export const HORIZONS_MOVED_KEY = 'observatory-horizons-moved-v1';

/** An observatory as the horizon needs it. */
export interface HorizonSite {
  id: string;
  lat: number;
  lon: number;
  eyeHeightM: number;
}

/**
 * The terrain horizon (mountain skyline) the sky map shows: the one of the observatory the map is seen from, whether
 * it is shown, and the compute / import / clear actions. Each observatory keeps its own horizon in the data (so it
 * goes into backups); the one shown is also kept under `horizon-settings-v1`, so the map shows it at start-up
 * before the observatories are read. Recomputing is always an explicit action, to spare the elevation-tile server.
 * The desktop's `useHorizonStore` adds the push to its canvas on top of this store.
 */
export const useHorizonProfileStore = defineStore('horizon-profile', () => {
  const s = loadHorizonSettings();
  const observatories = useObservatoriesStore();

  const profile = ref<HorizonProfile | null>(s.profile);
  const enabled = ref<boolean>(s.enabled);
  const obsHeightM = ref<number | null>(s.obsHeightM);
  const loading = ref(false);
  const error = ref<string | null>(null);
  /** The error behind `error` when a computation failed, for a message that shows its code and reference. */
  const failure = ref<unknown>(null);
  /** The observatory whose horizon is the one shown, or null. */
  const activeObservatoryId = ref<string | null>(null);

  function persist() {
    saveHorizonSettings({
      enabled: enabled.value,
      obsHeightM: obsHeightM.value,
      profile: profile.value,
    });
  }

  function setEnabled(v: boolean) {
    enabled.value = v;
    persist();
  }

  /** Makes `p` the profile shown; `display` also turns the display on (when there is a profile). */
  function show(p: HorizonProfile | null, display: boolean) {
    profile.value = p;
    if (display && p) enabled.value = true;
    persist();
  }

  /** The horizon an observatory has, or null. */
  function profileFor(id: string): HorizonProfile | null {
    return observatories.byId.get(id)?.horizon ?? null;
  }

  /** Shows the sky from `site`: its horizon (none when it has none yet) at its eye height. */
  function useObservatory(site: HorizonSite | null) {
    activeObservatoryId.value = site?.id ?? null;
    if (!site) return;
    obsHeightM.value = site.eyeHeightM;
    profile.value = profileFor(site.id);
    persist();
  }

  /** Stores an observatory's horizon, shown at once when it is the active one. */
  async function save(id: string, p: HorizonProfile | null) {
    await observatories.setHorizon(id, p);
    if (id === activeObservatoryId.value) show(p, true);
  }

  /** Computes an observatory's horizon (at its eye height); shown at once when it is the active one. */
  async function computeForObservatory(site: HorizonSite): Promise<boolean> {
    loading.value = true;
    error.value = null;
    failure.value = null;
    try {
      await save(
        site.id,
        await fetchHorizonProfile(site.lat, site.lon, { obsHeightM: site.eyeHeightM }),
      );
      return true;
    } catch (e) {
      error.value = e instanceof Error ? e.message : t('horizon.error.compute');
      failure.value = e;
      return false;
    } finally {
      loading.value = false;
    }
  }

  /** An observatory's horizon from an imported file; returns whether it was read and stored. */
  async function importForObservatory(site: HorizonSite, text: string): Promise<boolean> {
    error.value = null;
    let p: HorizonProfile;
    try {
      p = parseHorizonFile(text, { lat: site.lat, lon: site.lon });
    } catch (e) {
      error.value = e instanceof Error ? e.message : t('horizon.error.parse');
      return false;
    }
    try {
      await save(site.id, p);
      return true;
    } catch (e) {
      error.value = e instanceof Error ? e.message : t('horizon.error.parse');
      failure.value = e;
      return false;
    }
  }

  /** Removes an observatory's horizon. */
  async function clearForObservatory(id: string) {
    await observatories.setHorizon(id, null);
    if (id === activeObservatoryId.value) clear();
  }

  /** After an observatory was deleted: its horizon is no longer shown (it went with it). */
  function forgetObservatory(id: string) {
    if (id === activeObservatoryId.value) clear();
  }

  function clear() {
    profile.value = null;
    enabled.value = false;
    error.value = null;
    persist();
  }

  /**
   * Once, after the observatories are read: the horizons an earlier build kept on the device go into their
   * observatories, and the single horizon of before observatories goes to the observatory nearest where it was made
   * (within 1 km), else to `fallbackId`. An observatory that already has a horizon keeps it.
   */
  async function moveLocalHorizons(fallbackId: string | null): Promise<void> {
    if (storage().get(HORIZONS_MOVED_KEY)) return;
    try {
      let local: Record<string, HorizonProfile> = {};
      try {
        const raw = storage().get(OBSERVATORY_HORIZONS_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        if (parsed && typeof parsed === 'object') local = parsed as Record<string, HorizonProfile>;
      } catch {
        /* unreadable: nothing to move */
      }
      for (const [id, p] of Object.entries(local)) {
        if (observatories.byId.has(id) && !profileFor(id)) await observatories.setHorizon(id, p);
      }
      const single = s.profile;
      const none = observatories.observatories.every((o) => !o.horizon);
      if (Object.keys(local).length === 0 && single && none) {
        const near = nearestObservatory(observatories.observatories, single);
        const target = near?.id ?? fallbackId;
        if (target) await observatories.setHorizon(target, single);
      }
      storage().remove(OBSERVATORY_HORIZONS_KEY);
      storage().set(HORIZONS_MOVED_KEY, '1');
    } catch (err) {
      reportError('horizons_move_failed', err);
    }
  }

  return {
    profile,
    enabled,
    obsHeightM,
    loading,
    error,
    failure,
    activeObservatoryId,
    profileFor,
    useObservatory,
    computeForObservatory,
    importForObservatory,
    clearForObservatory,
    forgetObservatory,
    moveLocalHorizons,
    setEnabled,
    clear,
  };
});
