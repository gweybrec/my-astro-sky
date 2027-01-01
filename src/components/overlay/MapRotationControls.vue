<template>
  <div class="sky-rotation-controls">
    <button
      v-piece="'icon-button'"
      type="button"
      class="btn-icon btn-icon--float"
      :title="t('display.rotateLeft')"
      :aria-label="t('display.rotateLeft')"
      @click="rotate(-STEP)"
      @mouseenter="suppress(true)"
      @mouseleave="suppress(false)"
      @focus="suppress(true)"
      @blur="suppress(false)"
    >
      ↺
    </button>
    <button
      v-piece="'icon-button'"
      type="button"
      class="btn-icon btn-icon--float"
      :title="t('display.rotateReset')"
      :aria-label="t('display.rotateReset')"
      @click="rotate(0)"
      @mouseenter="suppress(true)"
      @mouseleave="suppress(false)"
      @focus="suppress(true)"
      @blur="suppress(false)"
      v-html="rotationResetSvg"
    ></button>
    <button
      v-piece="'icon-button'"
      type="button"
      class="btn-icon btn-icon--float"
      :title="t('display.rotateRight')"
      :aria-label="t('display.rotateRight')"
      @click="rotate(STEP)"
      @mouseenter="suppress(true)"
      @mouseleave="suppress(false)"
      @focus="suppress(true)"
      @blur="suppress(false)"
    >
      ↻
    </button>
  </div>
</template>

<script setup lang="ts">
import { t } from '../../i18n';
import { useDisplayStore } from '@myastrosky/app-state/stores/display';
import { useUiStore } from '../../stores/ui';
import rotationResetSvg from '../../icons/rotation-reset.svg?raw';
import { vPiece } from '../../piece';

const STEP = 5;
const displayStore = useDisplayStore();
const uiStore = useUiStore();

function rotate(absoluteOrDelta: number) {
  if (absoluteOrDelta === 0) {
    displayStore.setMapRotationDeg(0);
  } else {
    displayStore.setMapRotationDeg(displayStore.mapRotationDeg + absoluteOrDelta);
  }
}

function suppress(v: boolean) {
  uiStore.setForceSuppressTooltip(v);
}
</script>
