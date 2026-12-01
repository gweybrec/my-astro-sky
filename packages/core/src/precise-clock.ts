/**
 * A clock more precise than the device's, for setting a goto mount's time. It is fed time samples from better
 * sources (an online time server over NTP, the phone's satellite receiver) and keeps the best one: a sample ties a
 * true UTC time to a reading of a monotonic counter (one that never jumps when the device clock is changed), so the
 * corrected time stays right between samples. A source never replaces a better one, so a later poorer sample
 * cannot spoil the time.
 *
 * Pure code: the platform supplies the two counters and does the network or satellite part.
 */

/** Where a time came from, worst first. */
export type ClockSource = 'device' | 'gnssFix' | 'ntp' | 'gnssRaw';

const RANK: Record<ClockSource, number> = { device: 0, gnssFix: 1, ntp: 2, gnssRaw: 3 };

/** One measurement: the true UTC time (ms) at a reading of the monotonic counter (ms), and how sure it is. */
export interface ClockSample {
  source: Exclude<ClockSource, 'device'>;
  utcMs: number;
  monotonicMs: number;
  /** Half the width of the range the true time is in, in ms. */
  uncertaintyMs: number;
}

export interface PreciseClock {
  /** The corrected UTC time in ms (the device's own while no sample was taken). */
  now(): number;
  /** The source in use. */
  source(): ClockSource;
  /** How far the device clock is ahead of the corrected time, in ms (positive: the device runs fast). */
  deviceOffsetMs(): number;
  /** The uncertainty of the source in use, in ms; null for the device clock (unknown). */
  uncertaintyMs(): number | null;
  /** Takes a sample when it is at least as good as the one in use (better source, or same source and not worse). */
  apply(sample: ClockSample): boolean;
}

export function createPreciseClock(deps: {
  /** The device clock, ms since the epoch. */
  deviceNow: () => number;
  /** A counter in ms that only moves forward (e.g. `performance.now()`). */
  monotonicNow: () => number;
}): PreciseClock {
  let anchor: ClockSample | null = null;
  /** How far the device clock was ahead of the corrected time when the anchor was taken. */
  let anchorDeviceOffset = 0;
  /**
   * The anchor no longer holds when the device clock and the counter have parted by more than this: the counter
   * stopped while the device slept (or the device clock was set). Device clocks drift far less in a session.
   */
  const STALE_MS = 1000;
  const corrected = (a: ClockSample) => a.utcMs + (deps.monotonicNow() - a.monotonicMs);
  /** The anchor, dropped first when it went stale: the device clock is used until the next sample. */
  const current = (): ClockSample | null => {
    if (anchor && Math.abs(deps.deviceNow() - corrected(anchor) - anchorDeviceOffset) > STALE_MS) {
      anchor = null;
    }
    return anchor;
  };
  const now = (): number => {
    const a = current();
    return a ? corrected(a) : deps.deviceNow();
  };
  return {
    now,
    source: () => current()?.source ?? 'device',
    deviceOffsetMs: () => (current() ? deps.deviceNow() - now() : 0),
    uncertaintyMs: () => current()?.uncertaintyMs ?? null,
    apply(sample) {
      if (!Number.isFinite(sample.utcMs) || !Number.isFinite(sample.monotonicMs)) return false;
      const a = current();
      if (a) {
        const better = RANK[sample.source] > RANK[a.source];
        const same = RANK[sample.source] === RANK[a.source];
        // A sample of the same source that disagrees with the time kept by more than both uncertainties shows the
        // anchor is off. A worse source never replaces a better one, even when it disagrees: it is the likelier wrong.
        const kept = a.utcMs + (sample.monotonicMs - a.monotonicMs);
        const disagrees =
          Math.abs(sample.utcMs - kept) > sample.uncertaintyMs + a.uncertaintyMs + 5;
        const notWorse = sample.uncertaintyMs <= a.uncertaintyMs * 1.5;
        if (!better && !(same && (notWorse || disagrees))) return false;
        // The time server's bound is sound (half the round trip); the satellites' rests on what the phone's receiver
        // reports. When they disagree, the satellites' sample is the one held wrong.
        if (better && a.source === 'ntp' && disagrees) return false;
      }
      anchor = sample;
      anchorDeviceOffset =
        deps.deviceNow() - (sample.utcMs + (deps.monotonicNow() - sample.monotonicMs));
      return true;
    },
  };
}

