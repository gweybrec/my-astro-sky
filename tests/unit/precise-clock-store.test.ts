/**
 * The goto page's clock store: the device or the precise clock (remembered), samples from the backend's online
 * clock and from a platform feed, nothing asked while no page shows the clock.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { setBackend } from '@myastrosky/app-state/backend';
import {
  CLOCK_MODE_KEY,
  setClockFeed,
  usePreciseClockStore,
} from '@myastrosky/app-state/stores/precise-clock';
import { configureStorage, createMemoryStore, storage } from '@myastrosky/core/platform/storage';
import type { Backend } from '@myastrosky/core/backend';
import type { ClockSample } from '@myastrosky/core/precise-clock';

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('precise clock store', () => {
  let sample: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    setActivePinia(createPinia());
    configureStorage(createMemoryStore());
    setClockFeed(null);
    sample = vi.fn(async (): Promise<ClockSample> => ({
      source: 'ntp',
      utcMs: Date.now() - 420,
      monotonicMs: performance.now(),
      uncertaintyMs: 12,
    }));
    setBackend({ clock: { sample } } as unknown as Backend);
  });
  afterEach(() => setClockFeed(null));

  it('asks nothing until a page shows the clock, then corrects the time', async () => {
    const store = usePreciseClockStore();
    expect(store.mode).toBe('precise');
    expect(sample).not.toHaveBeenCalled();
    const stop = store.use();
    await flush();
    expect(sample).toHaveBeenCalledOnce();
    expect(store.source).toBe('ntp');
    expect(store.deviceOffsetMs).toBeGreaterThan(400);
    expect(store.deviceOffsetMs).toBeLessThan(440);
    expect(store.uncertaintyMs).toBe(12);
    expect(Date.now() - store.nowMs()).toBeGreaterThan(400);
    stop();
  });

  it('shows the device clock in device mode, and remembers the choice', async () => {
    const store = usePreciseClockStore();
    const stop = store.use();
    await flush();
    store.setMode('device');
    expect(storage().get(CLOCK_MODE_KEY)).toBe('device');
    expect(Math.abs(store.nowMs() - Date.now())).toBeLessThan(5);
    stop();
    setActivePinia(createPinia());
    expect(usePreciseClockStore().mode).toBe('device');
  });

  it('reports a failed online clock and keeps the device time', async () => {
    sample.mockRejectedValue(new Error('offline'));
    const store = usePreciseClockStore();
    const stop = store.use();
    await flush();
    expect(store.failed).toBe(true);
    expect(store.waiting).toBe(true);
    expect(store.source).toBe('device');
    stop();
  });

  it("takes the platform feed's samples and stops it when the page closes", async () => {
    setBackend({} as Backend);
    const stopFeed = vi.fn();
    let push: ((s: ClockSample) => void) | null = null;
    setClockFeed((p) => {
      push = p;
      return stopFeed;
    });
    const store = usePreciseClockStore();
    const stop = store.use();
    push!({
      source: 'gnssRaw',
      utcMs: Date.now() + 800,
      monotonicMs: performance.now(),
      uncertaintyMs: 1,
    });
    expect(store.source).toBe('gnssRaw');
    expect(store.deviceOffsetMs).toBeLessThan(-790);
    stop();
    expect(stopFeed).toHaveBeenCalledOnce();
  });
});
