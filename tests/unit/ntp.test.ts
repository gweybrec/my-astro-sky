// @vitest-environment node
/**
 * The server's time-server lookup (`server/ntp.ts`): servers tried in order, the answer kept for a minute.
 * No network: the exchange itself is a fake.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NTP_SERVERS, forgetClockOffset, machineClockOffset } from '../../server/ntp';

describe('machineClockOffset', () => {
  beforeEach(() => forgetClockOffset());

  it('asks the next server when one fails, and keeps the answer for a minute', async () => {
    let now = 1_000_000;
    const query = vi.fn(async (host: string) => {
      if (host === NTP_SERVERS[0]) throw new Error('timeout');
      return { offsetMs: -420, delayMs: 30 };
    });
    expect(await machineClockOffset(query, () => now)).toEqual({ offsetMs: -420, delayMs: 30 });
    expect(query.mock.calls.map(([h]) => h)).toEqual([...NTP_SERVERS]);

    now += 30_000;
    await machineClockOffset(query, () => now);
    expect(query).toHaveBeenCalledTimes(2);

    now += 31_000;
    await machineClockOffset(query, () => now);
    expect(query).toHaveBeenCalledTimes(4);
  });

  it('fails with the last error when no server answers', async () => {
    const query = vi.fn(async () => {
      throw new Error('offline');
    });
    await expect(machineClockOffset(query)).rejects.toThrow('offline');
  });
});
