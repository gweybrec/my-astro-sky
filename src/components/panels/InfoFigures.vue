<template>
  <div class="info-figures">
    <div v-for="figure in figures" :key="figure.label" v-piece="'fact'" class="flex flex-col">
      <span class="info-figure">{{ figure.value }}</span>
      <span class="text-base text-label">{{ figure.label }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { vPiece } from '../../piece';

// The figures of the picked object or star, two to a line: each value in large over its name.
defineProps<{ figures: { label: string; value: string }[] }>();
</script>
