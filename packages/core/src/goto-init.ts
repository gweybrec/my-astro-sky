/**
 * What a goto mount asks for when it is initialised (SynScan, NexStar, iOptron and the like): the date in both
 * orders, the local and UTC time, the time zone's offset and whether summer time is in force, the site's position
 * and elevation, plus the local sidereal time, the Julian date and where the pole star sits in a polar scope.
 * Everything is computed here from a time and a place; nothing is fetched.
 *
 * The time zone is the observatory's when it has one, else the device's.
 */
import { gmstHours } from './astro-time';
import { storage } from './platform/storage';

/** The storage key of the "inverted image" choice of the polar scope, the same on every screen. */
export const SCOPE_INVERTED_KEY = 'goto-scope-inverted-v1';

/** Whether the user's polar scope shows the sky turned by half a turn (off until ticked). */
export function loadScopeInverted(): boolean {
  return storage().get(SCOPE_INVERTED_KEY) === '1';
}

export function saveScopeInverted(inverted: boolean): void {
  storage().set(SCOPE_INVERTED_KEY, inverted ? '1' : '0');
}

/** Polaris (α UMi) and σ Octantis at J2000.0, degrees. */
const POLARIS_J2000 = { raDeg: 37.954561, decDeg: 89.264109 };
const SIGMA_OCT_J2000 = { raDeg: 317.195, decDeg: -88.956499 };

const DEG = Math.PI / 180;
const MS_PER_DAY = 86_400_000;
const UNIX_EPOCH_JD = 2440587.5;
const FEET_PER_METRE = 3.280839895;

/** The Julian date of a time in milliseconds since the epoch, to the millisecond. */
export function julianDate(ms: number): number {
  return ms / MS_PER_DAY + UNIX_EPOCH_JD;
}

/**
 * A J2000 position precessed to `jd` (IAU 1976 angles, Lieske 1977). The precession itself is good to well under an
 * arcsecond over this century; nutation, aberration and proper motion are left out (a few arcseconds for the pole
 * star, far below what a polar scope shows).
 */
export function precessFromJ2000(
  raDeg: number,
  decDeg: number,
  jd: number,
): { raDeg: number; decDeg: number } {
  const t = (jd - 2451545.0) / 36525;
  const as = DEG / 3600;
  const zeta = (2306.2181 * t + 0.30188 * t * t + 0.017998 * t ** 3) * as;
  const z = (2306.2181 * t + 1.09468 * t * t + 0.018203 * t ** 3) * as;
  const theta = (2004.3109 * t - 0.42665 * t * t - 0.041833 * t ** 3) * as;
  const ra = raDeg * DEG;
  const dec = decDeg * DEG;
  const a = Math.cos(dec) * Math.sin(ra + zeta);
  const b = Math.cos(theta) * Math.cos(dec) * Math.cos(ra + zeta) - Math.sin(theta) * Math.sin(dec);
  const c = Math.sin(theta) * Math.cos(dec) * Math.cos(ra + zeta) + Math.cos(theta) * Math.sin(dec);
  const raOut = ((((Math.atan2(a, b) + z) / DEG) % 360) + 360) % 360;
  const decOut = Math.asin(Math.max(-1, Math.min(1, c))) / DEG;
  return { raDeg: raOut, decDeg: decOut };
}

/** Local sidereal time in hours (0–24) at a time in milliseconds and a longitude east. */
export function localSiderealHours(ms: number, lonDeg: number): number {
  return (((gmstHours(julianDate(ms)) + lonDeg / 15) % 24) + 24) % 24;
}

/**
 * The hour angle of the pole star of the site's hemisphere (Polaris north, σ Octantis south), in hours 0–24: how
 * far it has turned west of the meridian since it crossed it above the pole.
 */
export function poleStarHourAngle(ms: number, latDeg: number, lonDeg: number): number {
  const star = latDeg >= 0 ? POLARIS_J2000 : SIGMA_OCT_J2000;
  const now = precessFromJ2000(star.raDeg, star.decDeg, julianDate(ms));
  return (((localSiderealHours(ms, lonDeg) - now.raDeg / 15) % 24) + 24) % 24;
}

