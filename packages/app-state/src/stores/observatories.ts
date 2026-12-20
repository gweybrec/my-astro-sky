import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import {
  createObservatory,
  deleteObservatoryAPI,
  getGroundElevation,
  getObservatories,
  updateObservatory,
  updatePlanObservatoryAPI,
} from '../api';
import type { ObservatoryChanges, ObservatoryData, ObservatoryInput } from '../api';
import type { HorizonProfile } from '@myastrosky/core/horizon-io';
import { reportError } from '@myastrosky/core/platform/error-hook';
import { storage } from '@myastrosky/core/platform/storage';
import { readExactObserverLocation } from '@myastrosky/core/observer-location';
import { planObservatoryMigration } from '@myastrosky/core/observatory-site';
import { usePlansStore } from './plans';

/** Set once the single location of earlier versions has been turned into observatories. */
export const OBSERVATORIES_MIGRATED_KEY = 'observatories-migrated-v1';
/** Set when this device starts that move: one that stopped half-way is resumed at the next start. */
export const OBSERVATORIES_MIGRATING_KEY = 'observatories-migrating-v1';

/**
 * The user's observatories (named observing sites), shared by the settings, the Targets search, the sky map,
 * the plans and the photo editors. Mutations call the backend then refresh the list. A new observatory, or one
 * moved while its elevation was not typed by hand, gets its ground elevation looked up (this sends the position
 * to the elevation tiles' server); a failed lookup leaves the elevation empty and is reported, never thrown.
 * Screens that keep an observatory's position (the sky map, the Targets search) follow a change through `onChanged`.
 */
