<template>
  <div class="modal-backdrop">
    <div v-piece="'dialog'" class="modal settings-modal--flex" @click.stop>
      <div class="modal-header">
        <h2>{{ t('settings.deleteModalTitle') }}</h2>
        <button v-piece="'close-button'" class="modal-close" @click="onClose">&times;</button>
      </div>
      <div class="modal-body modal-form-body--scroll">
        <div class="import-backup-section">
          <div v-piece="'helper'" class="import-backup-warning">
            ⚠ {{ t('settings.deleteBackupWarning') }}
          </div>
          <button
            v-piece="'button'"
            class="display-controls-btn self-start text-small"
            :class="{ 'btn-busy': backingUp }"
            :aria-busy="backingUp || undefined"
            :disabled="backingUp"
            @click="doBackup"
          >
            <span v-if="backingUp" class="auto-solve-spinner" aria-hidden="true"></span
            >{{ t('settings.importBackupBtn') }}
          </button>
        </div>

        <div class="modal-divider"></div>

        <label v-piece="'check-row'" class="export-checkbox-row">
          <input type="checkbox" class="checkbox-danger" v-model="deleteMeta" />
          {{ t('settings.deletePhotoMeta') }}
        </label>
        <label v-piece="'check-row'" class="export-checkbox-row">
          <input type="checkbox" class="checkbox-danger" v-model="deleteDso" />
          {{ t('settings.deleteDsoOverrides') }}
        </label>
        <label v-piece="'check-row'" class="export-checkbox-row">
          <input type="checkbox" class="checkbox-danger" v-model="deleteGear" />
          {{ t('settings.deleteCustomGear') }}
        </label>
        <label v-piece="'check-row'" class="export-checkbox-row">
          <input type="checkbox" class="checkbox-danger" v-model="deleteSetups" />
          {{ t('settings.deleteGearSetups') }}
        </label>
        <label v-piece="'check-row'" class="export-checkbox-row">
          <input type="checkbox" class="checkbox-danger" v-model="deleteObservatories" />
          {{ t('settings.deleteObservatories') }}
        </label>
        <label
          v-if="sharedSkies.skies.length > 0"
          v-piece="'check-row'"
          class="export-checkbox-row"
        >
          <input type="checkbox" class="checkbox-danger" v-model="deleteVisits" />
          {{ t('settings.deleteSharedSkies') }}
        </label>

        <div class="modal-divider"></div>

        <div v-piece="'section-header'" class="export-options-label">
          {{ t('settings.deletePhotosSection') }}
        </div>
        <div v-if="photos.length > 0" class="export-photo-section">
          <label v-piece="'check-row'" class="export-select-all-row">
            <input
              type="checkbox"
              class="checkbox-danger"
              :checked="allPhotoChecked"
              :indeterminate.prop="somePhotoChecked && !allPhotoChecked"
              @change="toggleAll"
            />
            <span class="export-select-all-label">{{ t('settings.deleteSelectAll') }}</span>
          </label>
          <div class="export-scroll-list">
            <label
              v-for="photo in photos"
              :key="photo.id"
              v-piece="{ kind: 'pick-row', record: photo.id }"
              class="export-photo-row"
            >
              <input
                type="checkbox"
                class="checkbox-danger"
                :checked="selectedPhotos.has(photo.id)"
                @change="togglePhoto(photo.id)"
              />
              <span class="text-ellipsis">{{ photo.originalName }}</span>
              <span class="text-dim-xs">{{
                photo.fileSize ? formatBytes(photo.fileSize) : '—'
              }}</span>
            </label>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button v-piece="'button'" class="display-controls-btn" :disabled="busy" @click="onClose">
          {{ t('modal.cancel') }}
        </button>
        <button
          v-piece="'button'"
          class="btn-danger"
          :disabled="!canDelete || busy"
          @click="onDelete"
        >
          {{ t('settings.deleteAction') }}
        </button>
      </div>
    </div>
  </div>

  <BulkDeleteConfirmDialog
    v-if="confirmStep"
    :summaryLines="confirmStep.lines"
    @confirm="onConfirmed"
    @cancel="confirmStep = null"
  />
  <BackupProgressDialog v-if="backingUp" :percent="backup.percent.value" @abort="backup.abort" />
</template>

<script setup lang="ts">
import { ref, computed, reactive } from 'vue';
import { t } from '../../i18n';
import { usePhotosStore } from '../../stores/photos';
import { useCanvasStore } from '../../stores/canvas';
import { useSharedSkiesStore } from '@myastrosky/app-state/stores/shared-skies';
import {
  deleteBulkPhotos,
  deleteAllPhotoMetadata,
  deleteAllDsoOverrides,
  deleteAllCustomGear,
  deleteAllGearSetupsAPI,
} from '../../api';
import { deleteAllObservatoriesAPI } from '@myastrosky/app-state/api';
import { useObservatoriesStore } from '@myastrosky/app-state/stores/observatories';
import { observatoryRemoved } from '../../observatory-ui';
import { reloadUserOverrides } from '../../dso-catalog';
import { buildDeleteSummaryLines } from '@myastrosky/core/delete-utils';
import { FULL_BACKUP_OPTIONS } from '@myastrosky/core/backup-selection';
import { showToast, showErrorToast } from '../../toast';
import { reportUnknownRendererError } from '../../error-reporter';
import { formatBytes } from '@myastrosky/core/format-utils';
import BulkDeleteConfirmDialog from './BulkDeleteConfirmDialog.vue';
import BackupProgressDialog from './BackupProgressDialog.vue';
import { useBackupRun } from '../../composables/useBackupRun';
import { vPiece } from '../../piece';

