/**
 * The phone's observatories at start-up (see `prepareObservatories`), and seeing the sky map from one: its position
 * becomes the map's, and its horizon (at its eye height) the one drawn. A changed observatory moves the sky map and
 * the Targets search that use it; a deleted one leaves them with none.
 */
import { t } from '@myastrosky/core/i18n/index';
import type { ObservatoryData } from '@myastrosky/core/domain/observatories';
import { reportError } from '@myastrosky/core/platform/error-hook';
import { prepareObservatories } from '@myastrosky/app-state/observatory-startup';
import { useObservatoriesStore } from '@myastrosky/app-state/stores/observatories';
import { useSkyTimeStore } from '@myastrosky/app-state/stores/sky-time';
import { useHorizonProfileStore } from '@myastrosky/app-state/stores/horizon-profile';
import { targetsPrefs, updateTargetsPrefs } from './composables/useTargets';

export function showSkyFrom(o: ObservatoryData | null): void {
  useSkyTimeStore().setObservatory(o);
  useHorizonProfileStore().useObservatory(o);
}

/** After an observatory changed: the sky map seen from it and the Targets settings' copy of its position follow. */
export function observatoryChanged(o: ObservatoryData): void {
  if (useSkyTimeStore().observatoryId === o.id) showSkyFrom(o);
  if (
    targetsPrefs.observatoryId === o.id &&
    (targetsPrefs.lat !== o.lat || targetsPrefs.lon !== o.lon)
  ) {
    updateTargetsPrefs({ lat: o.lat, lon: o.lon });
  }
}

/** After an observatory was deleted: the sky map keeps its position with no observatory, Targets points at none. */
export function observatoryRemoved(id: string): void {
  if (useSkyTimeStore().observatoryId === id) showSkyFrom(null);
  useHorizonProfileStore().forgetObservatory(id);
  if (targetsPrefs.observatoryId === id) updateTargetsPrefs({ observatoryId: null });
}

export async function startObservatories(): Promise<void> {
  try {
    useObservatoriesStore().onChanged(observatoryChanged);
    const skyObs = await prepareObservatories(t('observatory.myPlace'), t('observatory.mapPlace'));
    if (skyObs) showSkyFrom(skyObs);
  } catch (error) {
    reportError('observatories_init_failed', error);
  }
}
