<template>
  <BaseModal
    modal-class="photo-draw-order-modal"
    data-key="photos.zOrder"
    body-class="draw-order-modal-body"
    @close="$emit('close')"
  >
    <template #title>
      <div class="draw-order-popup-title-wrap">
        <h2 class="draw-order-popup-title">{{ t('photos.zOrder') }}</h2>
        <div class="draw-order-popup-subtitle">{{ photoName }}</div>
      </div>
    </template>

    <!-- Filters -->
    <div class="gear-popup-section draw-order-filter-section">
      <input
        ref="filterInputEl"
        v-piece="{ kind: 'field', key: 'photos.searchPlaceholder' }"
        type="search"
        class="draw-order-search-input"
        :placeholder="t('photos.searchPlaceholder')"
        v-model="filterQuery"
      />
      <label
        v-piece="{ kind: 'check-row', key: 'photos.overlapOnly' }"
        class="draw-order-overlap-toggle"
      >
        <input type="checkbox" v-model="overlapOnly" />
        <span>{{ t('photos.overlapOnly') }}</span>
      </label>
    </div>
    <!-- Photo list -->
    <div class="gear-popup-section">
      <div
        v-if="visibleItems.length === 0"
        v-piece="{ kind: 'empty', key: 'photos.drawOrderEmpty' }"
        class="draw-order-empty"
      >
        {{ t('photos.drawOrderEmpty') }}
      </div>
      <div v-else ref="listEl" class="zorder-list draw-order-list" @scroll="onListScroll">
        <div
          v-for="item in visibleItems"
          :key="item.id"
          v-piece="{ kind: 'stored-row', record: item.id }"
          :data-photo-id="item.id"
          :class="['zorder-item', item.id === photoId ? 'current' : '']"
        >
          <span class="zorder-grip" @mousedown.prevent="startDrag($event, item.id)">⠿</span>
          <span class="zorder-item-name">{{ item.originalName }}</span>
        </div>
      </div>
    </div>
  </BaseModal>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, nextTick, watch } from 'vue';
import { t } from '../../i18n';
import BaseModal from '../base/BaseModal.vue';
import { vPiece } from '../../piece';
import { useCanvasStore } from '../../stores/canvas';
import { usePhotosStore } from '../../stores/photos';
import {
  filterDrawOrderPhotos,
  fullPhotoOrder,
  mergeFilteredOrder,
} from '@myastrosky/core/photo-draw-order';
import { updatePhotoOrder } from '../../api';
import { useListDrag } from '../../composables/useListDrag';
import { showErrorToast } from '../../toast';

const props = defineProps<{ photoId: string }>();
const emit = defineEmits<{ close: [] }>();

const canvasStore = useCanvasStore();
const photosStore = usePhotosStore();
const listEl = ref<HTMLElement | null>(null);
const filterInputEl = ref<HTMLInputElement | null>(null);
const filterQuery = ref('');
const overlapOnly = ref(true);
const listScrollTop = ref(0);

// The photos of the skies shown, visited ones included, the top one first.
const displayOrder = computed(() => [...photosStore.shownPhotos].reverse());

const filteredIds = computed(() => {
  const overlay = canvasStore.overlay;
  const skyMap = canvasStore.skyMap;
  if (!overlay || !skyMap) return new Set<string>();
  const quads = overlay.getPhotoCanvasQuads(skyMap.getView());
  const filtered = filterDrawOrderPhotos(
    displayOrder.value.map((p) => p.photo),
    filterQuery.value,
    overlapOnly.value,
    props.photoId,
    quads,
  );
  return new Set(filtered.map((p) => p.id));
});

const visibleItems = computed(() =>
  displayOrder.value.filter((p) => filteredIds.value.has(p.photo.id)).map((p) => p.photo),
);

const photoName = computed(() => {
  return photosStore.findPhoto(props.photoId)?.photo.originalName ?? '';
});

watch([filterQuery, overlapOnly], async () => {
  await nextTick();
  if (listEl.value) listEl.value.scrollTop = 0;
  listScrollTop.value = 0;
});

onMounted(() => {
  nextTick(() => {
    filterInputEl.value?.focus();
    if (listEl.value) listEl.value.scrollTop = listScrollTop.value;
  });
});

function onListScroll() {
  if (listEl.value) listScrollTop.value = listEl.value.scrollTop;
}

const { startDrag } = useListDrag({
  list: listEl,
  item: '.zorder-item',
  dragging: 'zorder-dragging',
  ids: () => visibleItems.value.map((p) => p.id),
  onReorder: saveOrder,
});

function saveOrder(visibleIds: string[]) {
  const overlay = canvasStore.overlay;
  if (!overlay) return;
  const mergedDisplay = mergeFilteredOrder(
    displayOrder.value.map((p) => p.photo.id),
    visibleIds,
    filteredIds.value,
  );
  // The photos not shown (the user's own while only visited skies are) keep their places.
  const allIds = overlay.getAllPhotoIds();
  overlay.setPhotoOrder(fullPhotoOrder(allIds, mergedDisplay.reverse()));
  photosStore.syncFromOverlay();
  // Only the user's own photos' order is saved; a visited sky's keeps its new place until the app is reloaded.
  const ids = overlay.getPlacedPhotos().map((p) => p.photo.id);
  void updatePhotoOrder(ids).catch((err: unknown) => {
    showErrorToast(err, 'errors.updatePhoto', { category: 'photo_order_save_failed' });
  });
}
</script>
