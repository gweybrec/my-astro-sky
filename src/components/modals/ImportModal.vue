<template>
  <div class="modal-backdrop">
    <div
      v-piece="'dialog'"
      class="modal settings-modal--flex"
      :class="phase === 'options' ? '!max-w-[860px]' : ''"
      @click.stop
    >
      <div class="modal-header">
        <h2>{{ t('settings.importTitle') }}</h2>
        <button v-piece="'close-button'" class="modal-close" @click="onClose">&times;</button>
      </div>

      <!-- Step 1: pick a file -->
      <div v-if="phase === 'pick'" class="modal-body modal-form-body--loose">
        <!-- A button (keyboard, screen readers) that opens the hidden file field; it keeps the label's font (a button
             does not inherit it). -->
        <button
          type="button"
          v-piece="'button'"
          class="display-controls-btn self-start [font-family:inherit] [line-height:inherit]"
          :class="{ 'btn-busy': previewBusy }"
          :aria-busy="previewBusy || undefined"
          :disabled="previewBusy"
          @click="fileInput?.click()"
        >
          <span v-if="previewBusy" class="auto-solve-spinner" aria-hidden="true"></span
          >{{ t('settings.importChooseFile') }}
        </button>
        <input
          ref="fileInput"
          type="file"
          accept=".zip,.json"
          class="hidden"
          :disabled="previewBusy"
          @change="onFilePicked"
        />
        <div class="import-backup-section">
          <div v-piece="'helper'" class="import-backup-warning">
            ⚠ {{ t('settings.importBackupWarning') }}
          </div>
          <button
            v-piece="'button'"
            class="display-controls-btn self-start text-small"
            :class="{ 'btn-busy': backingUp }"
            :aria-busy="backingUp || undefined"
            :disabled="!hasPhotos || backingUp"
            @click="doBackup"
          >
            <span v-if="backingUp" class="auto-solve-spinner" aria-hidden="true"></span
            >{{ t('settings.importBackupBtn') }}
          </button>
        </div>
      </div>

      <!-- Step 2: show detected contents with options -->
      <div v-else-if="phase === 'options' && preview" class="modal-body modal-form-body--scroll">
        <div class="flex items-center gap-3 mb-2">
          <span
            v-piece="'file-name'"
            class="text-small text-secondary flex-1 overflow-hidden text-ellipsis whitespace-nowrap"
            >{{ fileName }}</span
          >
          <button
            v-piece="'button'"
            class="display-controls-btn text-small shrink-0"
            @click="resetToPick"
          >
            {{ t('settings.importChangeFile') }}
          </button>
        </div>

        <!-- Global toggles (no per-item selection) -->
        <div
          v-if="
            preview.hasDsoOverrides ||
            preview.hasPoiCategories ||
            preview.hasSkyRegions ||
            preview.hasObservatories ||
            preview.hasShortcuts
          "
        >
          <div v-piece="'section-header'" class="export-options-label">
            {{ t('settings.importContent') }}
          </div>
          <label v-if="preview.hasDsoOverrides" v-piece="'check-row'" class="export-checkbox-row">
            <input type="checkbox" v-model="importDso" />
            {{ t('settings.importDsoOverridesLabel') }}
          </label>
          <label v-if="preview.hasPoiCategories" v-piece="'check-row'" class="export-checkbox-row">
            <input type="checkbox" v-model="importPoiCategories" />
            {{ t('settings.importPoiCategoriesLabel') }}
          </label>
          <label v-if="preview.hasSkyRegions" v-piece="'check-row'" class="export-checkbox-row">
            <input type="checkbox" v-model="importSkyRegions" />
            {{ t('settings.importSkyRegionsLabel') }}
          </label>
          <label v-if="preview.hasObservatories" v-piece="'check-row'" class="export-checkbox-row">
            <input type="checkbox" v-model="importObservatories" />
            {{ t('settings.importObservatoriesLabel') }}
          </label>
          <label v-if="preview.hasShortcuts" v-piece="'check-row'" class="export-checkbox-row">
            <input type="checkbox" v-model="importShortcuts" />
            {{ t('settings.importShortcutsLabel') }}
          </label>
        </div>

        <!-- Per-item selectable lists -->
        <template v-if="hasAnyList">
          <div class="modal-divider"></div>
          <div class="flex flex-wrap items-stretch">
            <!-- Photos -->
            <div
              v-if="preview.images.length > 0"
              class="export-photo-section import-col flex-1 min-w-[180px] px-4"
            >
              <label v-piece="'check-row'" class="export-select-all-row">
                <input
                  type="checkbox"
                  :checked="imgSel.all"
                  :indeterminate.prop="imgSel.some && !imgSel.all"
                  @change="imgSel.toggleAll"
                />
                <span class="export-select-all-label">{{
                  t('settings.importImagesSection').replace('{n}', String(preview.images.length))
                }}</span>
              </label>
              <div class="export-scroll-list">
                <label
                  v-for="img in preview.images"
                  :key="img.filename"
                  v-piece="{ kind: 'pick-row', record: img.filename }"
                  class="export-photo-row"
                >
                  <input
                    type="checkbox"
                    :checked="imgSel.selected.has(img.filename)"
                    @change="imgSel.toggle(img.filename)"
                  />
                  <span class="flex items-center gap-2 flex-1 min-w-0">
                    <span class="text-small font-normal truncate min-w-0">{{
                      img.originalName
                    }}</span>
                    <span
                      v-if="img.exists"
                      class="import-warn-icon"
                      :title="t('settings.importReplaceWarning')"
                      >⚠</span
                    >
                  </span>
                  <span class="text-dim-xs">{{ formatBytes(img.size) }}</span>
                </label>
              </div>
            </div>

            <!-- Plans -->
            <div
              v-if="preview.plans.length > 0"
              class="export-photo-section import-col flex-1 min-w-[180px] px-4"
            >
              <label v-piece="'check-row'" class="export-select-all-row">
                <input
                  type="checkbox"
                  :checked="planSel.all"
                  :indeterminate.prop="planSel.some && !planSel.all"
                  @change="planSel.toggleAll"
                />
                <span class="export-select-all-label">{{
                  t('settings.importPlansSection').replace('{n}', String(preview.plans.length))
                }}</span>
              </label>
              <div class="export-scroll-list">
                <label
                  v-for="p in preview.plans"
                  :key="p.id"
                  v-piece="{ kind: 'pick-row', record: p.id }"
                  class="export-photo-row"
                >
                  <input
                    type="checkbox"
                    :checked="planSel.selected.has(p.id)"
                    @change="planSel.toggle(p.id)"
                  />
                  <span class="text-small font-normal truncate min-w-0">{{ p.name }}</span>
                  <span
                    v-if="p.exists"
                    class="import-warn-icon"
                    :title="t('settings.importReplaceWarning')"
                    >⚠</span
                  >
                </label>
              </div>
            </div>

            <!-- Setups -->
            <div
              v-if="preview.setups.length > 0"
              class="export-photo-section import-col flex-1 min-w-[180px] px-4"
            >
              <label v-piece="'check-row'" class="export-select-all-row">
                <input
                  type="checkbox"
                  :checked="setupAll"
                  :indeterminate.prop="setupSome && !setupAll"
                  @change="onSetupToggleAll"
                />
                <span class="export-select-all-label">{{
                  t('settings.importSetupsSection').replace('{n}', String(preview.setups.length))
                }}</span>
              </label>
              <div class="export-scroll-list">
                <div
                  v-for="s in preview.setups"
                  :key="s.id"
                  v-piece="{ kind: 'setup-row', record: s.id }"
                  class="export-photo-row !items-start"
                  data-test="import-setup-row"
                >
                  <input
                    type="checkbox"
                    v-piece="
                      s.conflict === 'identical'
                        ? null
                        : { kind: 'check-row', key: 'settings.importSetupsSection' }
                    "
                    :id="`import-setup-${s.id}`"
                    :class="{ invisible: s.conflict === 'identical' }"
                    :checked="setupTicked(s)"
                    :disabled="s.conflict === 'identical' || setupLocked(s)"
                    :aria-hidden="s.conflict === 'identical' ? 'true' : undefined"
                    @change="onSetupToggle(s)"
                  />
                  <div class="flex flex-col gap-1 flex-1 min-w-0">
                    <label
                      :for="`import-setup-${s.id}`"
                      class="flex items-center gap-2 cursor-pointer min-w-0"
                    >
                      <span class="text-small font-normal truncate min-w-0">{{ s.name }}</span>
                      <span
                        v-if="setupNeedsChoice(s)"
                        class="import-warn-icon"
                        :title="t(setupConflictWarningKey(setupChoices[s.id]))"
                        data-test="import-setup-warning"
                        >⚠</span
                      >
                    </label>
                    <span
                      v-if="s.conflict === 'identical'"
                      v-piece="'helper'"
                      class="text-small text-secondary"
                      data-test="import-setup-identical"
                      >{{ t('settings.importSetupIdentical') }}</span
                    >
                    <span
                      v-else-if="setupLocked(s)"
                      v-piece="'helper'"
                      class="text-small text-secondary"
                      data-test="import-setup-with-plan"
                      >{{
                        t('settings.importSetupWithPlan').replace(
                          '{name}',
                          requiringPlanNames(s).join(', '),
                        )
                      }}</span
                    >
                    <div
                      v-else-if="setupNeedsChoice(s)"
                      class="flex flex-col gap-2"
                      role="radiogroup"
                      data-test="import-setup-choice"
                    >
                      <label
                        v-for="c in SETUP_CHOICES"
                        :key="c.value"
                        v-piece="{ kind: 'segment', value: c.value }"
                        class="export-photo-row"
                      >
                        <input
                          type="radio"
                          :name="`import-setup-choice-${s.id}`"
                          :value="c.value"
                          :checked="setupChoices[s.id] === c.value"
                          @change="onSetupChoice(s, c.value)"
                        />
                        <span class="text-small font-normal">{{ t(c.label) }}</span>
                      </label>
                      <input
                        v-if="setupChoices[s.id] === 'keepBoth'"
                        v-piece="'field'"
                        v-model="setupNames[s.id]"
                        type="text"
                        class="tag-input"
                        :aria-label="t('settings.importSetupKeptName')"
                        :placeholder="t('settings.importSetupKeptName')"
                        data-test="import-setup-kept-name"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Custom gear -->
            <div
              v-if="preview.gear.length > 0"
              class="export-photo-section import-col flex-1 min-w-[180px] px-4"
            >
              <label v-piece="'check-row'" class="export-select-all-row">
                <input
                  type="checkbox"
                  :checked="gearSel.all"
                  :indeterminate.prop="gearSel.some && !gearSel.all"
                  @change="gearSel.toggleAll"
                />
                <span class="export-select-all-label">{{
                  t('settings.importGearSection').replace('{n}', String(preview.gear.length))
                }}</span>
              </label>
              <div class="export-scroll-list">
                <label
                  v-for="g in preview.gear"
                  :key="g.id"
                  v-piece="{ kind: 'pick-row', record: g.id }"
                  class="export-photo-row"
                >
                  <input
                    type="checkbox"
                    :checked="gearSel.selected.has(g.id)"
                    @change="gearSel.toggle(g.id)"
                  />
                  <span class="text-small font-normal truncate min-w-0">{{ g.name }}</span>
                  <span
                    v-if="g.exists"
                    class="import-warn-icon"
                    :title="t('settings.importReplaceWarning')"
                    >⚠</span
                  >
                </label>
              </div>
            </div>
          </div>
        </template>
      </div>

      <div class="modal-footer">
        <button v-piece="'button'" class="btn-cancel" :disabled="importBusy" @click="onClose">
          {{ t('modal.cancel') }}
        </button>
        <button
          v-if="phase === 'options'"
          v-piece="'button'"
          class="btn-confirm"
          :disabled="!canImport || setupChoiceMissing || importBusy"
          @click="onImport"
        >
          {{ t('settings.importData') }}
        </button>
      </div>
    </div>
    <BackupProgressDialog v-if="backingUp" :percent="backup.percent.value" @abort="backup.abort" />
    <!-- Board "Bureau, réglages, restauration en cours". -->
    <BackupProgressDialog
      v-if="importBusy"
      :percent="restorePercent"
      :title="t('settings.importTitle')"
      :label="t('settings.importRunning')"
      :note="t('settings.importStopNote')"
      :stop-label="t('settings.importAbort')"
      @abort="restoreStop?.abort()"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, reactive } from 'vue';
