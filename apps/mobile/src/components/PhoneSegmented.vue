<script setup lang="ts" generic="V extends string">
import { vPiece } from '../piece';
// A choice among a few short values side by side (`.mob-seg` of the design system): one row of equal buttons, the
// chosen one filled. For values that fit a row whatever the screen; a longer list is a `PhoneRadioGroup`.
defineProps<{
  /** A `disabled` choice is greyed out and cannot be pressed. */
  options: readonly { value: V; label: string; disabled?: boolean }[];
  /** The accessible name of the group (what the choice is about). */
  label: string;
}>();
// A press does not take the focus (`mousedown.prevent`), so a search field above keeps it and its keyboard stays up.
const model = defineModel<V | undefined>();
</script>

<template>
  <div class="mob-form-row">
    <div class="mob-seg" role="radiogroup" :aria-label="label">
      <button
        v-for="o in options"
        :key="o.value"
        v-piece="{ kind: 'segment', value: String(o.value) }"
        type="button"
        class="mob-seg-btn m-body"
        role="radio"
        :aria-checked="model === o.value"
        :disabled="o.disabled"
        @mousedown.prevent
        @click="model = o.value"
      >
        {{ o.label }}
      </button>
    </div>
  </div>
</template>
