<script setup lang="ts">
import { computed } from 'vue';
import { IonButton, IonSpinner } from '@ionic/vue';
import { vPiece } from '../piece';

// The button with words of both apps (`.mob-btn`, @myastrosky/core/buttons.css) on Ionic's button, in one of its four
// roles: neutral by default, `action` blue, `confirm` green, `danger` red. `field` is not a button but a readout that
// opens a picker, in the frame of a field.
const props = withDefaults(
  defineProps<{
    variant?: 'default' | 'action' | 'confirm' | 'danger' | 'field';
    block?: boolean;
    /** A round button that holds only an icon (the magnifier beside a field). */
    icon?: boolean;
    disabled?: boolean;
    /** A toggle that is on (the selected fill; Ionic keeps aria-pressed off the host, so the class carries it). */
    pressed?: boolean;
    /** Waits for a screen that is not built yet: drawn as the board draws it, without a tap. */
    waiting?: boolean;
    /** Its action is running: the spinner before the label, not dimmed, no tap until it ends. */
    busy?: boolean;
    /** Cannot be used now: drawn as a disabled button, but a tap still comes through (the screen says why). */
    unavailable?: boolean;
    /** Type style of a field's value. */
    textStyle?: 'body' | 'secondary';
  }>(),
  { variant: 'default', textStyle: 'secondary' },
);

const VARIANT_CLASS = {
  default: '',
  action: 'mob-btn--action',
  confirm: 'mob-btn--confirm',
  danger: 'mob-btn--danger',
  field: 'mob-btn--field',
} as const;

const typeClass = computed(() => (props.variant === 'field' ? `m-${props.textStyle}` : ''));
</script>

<template>
  <IonButton
    v-piece="'button'"
    fill="clear"
    :disabled="disabled"
    :aria-disabled="waiting || busy || unavailable ? 'true' : undefined"
    :aria-busy="busy ? 'true' : undefined"
    :aria-pressed="pressed === undefined ? undefined : String(pressed)"
    class="mob-btn"
    :class="[
      VARIANT_CLASS[variant],
      typeClass,
      {
        'mob-btn--pressed': pressed,
        'mob-btn--block': block,
        'mob-btn--icon': icon,
        'mob-btn--busy': busy,
        'mob-btn--unavailable': unavailable,
      },
    ]"
  >
    <span class="mob-btn-content" :class="typeClass"
      ><IonSpinner v-if="busy" name="crescent" class="mob-spinner" aria-hidden="true" /><slot
    /></span>
  </IonButton>
</template>
