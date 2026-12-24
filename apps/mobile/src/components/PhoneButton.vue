<script setup lang="ts">
import { computed } from 'vue';
import { IonButton, IonSpinner } from '@ionic/vue';
import { vPiece } from '../piece';

// The design system's text button (`.mob-btn`) on Ionic's button. Roles follow the desktop: the default is the
// ghost/cancel button, `action` the accent fill, `confirm` the green save/validate button, `danger` the outlined
// inline delete, `dangerFill` the red choice of a dialog, `field` a readout that opens a picker, `text` no border.
const props = withDefaults(
  defineProps<{
    variant?: 'default' | 'action' | 'confirm' | 'danger' | 'dangerFill' | 'field' | 'text';
    size?: 'md' | 'lg';
    block?: boolean;
    /** A 48 px square button that holds only an icon (the magnifier beside a field). */
    icon?: boolean;
    /** A round button 40 px high, its tap area 48 px: a soft fill instead of a border; `danger` is red words alone. */
    pill?: boolean;
    disabled?: boolean;
    /** A toggle that is on (the selected fill; Ionic keeps aria-pressed off the host, so the class carries it). */
    pressed?: boolean;
    /** Waits for a screen that is not built yet: drawn as the board draws it, without a tap. */
    waiting?: boolean;
    /** Its action is running: the spinner before the label, not dimmed, no tap until it ends. */
    busy?: boolean;
    /** Cannot be used now: drawn as a disabled button, but a tap still comes through (the screen says why). */
    unavailable?: boolean;
    /** Type style of the label: the filled roles are in the strong weight, a field is in the secondary size. */
    textStyle?: 'body' | 'strong' | 'secondary';
  }>(),
  { variant: 'default', size: 'md', textStyle: undefined },
);

const VARIANT_CLASS = {
  default: '',
  action: 'mob-btn--action',
  confirm: 'mob-btn--confirm',
  danger: 'mob-btn--danger',
  dangerFill: 'mob-btn--danger-fill',
  field: 'mob-btn--field',
  text: 'mob-btn--text',
} as const;

const typeClass = computed(() => {
  const style =
    props.textStyle ??
    (props.variant === 'action' || props.variant === 'confirm' || props.variant === 'dangerFill'
      ? 'strong'
      : props.variant === 'field'
        ? 'secondary'
        : 'body');
  return { body: 'm-body', strong: 'm-body-strong', secondary: 'm-secondary' }[style];
});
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
        'mob-btn--lg': size === 'lg',
        'mob-btn--block': block,
        'mob-btn--icon': icon,
        'mob-btn--pill': pill,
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
