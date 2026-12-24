<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { IonPage, IonContent } from '@ionic/vue';
import { t } from '@myastrosky/core/i18n/index';
import type { ObservatoryData } from '@myastrosky/core/domain/observatories';
import { isPhotoSolved, mergeIdentifiedPois } from '@myastrosky/core/photo-identify';
import {
  draftFromPhoto,
  draftToMetadata,
  applyWcsChanges,
  wcsDraftChanges,
  isDraftDirty,
  type PhotoMetadataDraft,
  type WcsChange,
} from '@myastrosky/core/photo-metadata-draft';
import type { Photo } from '@myastrosky/core/types';
import {
  deletePhotoAPI,
  getGearSetups,
  getObservatories,
  getPhotos,
  setPhotoFitsHeaders,
  updatePhotoMetadata,
  type GearSetupData,
} from '@myastrosky/app-state/api';
import { noSolutionMessage } from '@myastrosky/app-state/wcs-load-flow';
import type { FitsCard } from '@myastrosky/core/fits-header';
import { usePoiCategoriesStore } from '@myastrosky/app-state/stores/poi-categories';
import { catalogsReady } from '../catalogs';
import { useBackClose } from '../composables/useBackClose';
import { useConfirm } from '../composables/useConfirm';
import { useErrorToast } from '../composables/useErrorToast';
import { pendingWcs, useWcsLoad, type WcsLoaded } from '../composables/useWcsLoad';
import { receivePois } from '../identify-session';
import { skySelection } from '../composables/useSkySelection';
import PhoneBackButton from '../components/PhoneBackButton.vue';
import PhoneButton from '../components/PhoneButton.vue';
import PhoneFooter from '../components/PhoneFooter.vue';
import AppIcon from '../components/AppIcon.vue';
import PhoneIconButton from '../components/PhoneIconButton.vue';
import PhoneRow from '../components/PhoneRow.vue';
import PhoneSheet from '../components/PhoneSheet.vue';
import PhoneTopBar from '../components/PhoneTopBar.vue';
import moreIcon from '../icons/more-vertical.svg?raw';
import trashIcon from '@icons/trash.svg?raw';
import PhotoMetadataForm from './gallery/PhotoMetadataForm.vue';
import WcsConflictsSheet from './gallery/WcsConflictsSheet.vue';
import { useRowFilterAdd } from '../composables/useRowFilterAdd';
import { integrationRowHasData, recentIntegrationFilters } from '@myastrosky/core/integration-rows';
import { vPiece } from '../piece';

// The board "Photo, modifier les infos": the form of a photo's metadata (`PhotoMetadataForm`), with what the desktop's
// editor does (`MetadataEditorPanel.vue`): nothing is saved before Enregistrer, and leaving with changes asks first. The points of
// interest added by hand or found by an identification join the form (`receivePois`), as the desktop's PoiEditor.
// "Charger un fichier WCS" fills the empty fields from a solved file's header, unsaved as the rest, and lists the values
// that differ from fields already filled for the user to pick (board "Photo, valeurs déjà renseignées"); a file read
// from the photo's sheet (`pendingWcs`) is handled in the same way when the form opens.
// The toasts of the form sit above its footer (board "Photo, fichier non résolu"). "Supprimer cette photo" is in the
// menu of the top bar (⋮).
const FOOTER_ID = 'photo-edit-footer';
const route = useRoute();
const router = useRouter();
const { confirm } = useConfirm();
const { showError, showNotice, showWarning } = useErrorToast({ above: FOOTER_ID });
const { loading: wcsLoading, read: readWcs } = useWcsLoad({ above: FOOTER_ID });
const categoriesStore = usePoiCategoriesStore();

const photo = ref<Photo | null>(null);
const original = ref<PhotoMetadataDraft | null>(null);
const draft = reactive<PhotoMetadataDraft>({
  displayName: '',
  dsoIds: [],
  labels: [],
  pointsOfInterest: [],
  integrations: [],
  observationDate: '',
  captureDetails: {},
  gearSetupId: null,
  observatoryId: null,
  notes: '',
});
const knownLabels = ref<string[]>([]);
const usedFilters = ref<string[]>([]);
const addRowFilter = useRowFilterAdd(() => draft.integrations);
const setups = ref<GearSetupData[]>([]);
const observatories = ref<ObservatoryData[]>([]);
const saving = ref(false);
/** The page is being left on purpose (saved, or the changes given up): nothing asks again. */
let leaving = false;

