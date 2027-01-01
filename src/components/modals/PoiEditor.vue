<template>
  <div v-piece="{ kind: 'form-row', key: 'modal.metadataPoi' }" class="metadata-field">
    <label class="metadata-label">{{ t('modal.metadataPoi') }}</label>

    <!-- Existing POIs, as colour-coded chips (× removes inline) -->
    <div class="tag-chips" v-if="pois.length">
      <span
        v-for="(poi, idx) in pois"
        :key="`${poi.categoryId}|${poi.name}|${idx}`"
        v-piece="{ kind: 'badge', record: `poi:${poi.name}` }"
        class="tag-chip poi-chip"
        :class="{ 'poi-chip--icon': poiTypeIcon(poi.categoryId) }"
        :style="{ '--poi-color': resolveCategory(poi.categoryId, categories).color }"
        :title="resolveCategory(poi.categoryId, categories).name"
      >
        <span
          v-if="poiTypeIcon(poi.categoryId)"
          class="poi-marker"
          v-html="poiTypeIcon(poi.categoryId)"
        ></span>
        {{ poi.name }}
        <button type="button" class="tag-chip-remove" @click="removePoi(idx)">×</button>
      </span>
    </div>

    <div class="flex gap-2 flex-wrap mt-2">
      <button
        v-piece="'button'"
        type="button"
        class="btn-cancel btn--compact"
        :disabled="!isSolved"
        :title="isSolved ? undefined : t('poi.addNeedsSolve')"
        @click="onAddPoi"
      >
        {{ t('poi.addPoi') }}
      </button>
      <button
        v-if="isSolved"
        v-piece="'button'"
        type="button"
        class="btn-cancel btn--compact"
        @click="onIdentifyAsteroid"
      >
        {{ t('asteroid.menuLabel') }}
      </button>
      <button
        v-if="isSolved"
        v-piece="'button'"
        type="button"
        class="btn-cancel btn--compact"
        @click="onIdentifySupernovae"
      >
        {{ t('supernova.menuLabel') }}
      </button>
      <button
        v-if="isSolved"
        v-piece="'button'"
        type="button"
        class="btn-cancel btn--compact"
        @click="onIdentifyComets"
      >
        {{ t('comet.menuLabel') }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { Photo, PointOfInterest } from '@myastrosky/core/types';
import { t } from '../../i18n';
import { usePoiCategoriesStore } from '@myastrosky/app-state/stores/poi-categories';
import { resolveCategory } from '@myastrosky/core/poi';
import { poiTypeIcon } from '../../poi-icons';
import { isPhotoSolved, mergeIdentifiedPois } from '@myastrosky/core/photo-identify';
import {
  triggerAsteroidModal,
  triggerSupernovaModal,
  triggerCometModal,
  triggerPoiAddModal,
} from '../../ui';
import { showToast } from '../../toast';
import { vPiece } from '../../piece';

// `photo` is optional/nullable because PoiEditor is also used before a photo
// exists yet (a photo of "Ajouter des photos" not saved yet — see BatchPhotoDetail.vue). Every
// trigger here opens a modal that needs a real, already-solved, server-hosted
// photo (to show the image and turn a click into RA/Dec): until one is
// available the identify buttons don't render, and "+ Ajouter un point
// d'intérêt" stays visible but disabled, with a tooltip saying why.
const props = defineProps<{ pois: PointOfInterest[]; photo?: Photo | null }>();
const emit = defineEmits<{ 'update:pois': [PointOfInterest[]] }>();

const isSolved = computed(() => !!props.photo && isPhotoSolved(props.photo));

function onIdentifyAsteroid() {
  if (!props.photo) return;
  triggerAsteroidModal(props.photo, (_photo, pois) => addIdentifiedPois(pois, 'asteroid.added'));
}

// Several asteroids / supernovae / comets can be added at once; one already on
// the photo (same name and type) is skipped rather than duplicated.
function addIdentifiedPois(pois: PointOfInterest[], toastKey: string) {
  const { merged, fresh } = mergeIdentifiedPois(props.pois, pois);
  if (!fresh.length) {
    if (pois.length) showToast({ message: t('poi.alreadyListed'), type: 'info', duration: 3000 });
    return;
  }
  emit('update:pois', merged);
  showToast({
    message: t(toastKey, { names: fresh.map((p) => p.name).join(', ') }),
    type: 'info',
    duration: 3000,
  });
}

function onIdentifySupernovae() {
  if (!props.photo) return;
  triggerSupernovaModal(props.photo, (_photo, pois) => addIdentifiedPois(pois, 'supernova.added'));
}

function onIdentifyComets() {
  if (!props.photo) return;
  triggerCometModal(props.photo, (_photo, pois) => addIdentifiedPois(pois, 'comet.added'));
}

const categoriesStore = usePoiCategoriesStore();
const categories = computed(() => categoriesStore.categories);

categoriesStore.ensureLoaded();

function onAddPoi() {
  if (!props.photo) return;
  triggerPoiAddModal(props.photo, (_photo, pois) => addIdentifiedPois(pois, 'poi.added'));
}

function removePoi(idx: number) {
  emit(
    'update:pois',
    props.pois.filter((_, i) => i !== idx),
  );
}
</script>
