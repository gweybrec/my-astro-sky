import { defineStore } from 'pinia';
import { ref } from 'vue';
import {
  createPreciseClock,
  type ClockSample,
  type ClockSource,
  type PreciseClock,
} from '@myastrosky/core/precise-clock';
import { storage } from '@myastrosky/core/platform/storage';
import { reportError } from '@myastrosky/core/platform/error-hook';
import { getBackend } from '../backend';

/** The clock the goto page shows: the device's, or the precise one. Remembered. */
export type ClockMode = 'device' | 'precise';
export const CLOCK_MODE_KEY = 'goto-clock-mode';
/** How often the precise clock asks again while it is on, in ms. */
const RESYNC_MS = 60_000;

/**
 * A source of precise time samples a platform adds (the phone: an online time server and its satellite receiver,
 * through native code). It calls `push` with each sample; it returns a function that stops it.
 */
export type ClockFeed = (push: (sample: ClockSample) => void) => () => void;
let platformFeed: ClockFeed | null = null;

/** Called once at start-up by a platform that has its own precise time source. */
export function setClockFeed(feed: ClockFeed | null): void {
  platformFeed = feed;
}

const monotonic = (): number =>
  typeof performance !== 'undefined' ? performance.now() : Date.now();

/**
 * The time of the goto initialisation page. In 'precise' mode it is fed samples from the backend's online clock
 * (desktop) and from the platform's feed (phone), and keeps the best one (see `precise-clock.ts`); in 'device'
 * mode it is the device clock. `nowMs()` is read on every tick of the page.
 */
export const usePreciseClockStore = defineStore('preciseClock', () => {
  const mode = ref<ClockMode>(storage().get(CLOCK_MODE_KEY) === 'device' ? 'device' : 'precise');
  const source = ref<ClockSource>('device');
  const deviceOffsetMs = ref(0);
  const uncertaintyMs = ref<number | null>(null);
  /** True while no precise source has answered yet in 'precise' mode. */
  const waiting = ref(false);
  /** True when the last attempt to reach the online clock failed. */
  const failed = ref(false);

  let clock: PreciseClock = createPreciseClock({ deviceNow: Date.now, monotonicNow: monotonic });
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopFeed: (() => void) | null = null;
  let users = 0;

  function refresh(): void {
    source.value = clock.source();
    deviceOffsetMs.value = clock.deviceOffsetMs();
    uncertaintyMs.value = clock.uncertaintyMs();
    waiting.value = mode.value === 'precise' && clock.source() === 'device';
  }

  function push(sample: ClockSample): void {
    if (clock.apply(sample)) refresh();
  }

  async function syncOnce(): Promise<void> {
    const online = getBackend().clock;
    if (!online) return;
    try {
      push(await online.sample());
      failed.value = false;
    } catch (err) {
      failed.value = true;
      reportError('clock_sync_failed', err);
    }
  }

  function schedule(): void {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      void syncOnce().finally(() => {
        if (mode.value === 'precise' && users > 0) schedule();
      });
    }, RESYNC_MS);
  }

  function startSources(): void {
    if (mode.value !== 'precise' || users === 0) return;
    // A fresh clock each time: a sample from an earlier session may be far off by now.
    clock = createPreciseClock({ deviceNow: Date.now, monotonicNow: monotonic });
    refresh();
    void syncOnce();
    schedule();
    if (platformFeed && !stopFeed) stopFeed = platformFeed(push);
  }

  function stopSources(): void {
    if (timer) clearTimeout(timer);
    timer = null;
    stopFeed?.();
    stopFeed = null;
  }

  /** A page that shows the clock calls this when it opens; the returned function when it closes. */
  function use(): () => void {
    users++;
    if (users === 1) startSources();
    return () => {
      users = Math.max(0, users - 1);
      if (users === 0) stopSources();
    };
  }

  function setMode(next: ClockMode): void {
    if (mode.value === next) return;
    mode.value = next;
    storage().set(CLOCK_MODE_KEY, next);
    stopSources();
    if (next === 'precise') startSources();
    refresh();
  }

  /** The time to show, in ms since the epoch. */
  function nowMs(): number {
    if (mode.value !== 'precise') return Date.now();
    const t = clock.now();
    // The clock dropped its sample (the device slept with the page open): say so, and ask for a new one at once.
    if (clock.source() !== source.value) {
      refresh();
      if (clock.source() === 'device' && users > 0) {
        void syncOnce();
        schedule();
      }
    }
    return t;
  }

  return {
    mode,
    source,
    deviceOffsetMs,
    uncertaintyMs,
    waiting,
    failed,
    use,
    setMode,
    nowMs,
    push,
  };
});
