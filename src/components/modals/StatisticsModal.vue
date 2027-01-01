<template>
  <BaseModal
    :title="t('stats.modalTitle')"
    size="default"
    :body-class="openCatalog ? 'flex-col !overflow-hidden' : 'modal-form-body'"
    :modal-class="
      openCatalog
        ? 'h-[90vh] !w-[min(1240px,94vw)] !max-w-none'
        : '!w-[min(1000px,94vw)] !max-w-none'
    "
    data-key="stats.modalTitle"
    @close="emit('close')"
  >
    <template v-if="openCatalog" #title>
      <div class="flex items-center gap-4 min-w-0">
        <button
          v-piece="'icon-button'"
          type="button"
          class="modal-close inline-flex items-center"
          :title="t('stats.catalog.back')"
          :aria-label="t('stats.catalog.back')"
          @click="openCatalog = null"
        >
          <span v-html="arrowLeftSvg" class="inline-flex w-[1em] h-[1em]" aria-hidden="true"></span>
        </button>
        <h2 class="truncate">
          {{ t('stats.modalTitle') }} · {{ t(`dso.catalogLabels.${openCatalog}`) }}
        </h2>
        <span class="shrink-0 text-body text-label"
          >{{ opened?.photographed }} / {{ opened?.entries.length }}</span
        >
      </div>
    </template>

    <StatisticsCatalog
      v-if="openCatalog"
      v-model:constellations="selectedConstellations"
      :catalog="openCatalog"
      :photographed-ids="photographedIds"
      @show-on-map="showOnMap"
    />

    <template v-else>
      <ConstellationSelector v-model="selectedConstellations" />

      <div class="grid grid-cols-3 gap-x-7 gap-y-9">
        <button
          v-for="cat in catalogs"
          :key="cat.id"
          v-piece="{ kind: 'count-row', value: cat.id }"
          type="button"
          class="flex flex-col min-w-0 p-0 rounded-md bg-transparent border-none text-left cursor-pointer [font-family:var(--font-ui)] hover:opacity-80"
          :aria-label="
            t('stats.catalog.open', { catalog: t(`dso.catalogLabels.${cat.id}`) }) +
            '. ' +
            t('stats.catalog.count', {
              catalog: t(`dso.catalogLabels.${cat.id}`),
              n: cat.photographed,
              total: cat.entries.length,
            })
          "
          @click="openCatalog = cat.id"
        >
          <CatalogSkyOval :entries="cat.entries" />
          <span class="mt-3 max-w-full truncate text-sub text-primary">{{
            t(`dso.catalogLabels.${cat.id}`)
          }}</span>
          <span class="text-body text-secondary tabular-nums"
            ><span class="text-bright font-medium">{{
              cat.photographed.toLocaleString(lang)
            }}</span>
            / {{ cat.entries.length.toLocaleString(lang) }}</span
          >
        </button>
      </div>
    </template>
  </BaseModal>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import BaseModal from '../base/BaseModal.vue';
import ConstellationSelector from '../panels/ConstellationSelector.vue';
import CatalogSkyOval from '../panels/CatalogSkyOval.vue';
import StatisticsCatalog from './StatisticsCatalog.vue';
import { useI18n } from '../../composables/useI18n';
import {
  DSO_CATALOGS_ALL,
  getDSOById,
  listCatalogEntries,
  type DSOCatalog,
} from '../../dso-catalog';
import { getPhotos } from '../../api';
import { useUiStore } from '../../stores/ui';
import { selectDSOInSearch } from '../../ui';
import type { DSO } from '@myastrosky/core/types';
import { vPiece } from '../../piece';
import arrowLeftSvg from '../../icons/arrow-left.svg?raw';

const emit = defineEmits<{ close: [] }>();

const { t, lang } = useI18n();
const uiStore = useUiStore();

const selectedConstellations = ref<string[] | null>(null);
const photographedIds = ref<Set<string>>(new Set());
/** The catalogue whose objects are listed, or null for the list of catalogues. */
const openCatalog = ref<DSOCatalog | null>(null);

onMounted(async () => {
  const photos = await getPhotos();
  const ids = new Set<string>();
  for (const photo of photos) {
    for (const dsoId of photo.dsoIds) {
      const dso = getDSOById(dsoId);
      if (dso) ids.add(dso.id);
    }
  }
  photographedIds.value = ids;
});

/** Every catalogue with its objects in the chosen constellations. */
const catalogs = computed(() => {
  const constellations = selectedConstellations.value
    ? new Set(selectedConstellations.value)
    : null;
  return DSO_CATALOGS_ALL.map((id) => {
    const entries = listCatalogEntries(id, photographedIds.value, constellations);
    return { id, entries, photographed: entries.filter((e) => e.photographed).length };
  });
});
const opened = computed(() => catalogs.value.find((c) => c.id === openCatalog.value));

/** The map, on the object, with its information panel open (as a click on it). */
function showOnMap(dso: DSO) {
  emit('close');
  uiStore.switchView('skymap');
  selectDSOInSearch(dso.id);
}
</script>