/**
 * Where the pole star sits on the 12-hour dial of a polar-scope reticle (0 at the top): the reading as hours 0–12 and
 * the angle to draw it at, in degrees clockwise from the top. The star goes round the pole once in 24 hours of hour
 * angle, so one hour of the dial is two hours of hour angle. Seen with the naked eye, Polaris turns anticlockwise
 * around the north pole and σ Octantis clockwise around the south pole, both at the top when they cross the meridian
 * above the pole; a polar scope whose image is inverted (turned by half a turn) shows them 6 hours of the dial on.
 */
export function polarScopeDial(
  haHours: number,
  latDeg: number,
  inverted: boolean,
): { dialHours: number; angleDeg: number } {
  const ha = ((haHours % 24) + 24) % 24;
  const naked = latDeg >= 0 ? (24 - ha) / 2 : ha / 2;
  const dialHours = (((naked + (inverted ? 6 : 0)) % 12) + 12) % 12;
  return { dialHours, angleDeg: (dialHours / 12) * 360 };
}

/** A dial reading in hours (0–12) as the time on that dial, `11:16` (12 for 0, minutes rounded). */
export function formatDialTime(dialHours: number): string {
  let total = Math.round((((dialHours % 12) + 12) % 12) * 60);
  if (total >= 720) total -= 720;
  const h = Math.floor(total / 60);
  return `${h === 0 ? 12 : h}:${pad(total % 60)}`;
}