import { t } from '../../i18n';
import { usePhotosStore } from '../../stores/photos';
import { useCanvasStore } from '../../stores/canvas';
import { useShortcutsStore } from '../../stores/shortcuts';
import { usePoiCategoriesStore } from '@myastrosky/app-state/stores/poi-categories';
import { useSkyRegionsStore } from '@myastrosky/app-state/stores/sky-regions';
import { useObservatoriesStore } from '@myastrosky/app-state/stores/observatories';
import { importPreview, importData, getPhotos } from '../../api';
import BackupProgressDialog from './BackupProgressDialog.vue';
import { useBackupRun } from '../../composables/useBackupRun';
import type { ImportPreviewResult, ImportPreviewSetup, SetupImportChoice } from '../../api';
import { reloadUserOverrides } from '../../dso-catalog';
import { followDesktopStoredSolves } from '../../follow-stored-solves';
import { showToast, showErrorToast } from '../../toast';
import { reportUnknownRendererError } from '../../error-reporter';
import { formatBytes } from '@myastrosky/core/format-utils';
import {
  buildImportOptions,
  canImport as canImportBackup,
  SETUP_CHOICES,
  setupChoiceMissing as setupChoiceMissingOf,
  setupConflictWarningKey,
  setupLocked as setupLockedOf,
  setupNeedsChoice as setupNeedsChoiceOf,
  setupTicked as setupTickedOf,
  tickedPlanNamesBySetup as tickedPlanNamesBySetupOf,
  type ImportSelection,
} from '@myastrosky/core/backup-selection';
import { vPiece } from '../../piece';