const emit = defineEmits<{ close: [] }>();

const photosStore = usePhotosStore();
const canvasStore = useCanvasStore();
const sharedSkies = useSharedSkiesStore();

const photos = computed(() => photosStore.placedPhotos.map((p) => p.photo));

const deleteMeta = ref(false);
const deleteDso = ref(false);
const deleteGear = ref(false);
const deleteSetups = ref(false);
const deleteObservatories = ref(false);
/** The skies other people shared, kept as visits: never deleted unless ticked. */
const deleteVisits = ref(false);
const busy = ref(false);
const backup = useBackupRun('delete_all_backup_failed');
const backingUp = backup.running;

const selectedPhotos = reactive(new Set<string>());

const allPhotoChecked = computed(
  () => photos.value.length > 0 && photos.value.every((p) => selectedPhotos.has(p.id)),
);
const somePhotoChecked = computed(() => photos.value.some((p) => selectedPhotos.has(p.id)));

const canDelete = computed(
  () =>
    deleteMeta.value ||
    deleteDso.value ||
    deleteGear.value ||
    deleteSetups.value ||
    deleteObservatories.value ||
    deleteVisits.value ||
    somePhotoChecked.value,
);

type ConfirmStep = { lines: string[] };
const confirmStep = ref<ConfirmStep | null>(null);

function onClose() {
  if (!busy.value) emit('close');
}

function toggleAll(e: Event) {
  const checked = (e.target as HTMLInputElement).checked;
  if (checked) photos.value.forEach((p) => selectedPhotos.add(p.id));
  else selectedPhotos.clear();
}

function togglePhoto(id: string) {
  if (selectedPhotos.has(id)) selectedPhotos.delete(id);
  else selectedPhotos.add(id);
}

async function doBackup() {
  // Everything this window can delete: the photos, the setups, the observatories, the gear and the DSO changes.
  await backup.run(
    FULL_BACKUP_OPTIONS,
    photos.value.map((p) => p.id),
  );
}

function onDelete() {
  const selectedPhotoIds = photos.value.filter((p) => selectedPhotos.has(p.id)).map((p) => p.id);
  const lines = buildDeleteSummaryLines(
    {
      photoMetadata: deleteMeta.value,
      dsoOverrides: deleteDso.value,
      customGear: deleteGear.value,
      gearSetups: deleteSetups.value,
      observatories: deleteObservatories.value,
      sharedSkies: deleteVisits.value ? sharedSkies.skies.length : 0,
      photoIds: selectedPhotoIds,
      totalPhotos: photos.value.length,
    },
    t,
  );
  confirmStep.value = { lines };
}

async function onConfirmed() {
  confirmStep.value = null;
  busy.value = true;
  const selectedPhotoIds = photos.value.filter((p) => selectedPhotos.has(p.id)).map((p) => p.id);
  try {
    if (deleteMeta.value) {
      await deleteAllPhotoMetadata();
      canvasStore.overlay?.clearAllPhotos();
      canvasStore.gallery?.loadPhotos([]);
    }
    if (selectedPhotoIds.length > 0) {
      await deleteBulkPhotos(selectedPhotoIds);
      canvasStore.overlay?.removePhotosFromMap(selectedPhotoIds);
    }
    if (deleteDso.value) {
      await deleteAllDsoOverrides();
      await reloadUserOverrides().catch((err: unknown) =>
        reportUnknownRendererError('delete_all_reload_dso_overrides_failed', err),
      );
    }
    if (deleteGear.value) {
      await deleteAllCustomGear();
    }
    if (deleteSetups.value) {
      await deleteAllGearSetupsAPI();
    }
    if (deleteObservatories.value) {
      const observatories = useObservatoriesStore();
      await observatories.ensureLoaded();
      const gone = observatories.observatories.map((o) => o.id);
      await deleteAllObservatoriesAPI();
      await observatories.load();
      // Their horizons went with them; the sky map keeps its position, the Targets search points at none.
      for (const id of gone) observatoryRemoved(id);
    }
    if (deleteVisits.value) {
      for (const sky of [...sharedSkies.skies]) await sharedSkies.remove(sky.id);
    }
    emit('close');
    showToast({ message: t('settings.deleteSuccess'), type: 'info' });
  } catch (err: any) {
    showErrorToast(err, 'settings.deleteError', { category: 'delete_all_failed' });
    busy.value = false;
  }
}
</script>
