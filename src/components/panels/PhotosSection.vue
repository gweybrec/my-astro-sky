<template>
  <CollapsibleSection :title="t('photos.section')" :defaultOpen="true">
    <!-- Add photos button -->
    <div class="flex flex-col gap-2">
      <button v-piece="'button'" class="btn-action" @click="onAddPhoto">
        {{ t('photos.add') }}
      </button>
    </div>

    <!-- Search wrapper -->
    <div class="photo-search-wrapper">
      <input
        ref="searchInputEl"
        v-piece="{ kind: 'field', key: 'photos.searchPlaceholder' }"
        type="text"
        class="star-search-input photo-search-input"
        :placeholder="t('photos.searchPlaceholder')"
        :title="t('photos.searchTooltip')"
        v-model="searchInput"
        @input="onSearchInput"
        @blur="scheduleHideDropdown"
      />
      <button
        v-piece="{ kind: 'icon-button', key: 'photos.searchPlaceholder' }"
        class="search-clear-btn"
        :class="{ '!hidden': !searchInput }"
        @click="clearSearch"
      >
        &times;
      </button>
      <!-- Search dropdown -->
      <div
        class="search-dropdown photo-search-dropdown"
        :class="{ '!block': showDropdown && searchInput }"
        @mousedown.prevent
      >
        <div
          v-if="searchMatches.length === 0"
          v-piece="{ kind: 'empty', key: 'photos.searchEmpty' }"
          class="search-item"
        >
          <span class="search-item-name text-hint">{{ t('photos.searchEmpty') }}</span>
        </div>
        <template v-else>
          <div
            v-for="match in searchMatches"
            :key="match.placed.photo.id"
            v-piece="{ kind: 'stored-row', record: match.placed.photo.id }"
            class="search-item photo-search-item"
            @click="selectFromDropdown(match.placed.photo.id)"
          >
            <PhotoItem
              :placed="match.placed"
              :dso-chips="match.matchingDsoIds"
              :label-chips="match.matchingLabels"
              :poi-chips="match.matchingPois"
              @name-click="selectFromDropdown(match.placed.photo.id)"
              @toggle="onToggle(match.placed.photo.id)"
              @gear="onGear(match.placed.photo.id, $event)"
              @open-gallery="onOpenGallery(match.placed.photo.id)"
              @dso-chip="onDSOChip"
              @label-chip="selectFromDropdown(match.placed.photo.id)"
            />
          </div>
        </template>
      </div>
    </div>

    <!-- Selected card -->
    <div
      v-if="selectedPlaced"
      v-piece="{ kind: 'stored-row', record: selectedPlaced.photo.id }"
      class="photo-list-item photo-selected-card"
    >
      <PhotoItem
        :placed="selectedPlaced"
        :dso-chips="selectedPlaced.photo.dsoIds"
        :label-chips="selectedPlaced.photo.labels"
        :poi-chips="selectedPlaced.photo.pointsOfInterest"
        @name-click="photosStore.zoomToPhoto(selectedPlaced!.photo.id)"
        @toggle="onToggle(selectedPlaced!.photo.id)"
        @gear="onGear(selectedPlaced!.photo.id, $event)"
        @open-gallery="onOpenGallery(selectedPlaced!.photo.id)"
        @dso-chip="onDSOChip"
        @label-chip="photosStore.zoomToPhoto(selectedPlaced!.photo.id)"
      />
      <PhotoFactsFold :photo="selectedPlaced.photo" />
    </div>
  </CollapsibleSection>

  <!-- Gear popup -->
  <GearPopup
    v-if="gearPhotoId && gearAnchorRect"
    :photo-id="gearPhotoId"
    :anchor-rect="gearAnchorRect"
    @close="closeGear"
    @open-draw-order="openDrawOrder"
  />

  <!-- Draw order modal -->
  <DrawOrderModal
    v-if="drawOrderPhotoId"
    :photo-id="drawOrderPhotoId"
    @close="drawOrderPhotoId = null"
  />
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';
import { t } from '../../i18n';
import CollapsibleSection from '../base/CollapsibleSection.vue';
import PhotoItem from './PhotoItem.vue';
import PhotoFactsFold from './PhotoFactsFold.vue';
import GearPopup from './GearPopup.vue';
import DrawOrderModal from '../modals/DrawOrderModal.vue';
import { useCanvasStore } from '../../stores/canvas';
import { usePhotosStore } from '../../stores/photos';
import { useUiStore } from '../../stores/ui';
import { useSharedSkiesStore } from '@myastrosky/app-state/stores/shared-skies';
import { buildPhotoQueryMatches, smartSortPhotos } from '@myastrosky/core/photo-search';
import { isPlacedPhoto } from '@myastrosky/core/photo-placement';
import { triggerSelectDSOForPhotoChip, triggerBatchModal } from '../../ui';
import { showToast } from '../../toast';
import { ANY_PHOTO_EXT_RE, PHOTO_PICKER_ACCEPT } from '@myastrosky/core/photo-formats';
import { vPiece } from '../../piece';

