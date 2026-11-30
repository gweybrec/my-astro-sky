import { defineStore, storeToRefs } from 'pinia';
import { useCanvasStore } from './canvas';
import {
  useHorizonProfileStore,
  type HorizonSite,
} from '@myastrosky/app-state/stores/horizon-profile';

/**
 * Observer's terrain horizon (mountain skyline) on the desktop's map. The profile, its storage with each observatory
 * and the compute / import actions live in the shared `useHorizonProfileStore` (also used by the phone); this store
 * adds the push of the profile and its visibility to the sky map.
 */
export const useHorizonStore = defineStore('horizon', () => {
  const base = useHorizonProfileStore();
  const { profile, enabled, obsHeightM, loading, error } = storeToRefs(base);

  /** Push the current profile + visibility to the canvas. */
  function syncToCanvas() {
    const sm = useCanvasStore().skyMap;
    sm?.setMountainHorizon(profile.value);
    sm?.setShowMountainHorizon(enabled.value);
  }

  // Restore into the canvas once the map exists (called from the map bootstrap).
  function applyToCanvas() {
    syncToCanvas();
  }

  function setEnabled(v: boolean) {
    base.setEnabled(v);
    useCanvasStore().skyMap?.setShowMountainHorizon(v);
  }

  function clear() {
    base.clear();
    syncToCanvas();
  }

  /** Shows the horizon of the observatory the map is seen from (none when it has none). */
  function useObservatory(site: HorizonSite | null) {
    base.useObservatory(site);
    syncToCanvas();
  }

  async function computeForObservatory(site: HorizonSite): Promise<boolean> {
    const ok = await base.computeForObservatory(site);
    syncToCanvas();
    return ok;
  }

  async function importForObservatory(site: HorizonSite, text: string): Promise<boolean> {
    const ok = await base.importForObservatory(site, text);
    syncToCanvas();
    return ok;
  }

  async function clearForObservatory(id: string) {
    await base.clearForObservatory(id);
    syncToCanvas();
  }

  /** After an observatory was deleted: its horizon is no longer shown. */
  function forgetObservatory(id: string) {
    base.forgetObservatory(id);
    syncToCanvas();
  }

  return {
    // state
    profile,
    enabled,
    obsHeightM,
    loading,
    error,
    // actions
    applyToCanvas,
    setEnabled,
    clear,
    useObservatory,
    computeForObservatory,
    importForObservatory,
    clearForObservatory,
    forgetObservatory,
    profileFor: base.profileFor,
  };
});