// ─── NTP (RFC 5905, client mode) ────────────────────────────────────────────

/** Seconds from 1900-01-01 (NTP's epoch) to 1970-01-01. */
const NTP_UNIX_OFFSET_S = 2_208_988_800;
export const NTP_PACKET_BYTES = 48;

function writeTimestamp(view: DataView, at: number, unixMs: number): void {
  const seconds = Math.floor(unixMs / 1000) + NTP_UNIX_OFFSET_S;
  const fraction = Math.round(((unixMs % 1000) / 1000) * 2 ** 32);
  view.setUint32(at, seconds >>> 0);
  view.setUint32(at + 4, Math.min(fraction, 2 ** 32 - 1) >>> 0);
}

function readTimestamp(view: DataView, at: number): number {
  const seconds = view.getUint32(at);
  const fraction = view.getUint32(at + 4);
  return (seconds - NTP_UNIX_OFFSET_S) * 1000 + (fraction / 2 ** 32) * 1000;
}

/** A client request: version 4, client mode, `sentAtMs` (device clock) as the transmit time. */
export function ntpRequest(sentAtMs: number): Uint8Array {
  const bytes = new Uint8Array(NTP_PACKET_BYTES);
  bytes[0] = (0 << 6) | (4 << 3) | 3;
  writeTimestamp(new DataView(bytes.buffer), 40, sentAtMs);
  return bytes;
}

export interface NtpResult {
  /** How far the server's clock is ahead of the local one, in ms. */
  offsetMs: number;
  /** The round trip spent on the network, in ms. */
  delayMs: number;
}

/**
 * Reads a server reply. `sentAtMs` and `receivedAtMs` are the local clock when the request left and the reply
 * arrived. Throws when the reply is not a valid server answer (wrong mode, kiss-of-death, unsynchronised, or not
 * the answer to this request).
 */
export function readNtpReply(reply: Uint8Array, sentAtMs: number, receivedAtMs: number): NtpResult {
  if (reply.length < NTP_PACKET_BYTES) throw new Error('NTP reply too short');
  const view = new DataView(reply.buffer, reply.byteOffset, reply.byteLength);
  const mode = reply[0] & 7;
  const leap = reply[0] >> 6;
  const stratum = reply[1];
  if (mode !== 4) throw new Error('Not an NTP server reply');
  if (stratum === 0 || leap === 3) throw new Error('NTP server not synchronised');
  const origin = readTimestamp(view, 24);
  if (Math.abs(origin - sentAtMs) > 1) throw new Error('NTP reply to another request');
  const received = readTimestamp(view, 32);
  const transmitted = readTimestamp(view, 40);
  return {
    offsetMs: (received - sentAtMs + (transmitted - receivedAtMs)) / 2,
    delayMs: receivedAtMs - sentAtMs - (transmitted - received),
  };
}

/** A time sample from an NTP exchange, at the monotonic reading taken when the reply arrived. */
export function ntpSample(
  result: NtpResult,
  receivedAtDeviceMs: number,
  receivedAtMonotonicMs: number,
): ClockSample {
  return {
    source: 'ntp',
    utcMs: receivedAtDeviceMs + result.offsetMs,
    monotonicMs: receivedAtMonotonicMs,
    uncertaintyMs: Math.max(1, Math.abs(result.delayMs) / 2),
  };
}

/**
 * The offset as shown to the user: `+0.42 s`, `−480 ms`, rounded to the precision that means something. Decimals keep a
 * dot in every language, as everywhere in the app.
 */
export function formatOffset(ms: number): string {
  const sign = ms < 0 ? '−' : '+';
  const abs = Math.abs(ms);
  if (abs < 1000) return `${sign}${Math.round(abs)} ms`;
  return `${sign}${(abs / 1000).toFixed(abs < 10_000 ? 2 : 1)} s`;
}
