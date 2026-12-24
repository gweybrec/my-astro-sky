<script setup lang="ts">
import { vPiece } from '../piece';

// The figures of an object picked on the map (`.mob-figures`): each value in large over its name in small, side by side,
// as many to a line as fit.
defineProps<{
  figures: {
    label: string;
    /** The translation key of `label`, added by the build beside `label: t(…)` (scripts/vue-piece-keys.mjs). */
    labelKey?: string;
    value: string;
  }[];
}>();
</script>

<template>
  <div v-piece="'facts'" class="mob-figures">
    <div
      v-for="figure in figures"
      :key="figure.label"
      v-piece="'fact'"
      :data-key="figure.labelKey"
      class="mob-figure"
    >
      <span class="mob-figure-value">{{ figure.value }}</span>
      <span class="mob-figure-label m-caption">{{ figure.label }}</span>
    </div>
  </div>
</template>
