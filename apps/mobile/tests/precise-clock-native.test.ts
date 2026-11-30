import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises } from '@vue/test-utils';
import { configureStorage, createMemoryStore } from '@myastrosky/core/platform/storage';
import { setBackend } from '@myastrosky/app-state/backend';
import { setClockFeed, usePreciseClockStore } from '@myastrosky/app-state/stores/precise-clock';
import {
  BRIDGE_DELAY_MS,
  startNativeClock,
  toClockSample,
  type NativeClockSample,
  type PreciseClockPlugin,
} from '../src/precise-clock-native';

function fakePlugin() {
  let listener: ((s: NativeClockSample) => void) | null = null;
  const remove = vi.fn(async () => undefined);
  const plugin = {
    start: vi.fn(async () => undefined),
    stop: vi.fn(async () => undefined),
    addListener: vi.fn(async (_event: 'sample', l: (s: NativeClockSample) => void) => {
      listener = l;
      return { remove };
    }),
  };
  return { plugin, remove, send: (s: NativeClockSample) => listener?.(s) };
}

beforeEach(() => {
  configureStorage(createMemoryStore());
  setActivePinia(createPinia());
  setBackend({} as never);
  setClockFeed(null);
});

describe("the phone's native precise clock", () => {
  it('reads a sample on the page clock as it arrives, its uncertainty raised by the bridge delay', () => {
    expect(
      toClockSample({ source: 'gnssRaw', utcNowMs: 1_000_000, uncertaintyMs: 1 }, 5000),
    ).toEqual({
      source: 'gnssRaw',
      utcMs: 1_000_000,
      monotonicMs: 5000,
      uncertaintyMs: 1 + BRIDGE_DELAY_MS,
    });
  });

  it('starts the plugin while the clock is in use, feeds its samples to the store, and stops it after', async () => {
    const { plugin, remove, send } = fakePlugin();
    startNativeClock(plugin as unknown as PreciseClockPlugin);
    const clock = usePreciseClockStore();
    clock.setMode('precise');
    const release = clock.use();
    await flushPromises();
    expect(plugin.start).toHaveBeenCalledTimes(1);
    expect(clock.source).toBe('device');

    // The phone's clock 3 s ahead of the satellites.
    send({ source: 'gnssRaw', utcNowMs: Date.now() - 3000, uncertaintyMs: 1 });
    expect(clock.source).toBe('gnssRaw');
    expect(clock.deviceOffsetMs).toBeGreaterThan(2900);
    expect(clock.deviceOffsetMs).toBeLessThan(3100);

    release();
    await flushPromises();
    expect(remove).toHaveBeenCalled();
    expect(plugin.stop).toHaveBeenCalledTimes(1);
  });
});
