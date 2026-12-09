<script setup lang="ts">
import { vPiece } from '../piece';
defineProps<{
  /** The caption size: a hint that would otherwise wrap (the "Touchez la photo…" of the identifications). */
  small?: boolean;
}>();
</script>

<template>
  <!-- A line of state under a control (`.mob-helper`); a class such as `mob-status--warn` gives it the warning colour. -->
  <p v-piece="'helper'" class="mob-helper" :class="small ? 'm-caption' : 'm-secondary'"><slot /></p>
</template>
