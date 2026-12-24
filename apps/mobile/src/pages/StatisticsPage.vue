<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { IonPage, IonContent, IonList } from '@ionic/vue';
import { t } from '@myastrosky/core/i18n/index';
import {
  DSO_CATALOGS_ALL,
  getDSOById,
  listCatalogEntries,
} from '@myastrosky/core/catalog/dso-registry';
import { getPhotos } from '@myastrosky/app-state/api';
import PhoneTopBar from '../components/PhoneTopBar.vue';
import PhoneBackButton from '../components/PhoneBackButton.vue';
import PhoneRow from '../components/PhoneRow.vue';
import PhoneSkyCard from '../components/PhoneSkyCard.vue';
import SkyCheckSheet from './sky/SkyCheckSheet.vue';
import { catalogsReady } from '../catalogs';
import { useStatisticsConstellations } from '../composables/useStatisticsFilter';
import { vPiece } from '../piece';

// The desktop's statistics (the 🏆 button), with the same constellation filter: each catalogue as a picture of the whole
// sky, its objects lit once photographed, with the "photographed / total" count under it. A tap opens the catalogue's
// map and objects, in the same constellations.
const router = useRouter();
const photographedIds = ref<Set<string>>(new Set());
const constellationsOpen = ref(false);
const {
  options: constellationOptions,
  selected: selectedConstellations,
  load: loadConstellations,
} = useStatisticsConstellations();

// The star and deep-sky registries load after the first screen: read them once they are there.
onMounted(async () => {
  const [photos] = await Promise.all([getPhotos(), catalogsReady()]);
  loadConstellations();
  const ids = new Set<string>();
  for (const photo of photos) {
    for (const dsoId of photo.dsoIds) {
      const dso = getDSOById(dsoId);
      if (dso) ids.add(dso.id);
    }
  }
  photographedIds.value = ids;
  ready.value = true;
});

const countOf = (n: number, total: number) => t('mobile.targets.countOf', { n, total });
const countAria = (label: string, n: number, total: number) =>
  t('mobile.targets.countAria', { label, n, total });

const ready = ref(false);
const catalogs = computed(() => {
  const constellations =
    selectedConstellations.value.length === constellationOptions.value.length
      ? null
      : new Set(selectedConstellations.value);
  return DSO_CATALOGS_ALL.map((id) => ({
    id,
    entries: ready.value ? listCatalogEntries(id, photographedIds.value, constellations) : [],
  }));
});
</script>

<template>
  <IonPage>
    <PhoneTopBar>
      <PhoneBackButton fallback="/tabs/settings" />
      <h1 v-piece="'topbar-title'" class="mob-topbar-title mob-topbar-title--grow m-title">
        {{ t('stats.modalTitle') }}
      </h1>
    </PhoneTopBar>
    <IonContent :scroll-y="false">
      <div class="mob-scroll mob-page mob-page-fill mob-page-column">
        <IonList class="mob-list" lines="none">
          <PhoneRow
            :title="t('targets.constellationFilter')"
            :value="countOf(selectedConstellations.length, constellationOptions.length)"
            :aria-label="
              countAria(
                t('targets.constellationFilter'),
                selectedConstellations.length,
                constellationOptions.length,
              )
            "
            button
            chevron
            @click="constellationsOpen = true"
          />
        </IonList>
        <div class="mob-sky-cards">
          <PhoneSkyCard
            v-for="cat in catalogs"
            :key="cat.id"
            :data-key="`dso.catalogLabels.${cat.id}`"
            :title="t(`dso.catalogLabels.${cat.id}`)"
            :entries="cat.entries"
            :label="t('stats.catalog.open', { catalog: t(`dso.catalogLabels.${cat.id}`) })"
            @click="router.push(`/settings/statistics/${cat.id}`)"
          />
        </div>
      </div>
    </IonContent>
    <SkyCheckSheet
      v-model:open="constellationsOpen"
      v-model:selected="selectedConstellations"
      :title="t('targets.constellationFilter')"
      :options="constellationOptions"
    />
  </IonPage>
</template>
