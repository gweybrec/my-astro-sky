// The phone's precise clock, through the app's Android plugin (PreciseClockPlugin.java): an online time server and the
// satellites' time, measured natively and sent as samples while the goto initialisation page shows the clock.

import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { ClockSample } from '@myastrosky/core/precise-clock';
import { reportError } from '@myastrosky/core/platform/error-hook';
import { setClockFeed } from '@myastrosky/app-state/stores/precise-clock';

/** A sample as the plugin sends it: the UTC time at the moment it was sent. */
export interface NativeClockSample {
  source: ClockSample['source'];
  utcNowMs: number;
  uncertaintyMs: number;
}

export interface PreciseClockPlugin {
  start(): Promise<void>;
  stop(): Promise<void>;
  addListener(
    event: 'sample',
    listener: (sample: NativeClockSample) => void,
  ): Promise<PluginListenerHandle>;
}

export const PreciseClock = registerPlugin<PreciseClockPlugin>('PreciseClock');

/** The time the sample takes to reach the page, added to its uncertainty, in ms. */
export const BRIDGE_DELAY_MS = 2;

const monotonic = (): number => performance.now();

/** The plugin's sample as the clock store takes it, read on the page's monotonic clock as it arrives. */
export function toClockSample(s: NativeClockSample, receivedAt = monotonic()): ClockSample {
  return {
    source: s.source,
    utcMs: s.utcNowMs,
    monotonicMs: receivedAt,
    uncertaintyMs: s.uncertaintyMs + BRIDGE_DELAY_MS,
  };
}

/** Called once at start-up on the phone: the clock store gets its samples from the plugin while it is in use. */
export function startNativeClock(plugin: PreciseClockPlugin = PreciseClock): void {
  setClockFeed((push) => {
    let handle: PluginListenerHandle | null = null;
    let stopped = false;
    void plugin
      .addListener('sample', (s) => push(toClockSample(s)))
      .then((h) => {
        handle = h;
        if (stopped) void h.remove();
        return plugin.start();
      })
      .catch((error) => reportError('precise_clock_native_failed', error));
    return () => {
      stopped = true;
      void handle?.remove();
      plugin.stop().catch((error) => reportError('precise_clock_native_failed', error));
    };
  });
}
