<template>
  <div class="modal-backdrop">
    <div v-piece="'dialog'" class="modal settings-modal--flex" @click.stop>
      <div class="modal-header">
        <h2>{{ t('settings.exportSelectTitle') }}</h2>
        <button v-piece="'close-button'" class="modal-close" @click="onClose">&times;</button>
      </div>
      <div class="modal-body modal-form-body--scroll">
        <div v-piece="'section-header'" class="export-options-label">
          {{ t('settings.exportOptions') }}
        </div>

        <label v-piece="'check-row'" class="export-checkbox-row">
          <input type="checkbox" v-model="includeDso" @change="update" />
          {{ t('settings.exportDsoOverrides') }}
        </label>
        <label v-piece="'check-row'" class="export-checkbox-row">
          <input type="checkbox" v-model="includeGear" @change="update" />
          {{ t('settings.exportCustomGear') }}
        </label>
        <label v-piece="'check-row'" class="export-checkbox-row">
          <input type="checkbox" v-model="includeSetups" @change="update" />
          {{ t('settings.exportSetups') }}
        </label>
        <label v-piece="'check-row'" class="export-checkbox-row">
          <input type="checkbox" v-model="includePoiCategories" @change="update" />
          {{ t('settings.exportPoiCategories') }}
        </label>
        <label v-piece="'check-row'" class="export-checkbox-row">
          <input type="checkbox" v-model="includeSkyRegions" @change="update" />
          {{ t('settings.exportSkyRegions') }}
        </label>
        <label v-piece="'check-row'" class="export-checkbox-row">
          <input type="checkbox" v-model="includeObservatories" @change="update" />
          {{ t('settings.exportObservatories') }}
        </label>
        <label v-piece="'check-row'" class="export-checkbox-row">
          <input type="checkbox" v-model="includePlans" @change="update" />
          {{ t('settings.exportPlans') }}
        </label>
        <label v-piece="'check-row'" class="export-checkbox-row">
          <input type="checkbox" v-model="includeShortcuts" @change="update" />
          {{ t('settings.exportShortcuts') }}
        </label>

        <div class="modal-divider"></div>

        <PhotoPickList v-if="photos.length > 0" :photos="photos" :selected="selected" />

        <div
          v-if="sizeLabel"
          v-piece="{ kind: 'helper', key: 'settings.exportEstimatedSize' }"
          class="export-size-info"
        >
          {{ sizeLabel }}
        </div>
      </div>
      <div class="modal-footer">
        <button v-piece="'button'" class="btn-cancel" :disabled="busy" @click="onClose">
          {{ t('modal.cancel') }}
        </button>
        <button
          v-piece="'button'"
          class="btn-confirm"
          :class="{ 'btn-busy': busy }"
          :aria-busy="busy || undefined"
          :disabled="!canExport || busy"
          @click="onExport"
        >
          <span v-if="busy" class="auto-solve-spinner" aria-hidden="true"></span
          >{{ t('settings.exportConfirm') }}
        </button>
      </div>
    </div>
    <BackupProgressDialog v-if="busy" :percent="backup.percent.value" @abort="backup.abort" />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, reactive } from 'vue';
import { t } from '../../i18n';
import PhotoPickList from '../base/PhotoPickList.vue';
import { usePhotosStore } from '../../stores/photos';
import { useShortcutsStore } from '../../stores/shortcuts';
import type { ExportOptions } from '../../api';
import { useBackupRun } from '../../composables/useBackupRun';
import BackupProgressDialog from './BackupProgressDialog.vue';
import { formatBytes } from '@myastrosky/core/format-utils';
import {
  buildExportOptions,
  canExport as canExportBackup,
  selectedPhotoBytes,
  type ExportFlags,
} from '@myastrosky/core/backup-selection';
import { vPiece } from '../../piece';

const emit = defineEmits<{ close: [] }>();

const photosStore = usePhotosStore();
const shortcutsStore = useShortcutsStore();
const photos = computed(() => photosStore.placedPhotos.map((p) => p.photo));

const includeDso = ref(false);
const includeGear = ref(false);
const includeSetups = ref(false);
const includePoiCategories = ref(false);
const includeSkyRegions = ref(false);
const includeObservatories = ref(false);
const includePlans = ref(false);
const includeShortcuts = ref(false);
const backup = useBackupRun('export_failed');
const busy = backup.running;

const selected = reactive(new Set<string>());

// Init: select all photos
photosStore.placedPhotos.forEach((p) => selected.add(p.photo.id));

const someChecked = computed(() => photos.value.some((p) => selected.has(p.id)));

const totalBytes = computed(() => selectedPhotoBytes(photos.value, selected));

const sizeLabel = computed(() => {
  if (!someChecked.value) return '';
  return t('settings.exportEstimatedSize').replace('{size}', formatBytes(totalBytes.value));
});

const flags = computed<ExportFlags>(() => ({
  dsoOverrides: includeDso.value,
  customGear: includeGear.value,
  setups: includeSetups.value,
  poiCategories: includePoiCategories.value,
  skyRegions: includeSkyRegions.value,
  observatories: includeObservatories.value,
  plans: includePlans.value,
  shortcuts: includeShortcuts.value,
}));

const canExport = computed(() => canExportBackup(flags.value, someChecked.value ? 1 : 0));

function update() {
  /* reactivity via v-model */
}

function onClose() {
  if (!busy.value) emit('close');
}

async function onExport() {
  const selectedIds = photos.value.filter((p) => selected.has(p.id)).map((p) => p.id);
  const options: ExportOptions = buildExportOptions(flags.value, selectedIds.length);
  const shortcuts = includeShortcuts.value ? shortcutsStore.bindings : undefined;
  // Over (saved or its save dialog closed): the window closes; stopped or failed: back to the choices.
  if (await backup.run(options, selectedIds, shortcuts)) emit('close');
}
</script>
