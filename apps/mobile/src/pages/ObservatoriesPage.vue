<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { IonPage, IonContent, IonList, onIonViewWillEnter } from '@ionic/vue';
import { t } from '@myastrosky/core/i18n/index';
import { foldText, foldedWords, includesEveryWord } from '@myastrosky/core/text-fold';
import { formatDmsHemisphere } from '@myastrosky/core/goto-init';
import type { ObservatoryData } from '@myastrosky/core/domain/observatories';
import { useObservatoriesStore } from '@myastrosky/app-state/stores/observatories';
import PhoneTopBar from '../components/PhoneTopBar.vue';
import PhoneBackButton from '../components/PhoneBackButton.vue';
import PhoneField from '../components/PhoneField.vue';
import PhoneRow from '../components/PhoneRow.vue';
import PhoneFab from '../components/PhoneFab.vue';
import PhoneIconButton from '../components/PhoneIconButton.vue';
import AppIcon from '../components/AppIcon.vue';
import telescopeIcon from '@icons/telescope.svg?raw';
import { vPiece } from '../piece';

// The board "Réglages, observatoires": every observatory with its position and elevation, searchable by name; a tap
// opens the editor, its telescope button the goto initialisation info, the plus adds one.
const router = useRouter();
const store = useObservatoriesStore();
const query = ref('');

void store.load();
onIonViewWillEnter(() => void store.load());

const shown = computed(() => {
  const words = foldedWords(query.value);
  return words.length === 0
    ? store.observatories
    : store.observatories.filter((o) => includesEveryWord(foldText(o.name), words));
});

function summary(o: ObservatoryData): string {
  const parts = [formatDmsHemisphere(o.lat, 'N', 'S'), formatDmsHemisphere(o.lon, 'E', 'W')];
  if (o.elevationM !== null) parts.push(`${o.elevationM} m`);
  return parts.join(' · ');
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
      <div class="mob-scroll mob-page-fill mob-page-column mob-page-pad mob-page-safe">
        <PhoneField
          v-model="query"
          type="search"
          :placeholder="t('observatory.search')"
          :aria-label="t('observatory.search')"
        />
        <IonList class="mob-list" lines="none">
          <PhoneRow
            v-for="o in shown"
            :key="o.id"
            :data-record="o.id"
            :title="o.name"
            :subs="[summary(o)]"
            roomy
            button
            chevron
            @click="router.push(`/settings/observatories/${o.id}`)"
          >
            <template #trail>
              <span @click.stop>
                <PhoneIconButton
                  :label="t('observatory.goto')"
                  @click="router.push(`/settings/observatories/${o.id}/goto`)"
                  ><AppIcon :svg="telescopeIcon"
                /></PhoneIconButton>
              </span>
            </template>
          </PhoneRow>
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