/** Hours as `01h 40m 05s` (seconds rounded; 24h wraps to 00h). */
export function formatHms(hours: number): string {
  let total = Math.round((((hours % 24) + 24) % 24) * 3600);
  if (total >= 86400) total -= 86400;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${pad(h)}h ${pad(m)}m ${pad(s)}s`;
}

/** An angle as `48° 34′ 48″ N` (whole seconds), with the hemisphere letters given (N/S or E/W). */
export function formatDmsHemisphere(value: number, positive: string, negative: string): string {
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
  return `${d}° ${pad(m)}′ ${pad(s)}″ ${value < 0 ? negative : positive}`;
}

/** A UTC offset in minutes as `+01:00` / `-03:30`. */
export function formatUtcOffset(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** The offset of `timeZone` from UTC at `ms`, in minutes (east positive). */
export function zoneOffsetMinutes(ms: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(ms));
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  const whole = Math.floor(ms / 1000) * 1000;
  return Math.round((asUtc - whole) / 60000);
}

/**
 * The standard offset of `timeZone` (without summer time) in the year of `ms`, in minutes: the smaller of its January
 * and July offsets, in either hemisphere.
 */
export function standardOffsetMinutes(ms: number, timeZone: string): number {
  const year = new Date(ms).getUTCFullYear();
  return Math.min(
    zoneOffsetMinutes(Date.UTC(year, 0, 1), timeZone),
    zoneOffsetMinutes(Date.UTC(year, 6, 1), timeZone),
  );
}

/** True when `timeZone` is on summer time at `ms`: its offset then is larger than its standard one. */
export function isSummerTime(ms: number, timeZone: string): boolean {
  return zoneOffsetMinutes(ms, timeZone) > standardOffsetMinutes(ms, timeZone);
}

/** True when `name` is a time zone this device knows (`Europe/Paris`, `UTC`). */
export function isKnownTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** The time zones this device knows, by name; just the device's own when the list cannot be read. */
export function knownTimeZones(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
  try {
    const list = intl.supportedValuesOf?.('timeZone');
    if (list && list.length > 0) return list.includes('UTC') ? list : ['UTC', ...list];
  } catch {
    /* an older engine: the device's own below */
  }
  return [deviceTimeZone()];
}

/** The device's time zone name (`Europe/Paris`), or `UTC` when it cannot be read. */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export interface GotoInitInfo {
  /** Local date, day/month/year: `29/11/2026`. */
  dateDmy: string;
  /** Local date, month/day/year (what Celestron and SynScan hand controllers ask for): `11/29/2026`. */
  dateMdy: string;
  /** Local time, `21:34:07`. */
  localTime: string;
  /** Tenths of the second of the local time (0–9). */
  tenths: number;
  /** Local time on a 12-hour clock: `09:34:07 PM`. */
  localTime12: string;
  /** UTC time, `20:34:07`. */
  utcTime: string;
  /** The time zone's offset now (summer time included), in minutes, and as `+01:00`. */
  utcOffsetMinutes: number;
  utcOffset: string;
  /**
   * The time zone's standard offset (without summer time), in minutes, and as `+01:00`: what goto hand controllers
   * ask for, with summer time as a separate yes/no.
   */
  standardOffsetMinutes: number;
  standardOffset: string;
  /** The time zone's name, `Europe/Paris`. */
  timeZone: string;
  /** Summer time in force. */
  summerTime: boolean;
  latDms: string;
  lonDms: string;
  latDecimal: number;
  lonDecimal: number;
  /** Ground elevation in metres and feet, or null when unknown. */
  elevationM: number | null;
  elevationFt: number | null;
  /** Local sidereal time, hours and `01h 40m 05s`. */
  lstHours: number;
  lst: string;
  julianDate: number;
  /** Hour angle of the pole star of the site's hemisphere, hours and `22h 36m 35s`. */
  poleStarHaHours: number;
  poleStarHa: string;
  /** Where the pole star sits on a polar-scope reticle's 12-hour dial (see `polarScopeDial`), and as `11:16`. */
  dialHours: number;
  dialAngleDeg: number;
  dialTime: string;
  /** Which pole star: Polaris in the north, σ Octantis in the south. */
  poleStar: 'polaris' | 'sigmaOctantis';
}

/**
 * Everything a goto mount's initialisation asks for, at `ms` (UTC, milliseconds) and at a site: in the site's time
 * zone when it has a known one, else the device's. `invertedScope`: the polar scope shows the sky turned by half a
 * turn.
 */
export function gotoInitInfo(
  ms: number,
  site: { lat: number; lon: number; elevationM: number | null; timeZone?: string | null },
  invertedScope = false,
): GotoInitInfo {
  const timeZone =
    site.timeZone && isKnownTimeZone(site.timeZone) ? site.timeZone : deviceTimeZone();
  const offset = zoneOffsetMinutes(ms, timeZone);
  const standard = standardOffsetMinutes(ms, timeZone);
  const local = new Date(Math.floor(ms / 1000) * 1000 + offset * 60000);
  const utc = new Date(ms);
  const hh = local.getUTCHours();
  const date = {
    d: pad(local.getUTCDate()),
    m: pad(local.getUTCMonth() + 1),
    y: local.getUTCFullYear(),
  };
  const time = (dt: Date) =>
    `${pad(dt.getUTCHours())}:${pad(dt.getUTCMinutes())}:${pad(dt.getUTCSeconds())}`;
  const lst = localSiderealHours(ms, site.lon);
  const ha = poleStarHourAngle(ms, site.lat, site.lon);
  const dial = polarScopeDial(ha, site.lat, invertedScope);
  return {
    dateDmy: `${date.d}/${date.m}/${date.y}`,
    dateMdy: `${date.m}/${date.d}/${date.y}`,
    localTime: time(local),
    tenths: Math.floor((((ms % 1000) + 1000) % 1000) / 100),
    localTime12: `${pad(hh % 12 === 0 ? 12 : hh % 12)}:${pad(local.getUTCMinutes())}:${pad(local.getUTCSeconds())} ${hh < 12 ? 'AM' : 'PM'}`,
    utcTime: time(utc),
    utcOffsetMinutes: offset,
    utcOffset: formatUtcOffset(offset),
    standardOffsetMinutes: standard,
    standardOffset: formatUtcOffset(standard),
    timeZone,
    summerTime: offset > standard,
    latDms: formatDmsHemisphere(site.lat, 'N', 'S'),
    lonDms: formatDmsHemisphere(site.lon, 'E', 'W'),
    latDecimal: site.lat,
    lonDecimal: site.lon,
    elevationM: site.elevationM,
    elevationFt: site.elevationM === null ? null : Math.round(site.elevationM * FEET_PER_METRE),
    lstHours: lst,
    lst: formatHms(lst),
    julianDate: julianDate(ms),
    poleStarHaHours: ha,
    poleStarHa: formatHms(ha),
    dialHours: dial.dialHours,
    dialAngleDeg: dial.angleDeg,
    dialTime: formatDialTime(dial.dialHours),
    poleStar: site.lat >= 0 ? 'polaris' : 'sigmaOctantis',
  };
}