const emit = defineEmits<{ close: [] }>();
/** The hidden file field that "Choisir un fichier" opens. */
const fileInput = ref<HTMLInputElement | null>(null);

const photosStore = usePhotosStore();
const canvasStore = useCanvasStore();
const shortcutsStore = useShortcutsStore();
const poiCategoriesStore = usePoiCategoriesStore();
const skyRegionsStore = useSkyRegionsStore();
const hasPhotos = computed(() => photosStore.placedPhotos.length > 0);

const phase = ref<'pick' | 'options'>('pick');
const fileName = ref('');
const storedFile = ref<File | null>(null);
const preview = ref<ImportPreviewResult | null>(null);
const previewBusy = ref(false);
const importBusy = ref(false);
/** How far the restore has got, 0-100. */
const restorePercent = ref(0);
/** Stops the running restore: what it wrote is kept. */
let restoreStop: AbortController | null = null;
const backup = useBackupRun('import_backup_failed');
const backingUp = backup.running;

const importDso = ref(true);
const importPoiCategories = ref(true);
const importSkyRegions = ref(true);
const importObservatories = ref(true);
const importShortcuts = ref(true);

/**
 * A tri-state selection controller over a list of items keyed by `keyOf`.
 * Wrapped in reactive() so its computed refs unwrap when accessed in templates.
 */