const canvasStore = useCanvasStore();
const photosStore = usePhotosStore();
const sharedSkies = useSharedSkiesStore();

const searchInputEl = ref<HTMLInputElement | null>(null);
const searchInput = ref('');
const showDropdown = ref(false);
let searchDebounce: ReturnType<typeof setTimeout> | null = null;

const gearPhotoId = ref<string | null>(null);
const gearAnchorRect = ref<DOMRect | null>(null);
const drawOrderPhotoId = ref<string | null>(null);

// The selected photo: the user's own or a visited sky's (see the map's click).
const selectedPlaced = computed(() =>
  photosStore.selectedPhotoId ? photosStore.findPhoto(photosStore.selectedPhotoId) : null,
);

// Build search matches from current query
const searchMatches = computed(() => {
  const query = searchInput.value.trim().toLowerCase();
  if (!query) return [];
  // The photos of the skies shown on the map: the user's own (when their sky is ticked) and the visited ones. A photo
  // stored without a placement waits in the gallery: it is not on the map, nor in its photo list.
  const all = [
    ...(sharedSkies.ownShown ? photosStore.placedPhotos : []),
    ...photosStore.visitPhotos,
  ].filter((p) => isPlacedPhoto(p.photo));
  const matches = buildPhotoQueryMatches(
    all.map((p) => p.photo),
    query,
  );
  const sorted = smartSortPhotos(matches.map((m) => m.photo));
  const matchById = new Map(matches.map((m) => [m.photo.id, m]));
  const placedById = new Map(all.map((p) => [p.photo.id, p]));
  return sorted
    .map((photo) => {
      const match = matchById.get(photo.id)!;
      const placed = placedById.get(photo.id)!;
      return {
        placed,
        matchingDsoIds: match.matchingDsoIds,
        matchingLabels: match.matchingLabels,
        matchingPois: match.matchingPois,
      };
    })
    .filter((m) => m.placed);
});

function onSearchInput() {
  if (searchDebounce) clearTimeout(searchDebounce);
  searchDebounce = setTimeout(() => {
    showDropdown.value = true;
  }, 250);
}

function scheduleHideDropdown() {
  setTimeout(() => {
    showDropdown.value = false;
  }, 120);
}

function clearSearch() {
  searchInput.value = '';
  showDropdown.value = false;
  photosStore.selectPhoto(null);
}

function selectFromDropdown(photoId: string) {
  const placed = photosStore.findPhoto(photoId);
  if (!placed) return;
  photosStore.selectPhoto(photoId);
  searchInput.value = placed.photo.originalName;
  showDropdown.value = false;
  photosStore.zoomToPhoto(photoId);
}

function onToggle(photoId: string) {
  canvasStore.overlay?.toggleVisibility(photoId);
  photosStore.syncFromOverlay();
}

function onGear(photoId: string, e: MouseEvent) {
  if (gearPhotoId.value === photoId) {
    closeGear();
    return;
  }
  closeGear();
  const btn = e.currentTarget as HTMLElement;
  gearAnchorRect.value = btn.getBoundingClientRect();
  gearPhotoId.value = photoId;
}

function onOpenGallery(photoId: string) {
  useUiStore().switchView('gallery');
  setTimeout(() => {
    canvasStore.gallery?.openPhoto(photoId);
  }, 80);
}

function closeGear() {
  gearPhotoId.value = null;
  gearAnchorRect.value = null;
}

function openDrawOrder() {
  drawOrderPhotoId.value = gearPhotoId.value;
}

function onDSOChip(dsoId: string) {
  triggerSelectDSOForPhotoChip(dsoId);
}

function onAddPhoto() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = PHOTO_PICKER_ACCEPT;
  input.multiple = true;
  input.onchange = () => {
    if (!input.files || input.files.length === 0) return;
    const selected = Array.from(input.files);
    const valid = selected.filter((f) => ANY_PHOTO_EXT_RE.test(f.name));
    if (valid.length === 0) {
      showToast({ message: t('errors.invalidPhotoFormat'), type: 'error', duration: 3500 });
      return;
    }
    if (valid.length !== selected.length) {
      showToast({ message: t('errors.someFilesSkipped'), type: 'error', duration: 3500 });
    }
    triggerBatchModal(valid);
  };
  input.click();
}
</script>
