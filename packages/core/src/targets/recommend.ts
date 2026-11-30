import { dateToJD, lstHours, twilightWindow } from '../astro-time';
import { DSO_CATALOGS_ALL, getDSOs } from '../catalog/dso-registry';
import { getConstellationInfos } from '../catalog/star-registry';
import type { HorizonProfile } from '../horizon-io';
import { altAzFromRaDec } from '../sky-geometry';
import { isAltAzInRegion } from '../region-geometry';
import {
  createRecommender,
  type ObserverLocation,
  type TargetSuggestion,
} from '../target-recommender';
import type { GearPreset } from '../gear-presets';
import type { DSO } from '../types';
import { ALL_DSO_TYPES, filterTargetDSOs } from './filters';
import { todayISO } from './format';
import { buildMultipleStarTargets } from './multiple-stars';
import { nightWindow, timeWindowFor, visualNightWindow } from './night';
import { presetForSetupId, type GearLists } from './plan-setup';
import { skyAreaModeOf, type TargetsPrefs } from './prefs';

/** What the recommendation reads: the preferences and everything they refer to. */
export interface RecommendationInput {
  prefs: TargetsPrefs;
  /** The night, `YYYY-MM-DD`; today when absent. */
  dateStr?: string;
  gear: GearLists;
  /** The object ids carried by the user's photos; read only when `prefs.excludePhotographed` is on. */
  photographedIds?: Set<string> | null;
  /** The terrain horizon, used when `prefs.respectHorizon` is on. */
  horizonProfile?: HorizonProfile | null;
  /**
   * The region visible from the chosen observatory (null: the whole sky), read in 'observatory' mode only.
   */
  observatoryRegionId?: string | null;
  /** The saved sky regions; in region mode, the one named by `prefs.skyRegionId` filters the result. */
  regions?: readonly { id: string; points: { azDeg: number; altDeg: number }[] }[];
  /** The objects to choose among; the catalogue by default. */
  dsos?: DSO[];
  /**
   * Also return the objects that miss only the altitude range, the frame size or the "exclude photographed" criteria
   * (`outside` of the result), so that the Targets tab can show them apart.
   */
  includeOutside?: boolean;
}

export type RecommendationEmptyReason = 'no-location' | 'no-setup' | 'no-window-overlap';

export type RecommendationResult =
  | { kind: 'empty'; reason: RecommendationEmptyReason }
  | {
      kind: 'ok';
      /** In the recommender's order (best score first); may be empty when nothing matches the filters. */
      suggestions: TargetSuggestion[];
      /**
       * The objects that miss only the altitude, size or photographed criteria, each with its reasons in `outside`,
       * best score first; empty unless `includeOutside` was asked for.
       */
      outside: TargetSuggestion[];
      /** The altitude range searched, defaults applied (what the "too low / too high" warnings compare with). */
      altRange: { minAltDeg: number; maxAltDeg: number };
      preset: GearPreset;
      /**
       * Set when the night has no astronomical darkness (the sun stays above −18°): the darkest hours searched instead,
       * for the "Pas de nuit noire" line.
       */
      noAstroDarkness: { start: Date; end: Date } | null;
      location: ObserverLocation;
      dateNight: Date;
      dateStr: string;
    };

interface Prepared {
  kind: 'ready';
  pool: DSO[];
  recommender: ReturnType<typeof createRecommender>;
  finish: (scored: TargetSuggestion[]) => RecommendationResult;
}

/**
 * The Targets tab's search without its page: validates the location and the setup, filters the catalogue by the
 * preferences, scores it, then applies the sky-direction and sky-region filters. Moved unchanged from the desktop's
 * `runRecommendation`; its inputs that were read from the page and the stores are parameters.
 */
