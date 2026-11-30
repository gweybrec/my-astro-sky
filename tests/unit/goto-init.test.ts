/**
 * The goto initialisation values (core `goto-init.ts`) and the precise clock with its NTP packets
 * (core `precise-clock.ts`).
 */
import { describe, it, expect } from 'vitest';
import {
  formatDialTime,
  formatDmsHemisphere,
  formatHms,
  formatUtcOffset,
  gotoInitInfo,
  isKnownTimeZone,
  isSummerTime,
  julianDate,
  localSiderealHours,
  polarScopeDial,
  poleStarHourAngle,
  precessFromJ2000,
  standardOffsetMinutes,
  zoneOffsetMinutes,
} from '@myastrosky/core/goto-init';
import {
  NTP_PACKET_BYTES,
  createPreciseClock,
  formatOffset,
  ntpRequest,
  ntpSample,
  readNtpReply,
} from '@myastrosky/core/precise-clock';

// 2026-11-29 20:34:07.400 UTC, 21:34:07 in Strasbourg (winter time).
const T = Date.UTC(2026, 10, 29, 20, 34, 7, 400);
const STRASBOURG = { lat: 48.58, lon: 7.75, elevationM: 142 };

describe('goto-init', () => {
  it('computes the Julian date to the millisecond', () => {
    expect(julianDate(Date.UTC(2000, 0, 1, 12))).toBe(2451545);
    expect(julianDate(T)).toBeCloseTo(2461374.35703, 5);
  });

  it('gives the local sidereal time', () => {
    expect(formatHms(localSiderealHours(T, 7.75))).toBe('01h 40m 05s');
  });

  it('precesses Polaris to its position of 2026', () => {
    const p = precessFromJ2000(37.954561, 89.264109, julianDate(T));
    // Polaris in late 2026: RA 3h07m15s, Dec +89°22.5'.
    expect(formatHms(p.raDeg / 15)).toBe('03h 07m 15s');
    expect(p.decDeg).toBeCloseTo(89.375, 2);
  });

  it('gives the hour angle of the pole star of the hemisphere', () => {
    const north = poleStarHourAngle(T, 48.58, 7.75);
    const lst = localSiderealHours(T, 7.75);
    expect(north).toBeGreaterThanOrEqual(0);
    expect(north).toBeLessThan(24);
    // HA = LST − RA, with RA 3h07m15s.
    expect((((lst - north) % 24) + 24) % 24).toBeCloseTo(3.121, 2);
    expect(formatHms(north)).toBe('22h 32m 50s');
    expect(poleStarHourAngle(T, -33, 151)).not.toBeCloseTo(poleStarHourAngle(T, 33, 151), 1);
  });

  it('reads offsets and summer time from the time zone', () => {
    expect(zoneOffsetMinutes(Date.UTC(2026, 0, 15), 'Europe/Paris')).toBe(60);
    expect(zoneOffsetMinutes(Date.UTC(2026, 6, 15), 'Europe/Paris')).toBe(120);
    expect(isSummerTime(Date.UTC(2026, 0, 15), 'Europe/Paris')).toBe(false);
    expect(isSummerTime(Date.UTC(2026, 6, 15), 'Europe/Paris')).toBe(true);
    // Southern hemisphere: summer time in January.
    expect(isSummerTime(Date.UTC(2026, 0, 15), 'Australia/Sydney')).toBe(true);
    expect(isSummerTime(Date.UTC(2026, 6, 15), 'Asia/Kolkata')).toBe(false);
    expect(zoneOffsetMinutes(Date.UTC(2026, 6, 15), 'Asia/Kolkata')).toBe(330);
    // The standard offset leaves summer time out, in either hemisphere.
    expect(standardOffsetMinutes(Date.UTC(2026, 6, 15), 'Europe/Paris')).toBe(60);
    expect(standardOffsetMinutes(Date.UTC(2026, 0, 15), 'Australia/Sydney')).toBe(600);
    expect(isKnownTimeZone('Europe/Paris')).toBe(true);
    expect(isKnownTimeZone('Mars/Olympus')).toBe(false);
  });

  it('places the pole star on the 12-hour dial: one dial hour is two hours of hour angle', () => {
    // North, naked eye: at the top when crossing the meridian above the pole, then anticlockwise.
    expect(polarScopeDial(0, 48, false).dialHours).toBe(0);
    expect(polarScopeDial(6, 48, false).dialHours).toBe(9);
    expect(polarScopeDial(12, 48, false).dialHours).toBe(6);
    expect(polarScopeDial(18, 48, false)).toEqual({ dialHours: 3, angleDeg: 90 });
    // Opposite sides of the pole never share a place.
    expect(polarScopeDial(1, 48, false).dialHours).not.toBe(
      polarScopeDial(13, 48, false).dialHours,
    );
    // South, naked eye: clockwise.
    expect(polarScopeDial(6, -33, false).dialHours).toBe(3);
    // An inverted polar scope: half a turn on.
    expect(polarScopeDial(0, 48, true).dialHours).toBe(6);
    expect(polarScopeDial(6, -33, true).dialHours).toBe(9);
    expect(formatDialTime(0)).toBe('12:00');
    expect(formatDialTime(11.27)).toBe('11:16');
    expect(formatDialTime(11.999)).toBe('12:00');
  });

  it('formats offsets, angles and hours', () => {
    expect(formatUtcOffset(60)).toBe('+01:00');
    expect(formatUtcOffset(-210)).toBe('-03:30');
    expect(formatDmsHemisphere(48.58, 'N', 'S')).toBe('48° 34′ 48″ N');
    expect(formatDmsHemisphere(-0.5, 'E', 'W')).toBe('0° 30′ 00″ W');
    expect(formatDmsHemisphere(7.99999, 'E', 'W')).toBe('8° 00′ 00″ E');
    expect(formatHms(23.99999)).toBe('00h 00m 00s');
  });

  it('gathers everything a mount asks for', () => {
    expect(gotoInitInfo(T, { ...STRASBOURG, timeZone: 'Europe/Paris' })).toMatchObject({
      dateDmy: '29/11/2026',
      dateMdy: '11/29/2026',
      localTime: '21:34:07',
      tenths: 4,
      localTime12: '09:34:07 PM',
      utcTime: '20:34:07',
      utcOffsetMinutes: 60,
      utcOffset: '+01:00',
      timeZone: 'Europe/Paris',
      standardOffset: '+01:00',
      summerTime: false,
      latDms: '48° 34′ 48″ N',
      lonDms: '7° 45′ 00″ E',
      elevationM: 142,
      elevationFt: 466,
      lst: '01h 40m 05s',
      poleStar: 'polaris',
      poleStarHa: '22h 32m 50s',
      dialTime: '12:44',
    });
    expect(gotoInitInfo(T, { ...STRASBOURG, timeZone: 'Europe/Paris' }, true).dialTime).toBe(
      '6:44',
    );
    // In summer, the standard offset stays the winter one and summer time says yes.
    const july = gotoInitInfo(Date.UTC(2026, 6, 15, 20), {
      ...STRASBOURG,
      timeZone: 'Europe/Paris',
    });
    expect(july).toMatchObject({ utcOffset: '+02:00', standardOffset: '+01:00', summerTime: true });
    expect(gotoInitInfo(T, { ...STRASBOURG, elevationM: null, timeZone: 'UTC' })).toMatchObject({
      localTime: '20:34:07',
      utcOffset: '+00:00',
      elevationFt: null,
    });
  });

  it('changes the local date at local midnight, not at UTC midnight', () => {
    const lateUtc = Date.UTC(2026, 11, 31, 23, 30);
    expect(gotoInitInfo(lateUtc, { ...STRASBOURG, timeZone: 'Europe/Paris' }).dateDmy).toBe(
      '01/01/2027',
    );
    expect(gotoInitInfo(lateUtc, { ...STRASBOURG, timeZone: 'Europe/Paris' }).localTime12).toBe(
      '12:30:00 AM',
    );
  });
});

