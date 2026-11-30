/**
 * The observatories at start-up, on the desktop and the phone: the single location of earlier versions becomes
 * observatories (once), the horizons kept on the device move into them (once), and the Targets search gets one when
 * it has none. Returns the observatory the sky map is to be seen from: its own, else the one within 1 km of the
 * position it had (on the desktop the map could be set apart from the Targets location: at the move, that position
 * becomes an observatory of its own, `mapName`), else the one made from the single location. The app then shows the
 * sky from it, which also sets its horizon.
 */
import { useObservatoriesStore } from './stores/observatories';
import { useHorizonProfileStore } from './stores/horizon-profile';
import { usePlansStore } from './stores/plans';
import { useSkyTimeStore } from './stores/sky-time';
import { loadTargetsPrefs, saveTargetsPrefs } from '@myastrosky/core/targets/prefs';
import { nearestObservatory } from '@myastrosky/core/observatory-site';
import type { ObservatoryData } from '@myastrosky/core/domain/observatories';

export async function prepareObservatories(
  mainName: string,
  mapName: string,
): Promise<ObservatoryData | null> {
  const observatories = useObservatoriesStore();
  const plans = usePlansStore();
  await plans.ensureLoaded();
  const moved = await observatories.migrateLegacyLocation(plans.plans, mainName, plans.loaded);
  const mainId = moved?.mainId ?? null;
  if (moved) await plans.load();
  await observatories.ensureLoaded();
  const near = (lat: number | null, lon: number | null): ObservatoryData | null =>
    lat !== null && lon !== null
      ? nearestObservatory(observatories.observatories, { lat, lon })
      : null;
  const main = mainId ? (observatories.byId.get(mainId) ?? null) : null;

  const prefs = loadTargetsPrefs();
  if (!prefs.observatoryId || !observatories.byId.has(prefs.observatoryId)) {
    const o = main ?? near(prefs.lat, prefs.lon);
    if (o) saveTargetsPrefs({ ...prefs, observatoryId: o.id, lat: o.lat, lon: o.lon });
  }

  const sky = useSkyTimeStore();
  let skyObs =
    (sky.observatoryId ? observatories.byId.get(sky.observatoryId) : undefined) ??
    near(sky.lat, sky.lon);
  if (!skyObs && moved && sky.lat !== null && sky.lon !== null) {
    const id = await observatories.create({ name: mapName, lat: sky.lat, lon: sky.lon });
    skyObs = observatories.byId.get(id) ?? null;
  }
  skyObs ??= main;
  // A map with no observatory and no position of its own (a first start on restored data): the Targets search's.
  if (!skyObs && (sky.lat === null || sky.lon === null)) {
    const targetsId = loadTargetsPrefs().observatoryId;
    skyObs = targetsId ? (observatories.byId.get(targetsId) ?? null) : null;
  }

  await useHorizonProfileStore().moveLocalHorizons(skyObs?.id ?? mainId);
  return skyObs ?? null;
}