function useSelection<T>(itemsFn: () => T[], keyOf: (t: T) => string) {
  const selected = reactive(new Set<string>());
  return reactive({
    selected,
    all: computed(() => {
      const list = itemsFn();
      return list.length > 0 && list.every((i) => selected.has(keyOf(i)));
    }),
    some: computed(() => itemsFn().some((i) => selected.has(keyOf(i)))),
    toggleAll(e: Event) {
      if ((e.target as HTMLInputElement).checked) itemsFn().forEach((i) => selected.add(keyOf(i)));
      else selected.clear();
    },
    toggle(key: string) {
      if (selected.has(key)) selected.delete(key);
      else selected.add(key);
    },
    reset(selectAll: boolean) {
      selected.clear();
      if (selectAll) itemsFn().forEach((i) => selected.add(keyOf(i)));
    },
  });
}

const imgSel = useSelection(
  () => preview.value?.images ?? [],
  (i) => i.filename,
);
const planSel = useSelection(
  () => preview.value?.plans ?? [],
  (i) => i.id,
);
// A setup identical to a local one has nothing to tick: it is never imported.
const setupSel = useSelection(
  () => (preview.value?.setups ?? []).filter((s) => s.conflict !== 'identical'),
  (i) => i.id,
);
const gearSel = useSelection(
  () => preview.value?.gear ?? [],
  (i) => i.id,
);

