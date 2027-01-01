<script setup lang="ts" generic="V extends string">
import { IonRadio, IonRadioGroup } from '@ionic/vue';
import AppIcon from './AppIcon.vue';
import { vPiece } from '../piece';

// A group of choice rows (`.mob-row` with the design system's `.mob-radio` at the right end) on Ionic's radio group:
// the whole row is the tap target, and a tap reports `pick` even on the row already chosen. Nothing is chosen while
// `modelValue` is undefined. The `title-end` slot follows a name on its line (a mark that the solver uses the hint).
interface RadioOption {
  value: V;
  label: string;
  /** A second line under the name (an observatory's position, where a solver runs). */
  sub?: string;
  /** SVG markup of an icon before the second line. */
  subIcon?: string;
  /** The second line in the accent colour (the photo leaves the phone). */
  accent?: boolean;
  /** A last line in the warning colour: what the choice still needs. */
  warning?: string;
  /** Greyed out: it cannot be chosen now (the second line says why). */
  disabled?: boolean;
}
defineProps<{
  options: readonly RadioOption[];
  /** The accessible name of the group (the item the choice is about). */
  label?: string;
}>();
const model = defineModel<V | undefined>();
const emit = defineEmits<{ pick: [value: V] }>();
defineSlots<{ 'title-end'?: (props: { option: RadioOption }) => unknown }>();

// Ionic reports the tap before its change: the value is applied first, so that whatever the pick sets off (a sheet
// closing, a search) reads the new value. The change Ionic reports after that tap is then not applied a second time;
// a change without a tap (the keyboard) is.
let tapped: V | undefined;
function choose(value: V) {
  tapped = value;
  model.value = value;
  emit('pick', value);
}
function changed(value: V) {
  if (value === tapped) {
    tapped = undefined;
    return;
  }
  model.value = value;
}
</script>

<template>
  <IonRadioGroup
    class="mob-radio-group"
    :value="model"
    :aria-label="label"
    @ion-change="changed($event.detail.value)"
  >
    <IonRadio
      v-for="o in options"
      :key="o.value"
      v-piece="{ kind: 'choice-row', value: String(o.value) }"
      class="mob-row mob-radio-row"
      :value="o.value"
      justify="space-between"
      label-placement="start"
      :disabled="o.disabled"
      @click="!o.disabled && choose(o.value)"
    >
      <span class="mob-row-body">
        <span v-if="$slots['title-end']" class="mob-row-title m-body phone-row-title-line"
          ><span>{{ o.label }}</span
          ><slot name="title-end" :option="o"
        /></span>
        <span v-else class="mob-row-title mob-row-title--wrap m-body">{{ o.label }}</span>
        <span
          v-if="o.sub"
          class="mob-row-sub m-secondary"
          :class="{
            'mob-row-sub--wrap': !o.subIcon,
            'phone-row-sub--accent': o.accent,
            'phone-row-sub--icon': o.subIcon,
          }"
          ><AppIcon v-if="o.subIcon" :svg="o.subIcon" />{{ o.sub }}</span
        >
        <span v-if="o.warning" class="mob-row-sub mob-row-sub--wrap m-secondary mob-status--warn">{{
          o.warning
        }}</span>
      </span>
    </IonRadio>
  </IonRadioGroup>
</template>