const fallback = computed(() => `/gallery/photo/${String(route.params.id)}`);

onMounted(async () => {
  try {
    const photos = await getPhotos();
    const found = photos.find((p) => p.id === route.params.id);
    if (!found) {
      void router.replace('/tabs/gallery');
      return;
    }
    Object.assign(draft, draftFromPhoto(found));
    original.value = draftFromPhoto(found);
    photo.value = found;
    if (pendingWcs.value?.photoId === found.id) {
      applyWcs(pendingWcs.value);
      pendingWcs.value = null;
    }
    knownLabels.value = [...new Set(photos.flatMap((p) => p.labels))];
    usedFilters.value = recentIntegrationFilters(photos, Infinity);
    setups.value = await getGearSetups();
    // The observatories to choose from: a failure leaves the list empty, the rest of the form still loads.
    getObservatories()
      .then((list) => (observatories.value = list))
      .catch((error) => void showError(error));
    void categoriesStore.ensureLoaded();
    // The objects' search needs the catalogues; until they are read it finds nothing.
    catalogsReady().catch(() => undefined);
  } catch (error) {
    void showError(error);
  }
});

// The header cards of the file read in this form, saved with the photo on Enregistrer: unsaved, like the fields.
const loadedCards = ref<FitsCard[] | null>(null);
const dirty = computed(
  () =>
    original.value !== null && (isDraftDirty(draft, original.value) || loadedCards.value !== null),
);

// ── WCS file ──────────────────────────────────────────────────────────────────────────────────────

// Values the file brings for fields already filled: the user picks those to take (board "Photo, valeurs déjà
// renseignées"), as the desktop's editor does; giving the sheet up gives the whole file up.
const conflictsOpen = ref(false);
const pendingConflicts = ref<{
  loaded: WcsLoaded;
  fills: WcsChange[];
  conflicts: WcsChange[];
} | null>(null);

function applyWcs(loaded: WcsLoaded) {
  const { fills, conflicts } = wcsDraftChanges(draft, loaded.result, loaded.suggestedSetup);
  if (conflicts.length > 0) {
    pendingConflicts.value = { loaded, fills, conflicts };
    conflictsOpen.value = true;
    return;
  }
  takeWcs(loaded, fills);
}

function conflictsChosen(chosen: WcsChange[]) {
  const pending = pendingConflicts.value;
  pendingConflicts.value = null;
  if (pending) takeWcs(pending.loaded, [...pending.fills, ...chosen]);
}

function takeWcs(loaded: WcsLoaded, fills: WcsChange[]) {
  Object.assign(draft, applyWcsChanges(draft, fills));
  if (loaded.result.fitsHeaders?.length) loadedCards.value = loaded.result.fitsHeaders;
  // A file without a plate solution: its capture data was taken, the photo is not placed by it (board "Photo,
  // fichier non résolu").
  if (!loaded.solved) void showWarning(noSolutionMessage(loaded.filename));
  else
    void showNotice(
      fills.length > 0 ? t('gallery.loadFromWcsSuccess') : t('gallery.loadFromWcsEmpty'),
    );
}

async function loadWcs() {
  if (!photo.value) return;
  const loaded = await readWcs(photo.value, {
    dsoIds: draft.dsoIds,
    gearSetupId: draft.gearSetupId,
  });
  if (loaded) applyWcs(loaded);
}

const isSolved = computed(() => !!photo.value && isPhotoSolved(photo.value));
const stopReceiving = receivePois(String(route.params.id), (pois) => {
  const { merged, fresh } = mergeIdentifiedPois(draft.pointsOfInterest, pois);
  draft.pointsOfInterest = merged;
  return fresh;
});
onBeforeUnmount(stopReceiving);
const openPoiPage = (path: string) => {
  if (photo.value) void router.push(`/gallery/photo/${photo.value.id}/${path}`);
};

// ── Leaving and saving ────────────────────────────────────────────────────────────────────────────

function goBack() {
  leaving = true;
  if (window.history.state?.back) router.back();
  else void router.replace(fallback.value);
}