const hasAnyList = computed(
  () =>
    !!preview.value &&
    (preview.value.images.length > 0 ||
      preview.value.plans.length > 0 ||
      preview.value.setups.length > 0 ||
      preview.value.gear.length > 0),
);

// ─── Setups: the setups of ticked plans come along; a different one needs a choice ───

/** Choice per setup id; nothing is chosen at first. */
const setupChoices = reactive<Record<string, SetupImportChoice>>({});
/** The name a setup kept beside the local one is imported under, filled with its own name when chosen. */
const setupNames = reactive<Record<string, string>>({});

function clearSetupChoices() {
  for (const k of Object.keys(setupChoices)) delete setupChoices[k];
  for (const k of Object.keys(setupNames)) delete setupNames[k];
}

/** Names of the ticked plans whose setup is `setupId`, by setup id. */
const tickedPlanNamesBySetup = computed(() =>
  preview.value
    ? tickedPlanNamesBySetupOf(preview.value, planSel.selected)
    : new Map<string, string[]>(),
);

const requiringPlanNames = (s: ImportPreviewSetup) => tickedPlanNamesBySetup.value.get(s.id) ?? [];
const selection = (): Pick<ImportSelection, 'plans' | 'setups'> => ({
  plans: planSel.selected,
  setups: setupSel.selected,
});

/** A setup with no local counterpart that a ticked plan needs: shown ticked, cannot be unticked. */
const setupLocked = (s: ImportPreviewSetup) => setupLockedOf(preview.value!, planSel.selected, s);

const setupTicked = (s: ImportPreviewSetup) => setupTickedOf(preview.value!, selection(), s);

/** A ticked setup that differs from a local one must be told what to do; unticked, it is not imported. */
const setupNeedsChoice = (s: ImportPreviewSetup) =>
  setupNeedsChoiceOf(preview.value!, selection(), s);

const setupChoiceMissing = computed(() =>
  preview.value ? setupChoiceMissingOf(preview.value, importSelection()) : false,
);

const selectableSetups = computed(() =>
  (preview.value?.setups ?? []).filter((s) => s.conflict !== 'identical'),
);
const setupAll = computed(
  () => selectableSetups.value.length > 0 && selectableSetups.value.every(setupTicked),
);
const setupSome = computed(() => selectableSetups.value.some(setupTicked));

function onSetupToggle(s: ImportPreviewSetup) {
  if (setupLocked(s)) return;
  setupSel.toggle(s.id);
  if (!setupSel.selected.has(s.id)) delete setupChoices[s.id];
}

function onSetupToggleAll(e: Event) {
  setupSel.toggleAll(e);
  if (!(e.target as HTMLInputElement).checked) clearSetupChoices();
}

function onSetupChoice(s: ImportPreviewSetup, choice: SetupImportChoice) {
  setupChoices[s.id] = choice;
  if (choice === 'keepBoth' && setupNames[s.id] === undefined) setupNames[s.id] = s.name;
}

const importSelection = (): ImportSelection => ({
  importDso: importDso.value,
  importPoiCategories: importPoiCategories.value,
  importSkyRegions: importSkyRegions.value,
  importObservatories: importObservatories.value,
  importShortcuts: importShortcuts.value,
  images: imgSel.selected,
  plans: planSel.selected,
  setups: setupSel.selected,
  gear: gearSel.selected,
  setupChoices,
  setupNames,
});

const canImport = computed(() =>
  preview.value ? canImportBackup(preview.value, importSelection()) : false,
);

function onClose() {
  if (!importBusy.value) emit('close');
}

function resetToPick() {
  phase.value = 'pick';
  preview.value = null;
  fileName.value = '';
  storedFile.value = null;
  imgSel.reset(false);
  planSel.reset(false);
  setupSel.reset(false);
  gearSel.reset(false);
  clearSetupChoices();
}

