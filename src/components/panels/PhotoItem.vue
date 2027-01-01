<template>
  <div>
    <div class="photo-item-top-row">
      <span
        class="photo-item-name cursor-pointer"
        :title="placed.photo.originalName"
        @click.stop="$emit('name-click')"
        >{{ placed.photo.originalName }}</span
      >
      <div class="photo-item-controls">
        <EyeToggleButton
          v-piece="{ kind: 'icon-button', key: 'photos.hide' }"
          class="btn-icon btn-icon--row"
          :visible="placed.visible"
          :title="placed.visible ? t('photos.hide') : t('photos.show')"
          stop-propagation
          @toggle="$emit('toggle')"
        />
        <button
          v-piece="{ kind: 'icon-button', key: 'photos.settings' }"
          class="btn-icon btn-icon--row btn-gear"
          :title="t('photos.settings')"
          @click.stop="$emit('gear', $event)"
        >
          ⚙
        </button>
        <button
          v-piece="{ kind: 'icon-button', key: 'photos.openInGallery' }"
          class="btn-icon btn-icon--row btn-open-gallery"
          :title="t('photos.openInGallery')"
          @click.stop="$emit('open-gallery')"
          v-html="imageSvg"
        ></button>
      </div>
    </div>
    <div
      v-if="dsoChips.length > 0 || labelChips.length > 0 || poiChips.length > 0"
      class="photo-item-chips"
    >
      <span
        v-for="(poi, idx) in poiChips"
        :key="`${poi.categoryId}|${poi.name}|${idx}`"
        v-piece="{ kind: 'badge', record: `poi:${poi.name}` }"
        class="tag-chip poi-chip"
        :class="{ 'poi-chip--icon': poiTypeIcon(poi.categoryId) }"
        :style="{ '--poi-color': resolveCategory(poi.categoryId, poiCategories).color }"
        :title="resolveCategory(poi.categoryId, poiCategories).name"
      >
        <span
          v-if="poiTypeIcon(poi.categoryId)"
          class="poi-marker"
          v-html="poiTypeIcon(poi.categoryId)"
        ></span>
        {{ poi.name }}
      </span>
      <PhotoChip
        v-for="id in sortedDsoChips"
        :key="id"
        v-piece="{ kind: 'badge', record: id }"
        :text="id"
        :is-label="false"
        @click="$emit('dso-chip', id)"
      />
      <PhotoChip
        v-for="label in labelChips"
        :key="label"
        v-piece="{ kind: 'badge', record: `label:${label}` }"
        :text="label"
        :is-label="true"
        @click="$emit('label-chip', label)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { t } from '../../i18n';
import { vPiece } from '../../piece';
import PhotoChip from './PhotoChip.vue';
import EyeToggleButton from '../base/EyeToggleButton.vue';
import imageSvg from '../../icons/image.svg?raw';
import type { PlacedPhoto } from '../../photo-overlay';
import type { PointOfInterest } from '@myastrosky/core/types';
import { usePoiCategoriesStore } from '@myastrosky/app-state/stores/poi-categories';
import { useSharedSkiesStore } from '@myastrosky/app-state/stores/shared-skies';
import { resolveCategory } from '@myastrosky/core/poi';
import { poiTypeIcon } from '../../poi-icons';
import { sortDsoIdsByImportance } from '@myastrosky/core/catalog/dso-registry';

const props = withDefaults(
  defineProps<{
    placed: PlacedPhoto;
    dsoChips?: string[];
    labelChips?: string[];
    poiChips?: PointOfInterest[];
  }>(),
  { dsoChips: () => [], labelChips: () => [], poiChips: () => [] },
);
// The objects' chips, the most important catalogue first (Messier, NGC, IC, …).
const sortedDsoChips = computed(() => sortDsoIdsByImportance(props.dsoChips));

const poiCategoriesStore = usePoiCategoriesStore();
poiCategoriesStore.ensureLoaded();
const sharedSkies = useSharedSkiesStore();
// A visited sky's points of interest take their colours from its sender's categories, not from the user's.
const poiCategories = computed(() =>
  props.placed.photo.sharedSkyId ? sharedSkies.visitPoiCategories : poiCategoriesStore.categories,
);

defineEmits<{
  'name-click': [];
  toggle: [];
  gear: [event: MouseEvent];
  'open-gallery': [];
  'dso-chip': [id: string];
  'label-chip': [label: string];
}>();
</script>
