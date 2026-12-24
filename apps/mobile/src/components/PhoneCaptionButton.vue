<script setup lang="ts">
import { IonButton } from '@ionic/vue';
import AppIcon from './AppIcon.vue';
import { vPiece } from '../piece';

// A round icon with a word under it (`.mob-caption-btn`), for the actions of an object picked on the map. `label` is the
// whole action, read aloud ("Ajouter un cadre"); `caption` the word printed ("Cadre").
defineProps<{ icon: string; caption: string; label: string }>();
const emit = defineEmits<{ click: [event: MouseEvent] }>();
</script>

<template>
  <IonButton
    v-piece="'button'"
    fill="clear"
    class="mob-caption-btn"
    :aria-label="label"
    @click="emit('click', $event)"
  >
    <span class="mob-caption-btn-content">
      <span class="mob-caption-btn-disc"><AppIcon cls="mob-icon--sm" :svg="icon" /></span>
      <span class="m-caption">{{ caption }}</span>
    </span>
  </IonButton>
</template>
