<script setup lang="ts">
import { IonModal } from '@ionic/vue';
import PhoneButton from './PhoneButton.vue';
import PhoneProgressRow from './PhoneProgressRow.vue';
import { vPiece } from '../piece';

// A blocking message while something runs (board "Réglages, sauvegarde en cours, avec progression"): its title, its
// progress, and one red button that stops it. Nothing behind it answers while it is open: neither a tap outside nor the
// back button closes it; the page closes it when the work is over or stopped.
const props = defineProps<{
  open: boolean;
  title: string;
  /** What is running ("Création de la sauvegarde…"). */
  label: string;
  /** 0-100. */
  percent: number;
  /** The percentage as shown ("42 %"). */
  value: string;
  /** The button that stops it ("Interrompre la sauvegarde"). */
  stopLabel: string;
  /** What the stop does, above the button, when it keeps something (board "Réglages, restauration en cours, avec
   *  progression"). */
  note?: string;
}>();
const emit = defineEmits<{ stop: [] }>();

// Ionic asks before any close: the back button's is refused while the work runs; the page's own, once `open` is false,
// goes through (a plain `false` would also refuse it, and the dialog would stay over the page).
const mayClose = () => !props.open;
</script>

<template>
  <IonModal
    :is-open="open"
    :can-dismiss="mayClose"
    :backdrop-dismiss="false"
    class="mob-dialog-modal"
    data-test="progress-dialog"
  >
    <div
      v-piece="'dialog'"
      class="phone-progress-dialog"
      role="alertdialog"
      aria-modal="true"
      :aria-label="title"
    >
      <h2 class="phone-progress-dialog-title">{{ title }}</h2>
      <PhoneProgressRow
        :data-key="$attrs['data-key']"
        :title="label"
        :value="value"
        :percent="percent"
      />
      <p v-if="note" class="phone-progress-dialog-note m-secondary" data-test="progress-note">
        {{ note }}
      </p>
      <div class="mob-dialog-buttons">
        <PhoneButton
          variant="dangerFill"
          size="lg"
          :data-key="$attrs['data-stop-label-key']"
          @click="emit('stop')"
        >
          {{ stopLabel }}
        </PhoneButton>
      </div>
    </div>
  </IonModal>
</template>