async function onFilePicked(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  fileName.value = file.name;
  storedFile.value = file;
  previewBusy.value = true;
  try {
    const result = await importPreview(file);
    preview.value = result;
    // Pre-select everything by default.
    imgSel.reset(true);
    planSel.reset(true);
    setupSel.reset(true);
    gearSel.reset(true);
    clearSetupChoices();
    importDso.value = true;
    importSkyRegions.value = true;
    importObservatories.value = true;
    importShortcuts.value = true;
    phase.value = 'options';
  } catch (err: any) {
    showErrorToast(err, 'settings.importError', { category: 'import_preview_failed' });
    storedFile.value = null;
  } finally {
    previewBusy.value = false;
    (e.target as HTMLInputElement).value = '';
  }
}

async function doBackup() {
  await backup.run(
    { includeImages: true, includeMetadata: true },
    photosStore.placedPhotos.map((p) => p.photo.id),
  );
}

async function onImport() {
  if (!preview.value || !storedFile.value) return;
  importBusy.value = true;
  restorePercent.value = 0;
  restoreStop = new AbortController();
  try {
    const result = await importData(
      storedFile.value,
      buildImportOptions(preview.value, importSelection()),
      {
        cancel: restoreStop.signal,
        onProgress: (fraction) => (restorePercent.value = Math.round(fraction * 100)),
      },
    );
    emit('close');
    const msg = result.stopped
      ? t('settings.importStopped', { n: String(result.imported) })
      : t('settings.importSuccess')
          .replace('{n}', String(result.imported))
          .replace('{s}', String(result.skipped));
    showToast({ message: msg, type: 'info' });
    if (result.failed?.length) {
      const names = result.failed.map((f) => f.name).join(', ');
      showToast({
        message: t('settings.importFailedItems').replace('{names}', names),
        type: 'error',
      });
    }

    // Reload photos into overlay and gallery without a full page refresh
    try {
      const photos = await getPhotos();
      const overlay = canvasStore.overlay;
      const skyMap = canvasStore.skyMap;
      const gallery = canvasStore.gallery;
      if (overlay) {
        overlay.loadPhotos(photos);
        if (skyMap) {
          skyMap.setPhotoOutlines(overlay.getPhotoCanvasOutlines(skyMap.getView()));
          skyMap.render();
        }
      }
      if (gallery) gallery.loadPhotos(photos);
      photosStore.syncFromOverlay();
      // A restored photo whose astrometry.net solve was still going on: its result is fetched now, not at the next start.
      if (overlay) void followDesktopStoredSolves(photos, overlay, skyMap, gallery);
    } catch (err) {
      // Non-fatal: the data is imported, a refresh shows it.
      reportUnknownRendererError('import_reload_photos_failed', err);
    }

    // Refresh POI categories if they were part of the bundle.
    if (preview.value?.hasPoiCategories && importPoiCategories.value) {
      try {
        await poiCategoriesStore.load();
      } catch (err) {
        reportUnknownRendererError('import_reload_poi_categories_failed', err);
      }
    }

    // Refresh sky regions if they were part of the bundle.
    if (preview.value?.hasSkyRegions && importSkyRegions.value) {
      try {
        await skyRegionsStore.load();
      } catch (err) {
        reportUnknownRendererError('import_reload_sky_regions_failed', err);
      }
    }

    // The observatories come back when ticked and with the plans and photos that use them.
    try {
      await useObservatoriesStore().load();
    } catch (err) {
      reportUnknownRendererError('import_reload_observatories_failed', err);
    }

    if (result.dsoOverridesImported) {
      const dsoMsg = t('settings.importedDsoOverrides').replace(
        '{n}',
        String(result.dsoOverridesImported),
      );
      showToast({ message: dsoMsg, type: 'info' });
      try {
        await reloadUserOverrides();
      } catch (err) {
        reportUnknownRendererError('import_reload_dso_overrides_failed', err);
      }
    }

    // Keyboard shortcuts are localStorage-only — applied here on the client, unless the restore was stopped.
    if (
      !result.stopped &&
      preview.value?.hasShortcuts &&
      importShortcuts.value &&
      preview.value.shortcuts
    ) {
      shortcutsStore.importJSON(preview.value.shortcuts);
      showToast({ message: t('settings.importedShortcuts'), type: 'info' });
    }
  } catch (err: any) {
    showErrorToast(err, 'settings.importError', { category: 'import_failed' });
  } finally {
    importBusy.value = false;
    restoreStop = null;
  }
}
</script>
