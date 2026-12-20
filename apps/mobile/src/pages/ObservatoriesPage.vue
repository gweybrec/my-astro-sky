<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { IonPage, IonContent, IonList, onIonViewWillEnter } from '@ionic/vue';
import { t } from '@myastrosky/core/i18n/index';
import { foldText, foldedWords, includesEveryWord } from '@myastrosky/core/text-fold';
import { mergeFilteredOrder } from '@myastrosky/core/photo-draw-order';
import { useObservatoriesStore } from '@myastrosky/app-state/stores/observatories';
import PhoneTopBar from '../components/PhoneTopBar.vue';
import PhoneBackButton from '../components/PhoneBackButton.vue';
import PhoneField from '../components/PhoneField.vue';
import PhoneReorderList from '../components/PhoneReorderList.vue';
import ObservatoryRow from '../components/ObservatoryRow.vue';
import PhoneFab from '../components/PhoneFab.vue';
import { useErrorToast } from '../composables/useErrorToast';
import { vPiece } from '../piece';

// The board "Réglages, observatoires": every observatory with its position and elevation, searchable by name; a tap
// opens the editor, its telescope button the goto initialisation info, the plus adds one. Dragging a row by its handle
// changes the order of every list of observatories; a single observatory has no handle.
const router = useRouter();
const store = useObservatoriesStore();
const { showError } = useErrorToast();
const query = ref('');

void store.load();
onIonViewWillEnter(() => void store.load());

const shown = computed(() => {
  const words = foldedWords(query.value);
  return words.length === 0
    ? store.observatories
    : store.observatories.filter((o) => includesEveryWord(foldText(o.name), words));
});

async function onReorder(ids: string[]) {
  try {
    // During a search, the observatories not shown keep their places.
    const all = store.observatories.map((o) => o.id);
    await store.reorder(mergeFilteredOrder(all, ids, new Set(ids)));
  } catch (error) {
    void showError(error);
  }
}
</script>

<template>
  <IonPage>
    <PhoneTopBar>
      <PhoneBackButton fallback="/tabs/settings" />
      <h1 v-piece="'topbar-title'" class="mob-topbar-title mob-topbar-title--grow m-title">
        {{ t('observatory.title') }}
      </h1>
    </PhoneTopBar>
    <IonContent :scroll-y="false">
      <div class="mob-scroll mob-page mob-page-fill mob-page-column mob-page-safe">
        <PhoneField
          v-model="query"
          type="search"
          :placeholder="t('observatory.search')"
          :aria-label="t('observatory.search')"
        />
        <PhoneReorderList
          v-if="store.observatories.length > 1"
          :items="
            shown.map((o) => ({ id: o.id, handleLabel: t('mobile.plans.drag', { name: o.name }) }))
          "
          @reorder="onReorder"
        >
          <template #row="{ id }">
            <ObservatoryRow v-if="store.byId.get(id)" :observatory="store.byId.get(id)!" />
          </template>
        </PhoneReorderList>
        <IonList v-else class="mob-list" lines="none">
          <ObservatoryRow v-for="o in shown" :key="o.id" :observatory="o" />
        </IonList>
      </div>
      <PhoneFab
        :label="t('observatory.add')"
        flush
        @click="router.push('/settings/observatories/new')"
      />
    </IonContent>
  </IonPage>
</template>