function prepare(
  input: RecommendationInput,
): Prepared | { kind: 'empty'; reason: RecommendationEmptyReason } {
  const { prefs, gear } = input;
  const lat = prefs.lat ?? NaN;
  const lon = prefs.lon ?? NaN;
  if (isNaN(lat) || isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return { kind: 'empty', reason: 'no-location' };
  }

  const preset = presetForSetupId(prefs.setupId, gear);
  if (!preset) return { kind: 'empty', reason: 'no-setup' };

  const dateStr = input.dateStr || todayISO();
  const dateNight = new Date(dateStr + 'T12:00:00Z');
  const dsos = input.dsos ?? getDSOs();
  const enabledTypes = new Set(prefs.enabledTypes ?? [...ALL_DSO_TYPES]);
  const enabledRatings = new Set(prefs.enabledRatings ?? [1, 2, 3, 4, 5]);
  const enabledDifficulties = new Set(prefs.enabledDifficulties ?? [1, 2, 3, 4, 5]);
  const enabledCatalogs = new Set(prefs.enabledCatalogs ?? [...DSO_CATALOGS_ALL]);
  const allConsts = getConstellationInfos();
  const enabledConstellations =
    prefs.enabledConstellations && prefs.enabledConstellations.length < allConsts.length
      ? new Set(prefs.enabledConstellations)
      : null;

  const keepOutside = input.includeOutside ?? false;
  const photographedIds = prefs.excludePhotographed ? (input.photographedIds ?? null) : null;
  const filterOptions = {
    enabledTypes,
    enabledRatings,
    enabledDifficulties,
    enabledCatalogs,
    // The photographed objects stay in the pool when they are shown outside the criteria; tagged in `finish`.
    photographedIds: keepOutside ? null : photographedIds,
    enabledConstellations,
  };
  const filteredDSOs = filterTargetDSOs(dsos, filterOptions);
  const location: ObserverLocation = { latDeg: lat, lonDeg: lon };
  const enabledDirs = new Set(prefs.horizonDirs ?? ['N', 'S', 'E', 'W']);
  const dirFilterActive = enabledDirs.size < 4;

  // Multiple/double stars are synthetic point-like targets (not in the DSO catalog);
  // inject them into the pool when their type chip is enabled, through the same filters.
  const msTargets = enabledTypes.has('MS')
    ? filterTargetDSOs(buildMultipleStarTargets(preset), filterOptions)
    : [];
  const pool = msTargets.length ? [...filteredDSOs, ...msTargets] : filteredDSOs;

  // The user's window must meet a window some candidate is observed in: the dark window for deep-sky objects, the
  // wider twilight window for multiple stars (the recommender's own windows).
  const timeWindow = timeWindowFor(dateStr, prefs.obsStartTime, prefs.obsEndTime);
  if (timeWindow) {
    const overlaps = (win: { start: Date; end: Date }): boolean =>
      Math.min(win.end.getTime(), timeWindow.end.getTime()) >
      Math.max(win.start.getTime(), timeWindow.start.getTime());
    const darkOverlaps = overlaps(nightWindow(location, dateNight));
    const twilightOverlaps =
      msTargets.length > 0 && overlaps(visualNightWindow(location, dateNight));
    if (!darkOverlaps && !twilightOverlaps) return { kind: 'empty', reason: 'no-window-overlap' };
  }

  const altRange = { minAltDeg: prefs.minAltDeg ?? 20, maxAltDeg: prefs.maxAltDeg ?? 80 };
  // A night whose sun stays above −18° (a summer night far north): the search falls back to the darkest hours.
  const dark = twilightWindow(dateNight, lat, lon);
  const noAstroDarkness = dark && dark.limitDeg === -18 ? null : nightWindow(location, dateNight);
  const recommender = createRecommender(preset, location, dateNight, {
    allowOversized: !prefs.excludeOversized,
    ...altRange,
    timeWindow: timeWindow ?? undefined,
    horizonProfile: prefs.respectHorizon ? (input.horizonProfile ?? null) : null,
    keepOutside,
  });

  const midnightUTC = dateNight.getTime() + (12 - lon / 15) * 3600 * 1000;
  // The sky area is either the N/S/E/W directions or one drawn region, as the mode says; never both.
  // Region mode with no region chosen (or a deleted one) leaves the sky unfiltered.
  // 'observatory' mode uses the region visible from the observatory, the whole sky when it has none.
  const areaMode = skyAreaModeOf(prefs);
  const regionMode = areaMode !== 'directions';
  const regionId =
    areaMode === 'region'
      ? prefs.skyRegionId
      : areaMode === 'observatory'
        ? input.observatoryRegionId
        : null;
  const activeRegion =
    regionMode && regionId ? input.regions?.find((r) => r.id === regionId) : null;
  /** The sky-area filter, applied to both lists. */
  const inSkyArea = (s: TargetSuggestion): boolean => {
    if (!regionMode && dirFilterActive) {
      const isNorth = s.dso.dec > lat;
      if (!enabledDirs.has('N') && isNorth) return false;
      if (!enabledDirs.has('S') && !isNorth) return false;
      const isEast = s.bestTimeUtc.getTime() > midnightUTC;
      if (!enabledDirs.has('E') && isEast) return false;
      if (!enabledDirs.has('W') && !isEast) return false;
    }
    if (activeRegion) {
      const lstH = lstHours(dateToJD(s.bestTimeUtc), lon);
      const { altDeg, azDeg } = altAzFromRaDec(s.dso.ra, s.dso.dec, lstH, lat);
      if (!isAltAzInRegion(azDeg, altDeg, activeRegion)) return false;
    }
    return true;
  };

  /** Ranks the scored objects, then applies the sky-direction and sky-region filters. */
  const finish = (scored: TargetSuggestion[]): RecommendationResult => {
    if (photographedIds && keepOutside) {
      for (const s of scored) {
        if (photographedIds.has(s.dso.id)) s.outside = [...(s.outside ?? []), 'photographed'];
      }
    }
    const suggestions = recommender.finish(scored, 5000).filter(inSkyArea);
    const outside = scored
      .filter((s) => s.outside && inSkyArea(s))
      .sort((a, b) => b.score - a.score);
    return {
      kind: 'ok',
      suggestions,
      outside,
      altRange,
      preset,
      noAstroDarkness,
      location,
      dateNight,
      dateStr,
    };
  };

  return { kind: 'ready', pool, recommender, finish };
}

/** The Targets tab's search, in one go (what the desktop runs). */
export function runTargetRecommendation(input: RecommendationInput): RecommendationResult {
  const p = prepare(input);
  if (p.kind === 'empty') return p;
  return p.finish(p.recommender.collect(p.pool));
}

/**
 * The same search, scoring `sliceSize` objects at a time and awaiting `yieldToUi` between slices, so that a phone's
 * page keeps answering touches during the search. The result is the one of {@link runTargetRecommendation}.
 */
export async function runTargetRecommendationSliced(
  input: RecommendationInput,
  yieldToUi: () => Promise<void>,
  sliceSize = 600,
): Promise<RecommendationResult> {
  const p = prepare(input);
  if (p.kind === 'empty') return p;
  const scored: TargetSuggestion[] = [];
  for (let i = 0; i < p.pool.length; i += sliceSize) {
    scored.push(...p.recommender.collect(p.pool.slice(i, i + sliceSize)));
    await yieldToUi();
  }
  return p.finish(scored);
}