export const useObservatoriesStore = defineStore('observatories', () => {
  const observatories = ref<ObservatoryData[]>([]);
  const loaded = ref(false);
  const listeners = new Set<(o: ObservatoryData) => void>();

  /** Calls `fn` with an observatory each time one is changed; returns the function that stops it. */
  function onChanged(fn: (o: ObservatoryData) => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function notify(o: ObservatoryData | undefined) {
    if (!o) return;
    for (const fn of listeners) {
      try {
        fn(o);
      } catch (err) {
        reportError('observatory_change_listener_failed', err);
      }
    }
  }

  const byId = computed(() => {
    const m = new Map<string, ObservatoryData>();
    for (const o of observatories.value) m.set(o.id, o);
    return m;
  });

  async function load(): Promise<void> {
    try {
      observatories.value = await getObservatories();
      loaded.value = true;
    } catch (err) {
      reportError('observatories_load_failed', err);
    }
  }

  async function ensureLoaded(): Promise<void> {
    if (!loaded.value) await load();
  }

  /** Looks the ground elevation up and stores it, unless the user typed one meanwhile. */
  async function fillElevation(id: string, lat: number, lon: number): Promise<void> {
    try {
      const elevationM = await getGroundElevation(lat, lon);
      const current = byId.value.get(id);
      if (current?.elevationManual) return;
      await updateObservatory(id, { elevationM });
      await load();
      notify(byId.value.get(id));
    } catch (err) {
      reportError('observatory_elevation_failed', err, { id });
    }
  }

  /** Creates an observatory and returns its id; its elevation is looked up after, unless one was given. */
  async function create(input: ObservatoryInput): Promise<string> {
    const { id } = await createObservatory(input);
    await load();
    if (!input.elevationManual && (input.elevationM === undefined || input.elevationM === null)) {
      await fillElevation(id, input.lat, input.lon);
    }
    return id;
  }

  /**
   * Changes an observatory; a move recomputes the elevation unless it was typed by hand or comes with the change
   * (the editor looks it up while the position is typed).
   */
  async function update(id: string, changes: ObservatoryChanges): Promise<void> {
    const before = byId.value.get(id);
    await updateObservatory(id, changes);
    await load();
    const after = byId.value.get(id);
    const moved = !!before && !!after && (before.lat !== after.lat || before.lon !== after.lon);
    if (moved && after) await usePlansStore().followObservatory(after);
    notify(after);
    const elevationGiven = typeof changes.elevationM === 'number';
    if (
      after &&
      !after.elevationManual &&
      !elevationGiven &&
      (moved || changes.elevationManual === false)
    ) {
      await fillElevation(id, after.lat, after.lon);
    }
  }

  /** Stores an observatory's terrain horizon (null: none), kept with it in the data and in backups. */
  async function setHorizon(id: string, horizon: HorizonProfile | null): Promise<void> {
    await updateObservatory(id, { horizon });
    observatories.value = observatories.value.map((o) => (o.id === id ? { ...o, horizon } : o));
  }

  /** Looks the elevation up again and clears the "typed by hand" mark. */
  async function recomputeElevation(id: string): Promise<void> {
    const o = byId.value.get(id);
    if (!o) return;
    await updateObservatory(id, { elevationManual: false });
    await load();
    await fillElevation(id, o.lat, o.lon);
  }

  let ordering: Promise<void> = Promise.resolve();

  /**
   * Puts the observatories in the order of `ids`. The lists show it at once and it is saved after; two orders given
   * one after the other are saved one after the other. A save that fails brings the stored order back and throws.
   */
  function reorder(ids: readonly string[]): Promise<void> {
    const named = ids.flatMap((id) => byId.value.get(id) ?? []);
    const others = observatories.value.filter((o) => !ids.includes(o.id));
    const next = [...named, ...others];
    const moved = next.flatMap((o, position) =>
      o.position === position ? [] : [{ id: o.id, position }],
    );
    observatories.value = next.map((o, position) => ({ ...o, position }));
    const save = async () => {
      try {
        for (const { id, position } of moved) await updateObservatory(id, { position });
      } catch (err) {
        await load();
        throw err;
      }
    };
    const saved = ordering.then(save);
    ordering = saved.catch(() => {});
    return saved;
  }

  async function remove(id: string): Promise<void> {
    await deleteObservatoryAPI(id);
    await load();
  }

  /**
   * Once: the single location of earlier versions becomes an observatory named `mainName`, and every plan is linked
   * to the observatory at its place (created and named after the plan when needed; a plan with no place of its own
   * goes to the main one). Nothing happens while the plans could not be read (`plansLoaded` false): the move is
   * tried again at the next start. A move that stopped half-way resumes, reusing the observatories it made. Returns
   * null when the move did not run, else the id of the main observatory (null when there was no location).
   */
  async function migrateLegacyLocation(
    plans: readonly {
      id: string;
      name: string;
      observatoryId?: string | null;
      lat: number | null;
      lon: number | null;
    }[],
    mainName: string,
    plansLoaded = true,
  ): Promise<{ mainId: string | null } | null> {
    if (storage().get(OBSERVATORIES_MIGRATED_KEY)) return null;
    if (!plansLoaded) return null;
    await load();
    if (!loaded.value) return null;
    // Observatories this device did not start making (a restored backup, another app on the same data): nothing to
    // move here.
    if (observatories.value.length > 0 && !storage().get(OBSERVATORIES_MIGRATING_KEY)) {
      storage().set(OBSERVATORIES_MIGRATED_KEY, '1');
      return null;
    }
    storage().set(OBSERVATORIES_MIGRATING_KEY, '1');
    const plan = planObservatoryMigration(
      readExactObserverLocation(),
      plans,
      mainName,
      observatories.value,
    );
    let mainId: string | null = null;
    try {
      if (plan.main) {
        const main = plan.main;
        mainId =
          main.existingId ??
          (await createObservatory({ name: main.name, lat: main.lat, lon: main.lon })).id;
        for (const planId of plan.mainPlanIds) await updatePlanObservatoryAPI(planId, mainId);
      }
      for (const other of plan.others) {
        const id =
          other.existingId ??
          (await createObservatory({ name: other.name, lat: other.lat, lon: other.lon })).id;
        for (const planId of other.planIds) await updatePlanObservatoryAPI(planId, id);
      }
      storage().set(OBSERVATORIES_MIGRATED_KEY, '1');
    } catch (err) {
      reportError('observatories_migration_failed', err);
    }
    await load();
    // Elevations are looked up after, one by one; a failure leaves the field empty.
    for (const o of observatories.value) {
      if (o.elevationM === null && !o.elevationManual) await fillElevation(o.id, o.lat, o.lon);
    }
    return { mainId };
  }

  return {
    observatories,
    loaded,
    byId,
    load,
    ensureLoaded,
    create,
    update,
    recomputeElevation,
    reorder,
    remove,
    setHorizon,
    onChanged,
    migrateLegacyLocation,
  };
});
