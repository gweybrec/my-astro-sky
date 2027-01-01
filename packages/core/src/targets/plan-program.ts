// The programme of a plan's night: its observation windows in time order, whatever target or mosaic they belong to. Shown
// over the plan's targets on the desktop and the phone.
import type { ObservationWindow } from '../domain/plans';
import {
  formatWindowDuration,
  fracToClock,
  framesInWindow,
  windowDurationMs,
} from '../observation-windows';
import type { PlanTargetInfo } from './plan';

export interface PlanProgramLine {
  window: ObservationWindow;
  /** The plan entry's id, or the mosaic's id. */
  itemId: string;
  isMosaic: boolean;
  name: string;
  /** The target's catalogue name, when its name is not that already; empty for a mosaic. */
  catalogId: string;
  from: string;
  to: string;
  /** "2h54". */
  duration: string;
  /** "57 × 180 s", empty without an exposure time. */
  frames: string;
}

interface Item {
  id: string;
  mosaicId?: string | null;
  observationWindows?: readonly ObservationWindow[];
}

/** The windows of the plan's items found in `infos` (an item whose target is not known has no name to show). */
export function planProgram(
  plan: { entries: readonly Item[]; mosaics?: readonly Item[] },
  night: { win: { start: Date; end: Date }; infos: readonly PlanTargetInfo[] },
): PlanProgramLine[] {
  const { win } = night;
  const span = win.end.getTime() - win.start.getTime();
  const infoById = new Map(night.infos.map((i) => [i.entryId, i]));
  const lines: PlanProgramLine[] = [];
  const add = (item: Item, isMosaic: boolean) => {
    const dso = infoById.get(item.id)?.dso;
    if (!dso) return;
    const catalog = dso.catalogs?.[0] ?? '';
    const name = dso.displayName || catalog || dso.id;
    for (const w of item.observationWindows ?? []) {
      const frames = framesInWindow(w, span);
      lines.push({
        window: w,
        itemId: item.id,
        isMosaic,
        name,
        catalogId: isMosaic || catalog === name ? '' : catalog,
        from: fracToClock(w.startFrac, win),
        to: fracToClock(w.endFrac, win),
        duration: formatWindowDuration(windowDurationMs(w, span)),
        frames: frames === null ? '' : `${frames} × ${w.frameSeconds} s`,
      });
    }
  };
  for (const e of plan.entries) if (!e.mosaicId) add(e, false);
  for (const m of plan.mosaics ?? []) add(m, true);
  return lines.sort(
    (a, b) => a.window.startFrac - b.window.startFrac || a.window.endFrac - b.window.endFrac,
  );
}
