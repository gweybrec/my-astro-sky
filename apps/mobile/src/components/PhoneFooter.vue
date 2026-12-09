<script setup lang="ts">
import { IonFooter } from '@ionic/vue';
import { vPiece } from '../piece';
// The footer of a pushed form (`.mob-footer`): Annuler and the green confirm button, flush with the bottom edge.
</script>

<template>
  <IonFooter v-piece="'sheet-footer'" class="mob-footer mob-sheet-footer"><slot /></IonFooter>
</template>
