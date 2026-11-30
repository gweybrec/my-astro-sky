/**
 * Asks an online time server (NTP over UDP) how far this machine's clock is off. Only the request leaves the
 * machine: a 48-byte packet holding the local time, nothing about the user. The answer is kept for a minute so a
 * page that asks every few seconds does not query the server each time.
 */
import dgram from 'node:dgram';
import { ntpRequest, readNtpReply, type NtpResult } from '@myastrosky/core/precise-clock';

/** The servers asked, in order, until one answers. */
export const NTP_SERVERS = ['pool.ntp.org', 'time.google.com'] as const;
const NTP_PORT = 123;
const TIMEOUT_MS = 2500;
const KEEP_MS = 60_000;

/** One exchange with `host`; rejects on a timeout or an invalid reply. */
export function queryNtp(host: string, timeoutMs = TIMEOUT_MS): Promise<NtpResult> {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    let sentAt = 0;
    const done = (fn: () => void): void => {
      clearTimeout(timer);
      socket.close();
      fn();
    };
    const timer = setTimeout(
      () => done(() => reject(new Error(`NTP server ${host} did not answer`))),
      timeoutMs,
    );
    socket.once('error', (err) => done(() => reject(err)));
    socket.once('message', (msg) => {
      const receivedAt = Date.now();
      done(() => {
        try {
          resolve(readNtpReply(new Uint8Array(msg), sentAt, receivedAt));
        } catch (err) {
          reject(err);
        }
      });
    });
    sentAt = Date.now();
    socket.send(ntpRequest(sentAt), NTP_PORT, host, (err) => {
      if (err) done(() => reject(err));
    });
  });
}

let kept: { result: NtpResult; at: number } | null = null;

/**
 * The offset of this machine's clock from true time (the first server that answers), kept for a minute.
 * Rejects when no server answers.
 */
export async function machineClockOffset(
  query: (host: string) => Promise<NtpResult> = queryNtp,
  now: () => number = Date.now,
): Promise<NtpResult> {
  if (kept && now() - kept.at < KEEP_MS) return kept.result;
  let lastError: unknown = new Error('No NTP server');
  for (const host of NTP_SERVERS) {
    try {
      const result = await query(host);
      kept = { result, at: now() };
      return result;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

/** Forgets the kept answer (tests). */
export function forgetClockOffset(): void {
  kept = null;
}
