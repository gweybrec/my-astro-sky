<script setup lang="ts" generic="V extends string">
import { IonRadio, IonRadioGroup } from '@ionic/vue';
import { vPiece } from '../piece';

// A group of choice rows (`.mob-row` with the design system's `.mob-radio` at the right end) on Ionic's radio group:
// the whole row is the tap target, and a tap reports `pick` even on the row already chosen. Nothing is chosen while
// `modelValue` is undefined.
defineProps<{
  /** `sub`: a second line under the name (an observatory's position). */
  options: readonly { value: V; label: string; sub?: string }[];
  /** The accessible name of the group (the item the choice is about). */
  label?: string;
}>();
const model = defineModel<V | undefined>();
const emit = defineEmits<{ pick: [value: V] }>();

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
      @click="choose(o.value)"
    >
      <span class="mob-row-body">
        <span class="mob-row-title mob-row-title--wrap m-body">{{ o.label }}</span>
        <span v-if="o.sub" class="mob-row-sub m-secondary">{{ o.sub }}</span>
      </span>
    </IonRadio>
  </IonRadioGroup>
</template>