/** As the desktop: leaving with changes that are not saved asks first. */
async function mayLeave(): Promise<boolean> {
  if (leaving || !dirty.value) return true;
  return confirm({
    title: t('gallery.metadataTitle'),
    message: t('gallery.unsavedChanges'),
    confirmLabel: t('gallery.closeWithoutSaving'),
    destructive: true,
  });
}

async function cancel() {
  if (await mayLeave()) goBack();
}
useBackClose(
  () => !leaving && dirty.value,
  () => void cancel(),
);

async function save() {
  if (!photo.value || saving.value) return;
  // An exposure row may leave any field empty, but not all three.
  if (draft.integrations.some((row) => !integrationRowHasData(row))) {
    void showError(t('errors.integrationRowIncomplete'));
    return;
  }
  saving.value = true;
  try {
    await updatePhotoMetadata(photo.value.id, draftToMetadata(draft, photo.value.originalName));
    if (loadedCards.value) await setPhotoFitsHeaders(photo.value.id, loadedCards.value);
    goBack();
  } catch (error) {
    void showError(error);
  } finally {
    saving.value = false;
  }
}

// Deleting the photo, once confirmed, gives up the changes too. The page goes back: the map's sheet of this photo
// closes, and the photo's own page, gone, falls back to the gallery.
const actionsOpen = ref(false);
function removeFromMenu() {
  actionsOpen.value = false;
  void remove();
}
async function remove() {
  if (!photo.value || saving.value) return;
  const target = photo.value;
  const ok = await confirm({
    title: t('photos.deleteConfirmTitle'),
    message: t('photos.deleteConfirmMessage', { name: target.originalName }),
    confirmLabel: t('photos.deleteConfirmAction'),
    destructive: true,
  });
  if (!ok) return;
  saving.value = true;
  try {
    await deletePhotoAPI(target.id);
  } catch (error) {
    void showError(error);
    saving.value = false;
    return;
  }
  const selected = skySelection.value;
  if (selected?.kind === 'photo' && selected.photo.id === target.id) skySelection.value = null;
  leaving = true;
  if (window.history.state?.back) router.back();
  else void router.replace('/tabs/gallery');
}
</script>

<template>
  <IonPage>
    <PhoneTopBar>
      <PhoneBackButton :fallback="fallback" :before="mayLeave" />
      <h1 v-piece="'topbar-title'" class="mob-topbar-title mob-topbar-title--grow m-title">
        {{ t('gallery.metadataTitle') }}
      </h1>
      <PhoneIconButton :label="t('mobile.photo.actions')" @click="actionsOpen = true"
        ><AppIcon :svg="moreIcon"
      /></PhoneIconButton>
    </PhoneTopBar>
    <IonContent :scroll-y="false">
      <div v-if="photo" class="mob-scroll mob-page mob-page-fill mob-page-column mob-page-safe">
        <PhotoMetadataForm
          v-model:draft="draft"
          :known-labels="knownLabels"
          :used-filters="usedFilters"
          :setups="setups"
          :observatories="observatories"
          :solved="isSolved"
          :wcs-loading="wcsLoading"
          :footer-id="FOOTER_ID"
          @poi="openPoiPage"
          @add-filter="addRowFilter"
          @load-wcs="loadWcs"
        />
      </div>
    </IonContent>
    <PhoneFooter :id="FOOTER_ID">
      <PhoneButton size="lg" @click="cancel">{{ t('gallery.cancelEdit') }}</PhoneButton>
      <PhoneButton variant="confirm" size="lg" :disabled="!photo || saving" @click="save">
        {{ t('gallery.saveMetadata') }}
      </PhoneButton>
    </PhoneFooter>
    <PhoneSheet v-model:open="actionsOpen" :title="photo?.originalName ?? ''">
      <PhoneRow
        :title="t('photos.deleteThisPhoto')"
        :lead="trashIcon"
        danger
        button
        :disabled="!photo || saving"
        @click="removeFromMenu"
      />
    </PhoneSheet>
    <WcsConflictsSheet
      v-if="pendingConflicts"
      v-model:open="conflictsOpen"
      :conflicts="pendingConflicts.conflicts"
      @apply="conflictsChosen"
      @cancel="pendingConflicts = null"
    />
  </IonPage>
</template>
