/**
 * Where an observation happens: the observatory a plan, a photo or a screen points at, the place a plan falls back
 * to when it has none, the observatory nearest a position, and how the single location of earlier versions becomes
 * observatories. Pure functions, no storage.
 */
import type { ObservatoryData } from './domain/observatories';

/** A place on the ground, in degrees. */
export interface LatLon {
  lat: number;
  lon: number;
}

/** The great-circle distance between two places, in kilometres. */
export function distanceKm(a: LatLon, b: LatLon): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The observatory nearest `place` within `maxKm` (1 km by default), or null. */
export function nearestObservatory(
  observatories: readonly ObservatoryData[],
  place: LatLon,
  maxKm = 1,
): ObservatoryData | null {
  let best: ObservatoryData | null = null;
  let bestKm = maxKm;
  for (const o of observatories) {
    const d = distanceKm(o, place);
    if (d <= bestKm) {
      best = o;
      bestKm = d;
    }
  }
  return best;
}

/**
 * The place a plan is for: its observatory's, else the coordinates it kept from before observatories, else
 * `fallback` (the place the screen showing it uses), else null.
 */
export function planPlace(
  plan: { observatoryId?: string | null; lat: number | null; lon: number | null },
  byId: ReadonlyMap<string, ObservatoryData>,
  fallback: LatLon | null,
): LatLon | null {
  const o = plan.observatoryId ? byId.get(plan.observatoryId) : undefined;
  if (o) return { lat: o.lat, lon: o.lon };
  if (plan.lat !== null && plan.lon !== null) return { lat: plan.lat, lon: plan.lon };
  return fallback;
}

/**
 * Search settings with the position of their observatory when they have one: the position they keep is a copy, which
 * can be behind when the observatory was moved elsewhere.
 */
export function withObservatoryPlace<
  P extends { observatoryId?: string | null; lat: number | null; lon: number | null },
>(prefs: P, byId: ReadonlyMap<string, ObservatoryData>): P {
  const o = prefs.observatoryId ? byId.get(prefs.observatoryId) : undefined;
  return o ? { ...prefs, lat: o.lat, lon: o.lon } : prefs;
}

/** What the one-time move to observatories creates and links (see `planObservatoryMigration`). */
export interface ObservatoryMigration {
  /**
   * The observatory made from the single location of earlier versions (`existingId`: one already there, within 100 m),
   * or null when there was none.
   */
  main: (LatLon & { name: string; existingId?: string }) | null;
  /**
   * One observatory per other place a plan had, named after the first plan there (`existingId`: one already there),
   * with the plans to link to it.
   */
  others: { lat: number; lon: number; name: string; planIds: string[]; existingId?: string }[];
  /** The plans at the main location (within 100 m), or with no place of their own, linked to the main observatory. */
  mainPlanIds: string[];
}

/**
 * What to create when observatories first appear: the single location becomes the main observatory (named
 * `mainName`), and every plan that kept its own coordinates is linked to the observatory at that place (plans within
 * 100 m of each other share one); a plan with no coordinates of its own used the single location, so it goes to the
 * main one. Plans already linked to an observatory are left alone. An observatory of `existing` within 100 m of a
 * place is reused, so a move that stopped half-way picks up where it was.
 */
export function planObservatoryMigration(
  location: { lat: number | null; lon: number | null },
  plans: readonly {
    id: string;
    name: string;
    observatoryId?: string | null;
    lat: number | null;
    lon: number | null;
  }[],
  mainName: string,
  existing: readonly ObservatoryData[] = [],
): ObservatoryMigration {
  const SAME_PLACE_KM = 0.1;
  const near = (place: LatLon) => nearestObservatory(existing, place, SAME_PLACE_KM);
  let main: ObservatoryMigration['main'] = null;
  if (location.lat !== null && location.lon !== null) {
    const place = { lat: location.lat, lon: location.lon };
    const found = near(place);
    main = found
      ? { ...place, name: mainName, existingId: found.id }
      : { ...place, name: mainName };
  }
  const mainPlanIds: string[] = [];
  const others: ObservatoryMigration['others'] = [];
  for (const p of plans) {
    if (p.observatoryId) continue;
    if (p.lat === null || p.lon === null) {
      if (main) mainPlanIds.push(p.id);
      continue;
    }
    const place = { lat: p.lat, lon: p.lon };
    if (main && distanceKm(main, place) <= SAME_PLACE_KM) {
      mainPlanIds.push(p.id);
      continue;
    }
    const group = others.find((g) => distanceKm(g, place) <= SAME_PLACE_KM);
    if (group) {
      group.planIds.push(p.id);
      continue;
    }
    const found = near(place);
    others.push(
      found
        ? { ...place, name: found.name, planIds: [p.id], existingId: found.id }
        : { ...place, name: p.name.trim() || mainName, planIds: [p.id] },
    );
  }
  return { main, others, mainPlanIds };
}

/**
 * An angle typed in one field, in decimal degrees: `48.58`, `48,58`, `48° 34′ 48″`, `48 34 48`, `-7 45`, with an
 * optional N/E (positive) or S/W (negative) letter. Null when it cannot be read, or when minutes or seconds are not
 * in [0, 60). The range is checked by the caller.
 */
export function parseAngleText(text: string): number | null {
  let s = text.trim().replace(/−/g, '-');
  if (!s) return null;
  let sign = 1;
  const letter = /([NSEWnsew])\s*$/.exec(s);
  if (letter) {
    if ('SsWw'.includes(letter[1])) sign = -1;
    s = s.slice(0, letter.index).trim();
  }
  if (s.startsWith('-')) {
    sign *= -1;
    s = s.slice(1);
  }
  const parts = s.match(/\d+(?:[.,]\d+)?/g);
  if (!parts || parts.length > 3 || /[^\d\s.,°'′"″:dms]/i.test(s)) return null;
  const [d, m = 0, sec = 0] = parts.map((p) => Number(p.replace(',', '.')));
  if (parts.length > 1 && (m < 0 || m >= 60 || sec < 0 || sec >= 60)) return null;
  if (parts.length > 1 && parts.slice(0, -1).some((p) => /[.,]/.test(p))) return null;
  return sign * (d + m / 60 + sec / 3600);
}

/** An angle as `48° 34′ 48″` (whole seconds), signed with `-` when negative. */
export function formatAngleText(value: number): string {
  const abs = Math.abs(value);
  let d = Math.floor(abs);
  let m = Math.floor((abs - d) * 60);
  let s = Math.round(((abs - d) * 60 - m) * 60);
  if (s === 60) {
    s = 0;
    m++;
  }
  if (m === 60) {
    m = 0;
    d++;
  }
  const neg = value < 0 && d + m + s > 0 ? '-' : '';
  return `${neg}${d}° ${String(m).padStart(2, '0')}′ ${String(s).padStart(2, '0')}″`;
}
