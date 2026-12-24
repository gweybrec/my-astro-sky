<script setup lang="ts">
import { IonItem } from '@ionic/vue';
import { t } from '@myastrosky/core/i18n/index';
import PhoneBadge from './PhoneBadge.vue';
import PhoneIconButton from './PhoneIconButton.vue';
import AppIcon from './AppIcon.vue';
import mapPinIcon from '@icons/map-pin.svg?raw';
import { vPiece } from '../piece';

// An object of a catalogue (board "Réglages, statistiques, un catalogue"): its designation, the green "Photographié"
// badge once photographed and the rating's stars at the right end; its name in the language under it; then its type
// and magnitude. Its map button at the end shows it on the sky map; with `selectable` a tap on the rest picks it.
defineProps<{
  designation: string;
  /** Its name in the language, when it has one besides its designation. */
  name?: string;
  photographed: boolean;
  typeLabel: string;
  /** The magnitude line ("Mag 7.4"); none without a magnitude. */
  magnitude?: string;
  /** The stars of the rating ("★★★★☆"). */
  rating?: string;
  /** The rating's spoken form ("Intérêt photo : 4 sur 5"). */
  ratingLabel?: string;
  /** A tap on the row picks the object (the map of its catalogue goes to it). */
  selectable?: boolean;
}>();
const emit = defineEmits<{ map: []; select: [] }>();
</script>

<template>
  <IonItem v-piece="'row'" class="mob-row mob-row--roomy" lines="none" :detail="false">
    <div class="mob-row-line">
      <component
        :is="selectable ? 'button' : 'span'"
        class="mob-row-body"
        :class="{ 'phone-object-select': selectable }"
        :type="selectable ? 'button' : undefined"
        @click="selectable && emit('select')"
      >
        <span class="mob-target-head phone-object-head">
          <span class="mob-row-title m-body">{{ designation }}</span>
          <PhoneBadge v-if="photographed" kind="success">{{
            t('stats.catalog.photographed')
          }}</PhoneBadge>
          <span
            v-if="rating"
            v-piece="'rating'"
            class="mob-rating m-secondary"
            :aria-label="ratingLabel"
            >{{ rating }}</span
          >
        </span>
        <span v-if="name" class="mob-row-sub m-secondary">{{ name }}</span>
        <span class="mob-row-sub mob-meta m-secondary">
          <PhoneBadge kind="type">{{ typeLabel }}</PhoneBadge>
          <span v-if="magnitude">{{ magnitude }}</span>
        </span>
      </component>
      <span class="mob-row-trail">
        <PhoneIconButton
          :label="t('stats.catalog.showOnMap', { name: designation })"
          @click="emit('map')"
        >
          <AppIcon :svg="mapPinIcon" />
        </PhoneIconButton>
      </span>
    </div>
  </IonItem>
</template>
