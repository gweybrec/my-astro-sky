/**
 * The desktop's observatory windows (the list, the editor, the goto initialisation info), opened on demand over
 * whatever is open, and the link between observatories and the sky map.
 */
import { createApp, h, ref } from 'vue';
import { installVueErrorHandler } from './vue-error-handler';
import { pinia } from './pinia-instance';
import { t } from './i18n';
import { useObservatoriesStore } from '@myastrosky/app-state/stores/observatories';
import { useSkyTimeStore } from '@myastrosky/app-state/stores/sky-time';
import { useHorizonStore } from './stores/horizon';
import { loadTargetsPrefs, saveTargetsPrefs } from '@myastrosky/core/targets/prefs';
import { prepareObservatories } from '@myastrosky/app-state/observatory-startup';
import type { ObservatoryData } from '@myastrosky/core/domain/observatories';
import { reportError } from '@myastrosky/core/platform/error-hook';
import ObservatoryEditDialog from './components/observatories/ObservatoryEditDialog.vue';
import ObservatoriesDialog from './components/observatories/ObservatoriesDialog.vue';
import GotoInitDialog from './components/observatories/GotoInitDialog.vue';
import ObservatorySelect from './components/observatories/ObservatorySelect.vue';

/** Mounts a window on the page and resolves with what its `done` callback gives, once it is closed. */
function mountDialog<T>(render: (done: (value: T) => void) => ReturnType<typeof h>): Promise<T> {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = createApp({ render: () => render(close) });
    app.use(pinia);
    installVueErrorHandler(app, 'observatory-dialog');
    function close(value: T) {
      app.unmount();
      host.remove();
      resolve(value);
    }
    app.mount(host);
  });
}

/** Edits an observatory (`id`), or creates one (null). Resolves with its id once saved, null when cancelled or deleted. */
export function openObservatoryEditor(id: string | null): Promise<string | null> {
  return mountDialog<string | null>((done) =>
    h(ObservatoryEditDialog, { observatoryId: id, onDone: (saved: string | null) => done(saved) }),
  );
}

/** The window listing every observatory. */
export function openObservatoriesList(): Promise<void> {
  return mountDialog<void>((done) => h(ObservatoriesDialog, { onClose: () => done() }));
}

/** The goto initialisation info of an observatory (the user can pick another there). */
export function openGotoInit(observatoryId: string | null): Promise<void> {
  return mountDialog<void>((done) => h(GotoInitDialog, { observatoryId, onClose: () => done() }));
}

/** Sees the sky map from an observatory: its position, and its horizon at its eye height. */
export function showSkyFrom(o: ObservatoryData | null): void {
  useSkyTimeStore(pinia).setObservatory(o);
  useHorizonStore(pinia).useObservatory(o);
}

/**
 * After an observatory changed (called by the observatories store): the sky map seen from it takes its new position
 * and horizon, and the Targets settings their copy of its position.
 */
export function observatoryChanged(o: ObservatoryData): void {
  const sky = useSkyTimeStore(pinia);
  if (sky.observatoryId === o.id) showSkyFrom(o);
  const prefs = loadTargetsPrefs();
  if (prefs.observatoryId === o.id && (prefs.lat !== o.lat || prefs.lon !== o.lon)) {
    saveTargetsPrefs({ ...prefs, lat: o.lat, lon: o.lon });
  }
}

/**
 * After an observatory was deleted: the sky map seen from it keeps its position with no observatory, and the Targets
 * search no longer points at it.
 */
export function observatoryRemoved(id: string): void {
  if (useSkyTimeStore(pinia).observatoryId === id) showSkyFrom(null);
  useHorizonStore(pinia).forgetObservatory(id);
  const prefs = loadTargetsPrefs();
  if (prefs.observatoryId === id) saveTargetsPrefs({ ...prefs, observatoryId: null });
}

/**
 * Mounts the observatory picker (list, "+", pencil, and the goto button with `showGoto`) into `container`, for the
 * screens built without Vue. `onChange` gets the observatory chosen. Returns a function that unmounts it.
 */
export function mountObservatorySelect(
  container: HTMLElement,
  opts: {
    value: string | null;
    onChange: (o: ObservatoryData | null) => void;
    showGoto?: boolean;
    allowNone?: boolean;
  },
): () => void {
  const value = ref(opts.value);
  const app = createApp({
    render: () =>
      h(ObservatorySelect, {
        modelValue: value.value,
        showGoto: opts.showGoto ?? false,
        allowNone: opts.allowNone ?? false,
        'onUpdate:modelValue': (id: string | null) => {
          value.value = id;
          opts.onChange(id ? (useObservatoriesStore(pinia).byId.get(id) ?? null) : null);
        },
      }),
  });
  app.use(pinia);
  installVueErrorHandler(app, 'observatory-select');
  app.mount(container);
  return () => app.unmount();
}

/**
 * At start-up: the shared preparation (see `prepareObservatories`), then the sky is seen from its observatory; from
 * then on, a changed observatory moves the sky map and the Targets search that use it.
 */
export async function initObservatories(): Promise<void> {
  try {
    useObservatoriesStore(pinia).onChanged(observatoryChanged);
    const skyObs = await prepareObservatories(t('observatory.myPlace'), t('observatory.mapPlace'));
    if (skyObs) showSkyFrom(skyObs);
  } catch (err) {
    reportError('observatories_init_failed', err);
  }
}