describe('precise clock', () => {
  it('runs on the device clock until a sample comes, then on the sample', () => {
    let device = 1_000_000;
    let mono = 50;
    const clock = createPreciseClock({ deviceNow: () => device, monotonicNow: () => mono });
    expect(clock.source()).toBe('device');
    expect(clock.now()).toBe(1_000_000);
    expect(clock.uncertaintyMs()).toBeNull();

    // The device runs 420 ms fast.
    expect(clock.apply({ source: 'ntp', utcMs: 999_580, monotonicMs: 50, uncertaintyMs: 15 })).toBe(
      true,
    );
    expect(clock.now()).toBe(999_580);
    expect(clock.deviceOffsetMs()).toBe(420);
    // Both move on together: the corrected time follows the counter.
    device += 1000;
    mono += 1000;
    expect(clock.now()).toBe(1_000_580);
    // The counter stopped while the device slept for an hour: the sample no longer holds, the device clock is used.
    device += 3_600_000;
    expect(clock.now()).toBe(device);
    expect(clock.source()).toBe('device');
  });

  it('takes a sample of the same source that disagrees by more than both uncertainties', () => {
    const clock = createPreciseClock({ deviceNow: () => 0, monotonicNow: () => 0 });
    clock.apply({ source: 'ntp', utcMs: 100, monotonicMs: 0, uncertaintyMs: 3 });
    // Worse and agreeing: refused.
    expect(clock.apply({ source: 'ntp', utcMs: 104, monotonicMs: 0, uncertaintyMs: 20 })).toBe(
      false,
    );
    // Worse but 400 ms away: the kept time was off.
    expect(clock.apply({ source: 'ntp', utcMs: 500, monotonicMs: 0, uncertaintyMs: 20 })).toBe(
      true,
    );
    expect(clock.now()).toBe(500);
  });

  it('never replaces a better source by a worse one', () => {
    const clock = createPreciseClock({ deviceNow: () => 0, monotonicNow: () => 0 });
    clock.apply({ source: 'gnssRaw', utcMs: 10, monotonicMs: 0, uncertaintyMs: 1 });
    expect(clock.apply({ source: 'ntp', utcMs: 20, monotonicMs: 0, uncertaintyMs: 5 })).toBe(false);
    expect(clock.now()).toBe(10);
    expect(clock.apply({ source: 'gnssFix', utcMs: 30, monotonicMs: 0, uncertaintyMs: 50 })).toBe(
      false,
    );
    expect(clock.apply({ source: 'gnssRaw', utcMs: 40, monotonicMs: 0, uncertaintyMs: 1 })).toBe(
      true,
    );
    expect(clock.now()).toBe(40);
  });

  it('keeps the time server when a GPS fix disagrees with it (the fix is the likelier wrong)', () => {
    const clock = createPreciseClock({ deviceNow: () => 0, monotonicNow: () => 0 });
    clock.apply({ source: 'ntp', utcMs: 1000, monotonicMs: 0, uncertaintyMs: 9 });
    // A fix dated by its delivery, 909 ms late.
    expect(clock.apply({ source: 'gnssFix', utcMs: 91, monotonicMs: 0, uncertaintyMs: 1000 })).toBe(
      false,
    );
    expect(clock.source()).toBe('ntp');
    expect(clock.now()).toBe(1000);
    // The raw satellite time too, when it is 630 ms off; when it agrees, it refines the time.
    expect(clock.apply({ source: 'gnssRaw', utcMs: 370, monotonicMs: 0, uncertaintyMs: 35 })).toBe(
      false,
    );
    expect(clock.apply({ source: 'gnssRaw', utcMs: 1003, monotonicMs: 0, uncertaintyMs: 2 })).toBe(
      true,
    );
    expect(clock.now()).toBe(1003);
  });

  it('writes a client request and reads the server reply', () => {
    const sent = Date.UTC(2026, 10, 29, 20, 0, 0, 0);
    const request = ntpRequest(sent);
    expect(request).toHaveLength(NTP_PACKET_BYTES);
    expect(request[0]).toBe(0x23); // version 4, client mode

    // A server 500 ms ahead, 40 ms of network delay each way, 2 ms of processing.
    const reply = new Uint8Array(NTP_PACKET_BYTES);
    reply[0] = 0x24; // version 4, server mode
    reply[1] = 2; // stratum
    reply.set(request.subarray(40, 48), 24); // origin = our transmit time
    const view = new DataView(reply.buffer);
    const put = (at: number, unixMs: number) => {
      view.setUint32(at, Math.floor(unixMs / 1000) + 2_208_988_800);
      view.setUint32(at + 4, Math.round(((unixMs % 1000) / 1000) * 2 ** 32));
    };
    put(32, sent + 40 + 500);
    put(40, sent + 42 + 500);
    const result = readNtpReply(reply, sent, sent + 82);
    expect(result.offsetMs).toBeCloseTo(500, 0);
    expect(result.delayMs).toBeCloseTo(80, 0);
    expect(ntpSample(result, sent + 82, 1000)).toEqual({
      source: 'ntp',
      utcMs: expect.closeTo(sent + 582, 0),
      monotonicMs: 1000,
      uncertaintyMs: expect.closeTo(40, 0),
    });

    reply[1] = 0;
    expect(() => readNtpReply(reply, sent, sent + 82)).toThrow(/not synchronised/);
    reply[1] = 2;
    expect(() => readNtpReply(reply, sent + 5000, sent + 82)).toThrow(/another request/);
    reply[0] = 0x23;
    expect(() => readNtpReply(reply, sent, sent + 82)).toThrow(/Not an NTP server/);
  });

  it('formats the offset of the device clock', () => {
    expect(formatOffset(420)).toBe('+420 ms');
    expect(formatOffset(-480)).toBe('−480 ms');
    expect(formatOffset(3215)).toBe('+3,21 s');
    expect(formatOffset(3215, '.')).toBe('+3.21 s');
    expect(formatOffset(-12_340)).toBe('−12,3 s');
  });
});
