<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { t } from '@myastrosky/core/i18n/index';
import type { CatalogEntry } from '@myastrosky/core/catalog/dso-registry';
import { drawSkyOval } from '@myastrosky/render/catalog-sky';
import { vPiece } from '../piece';

// A catalogue as a picture of the whole sky (`.mob-sky-card`, the statistics page): each object a dot, lit once
// photographed, over the Milky Way's band; its name and "photographed / total" under it. A tap opens the catalogue.
const props = defineProps<{ title: string; entries: readonly CatalogEntry[]; label: string }>();
const emit = defineEmits<{ click: [] }>();

const canvas = ref<HTMLCanvasElement>();
const draw = () => canvas.value && drawSkyOval(canvas.value, props.entries);
let observer: ResizeObserver | null = null;
onMounted(() => {
  draw();
  if (typeof ResizeObserver !== 'function') return;
  observer = new ResizeObserver(draw);
  observer.observe(canvas.value!);
});
onBeforeUnmount(() => observer?.disconnect());
watch(() => props.entries, draw);

const photographed = () => props.entries.filter((e) => e.photographed).length;
</script>

<template>
  <button
    v-piece="'progress-row'"
    type="button"
    class="mob-sky-card"
    :aria-label="`${label}. ${t('stats.catalog.count', {
      catalog: title,
      n: photographed(),
      total: entries.length,
    })}`"
    @click="emit('click')"
  >
    <canvas ref="canvas" class="mob-sky-oval" aria-hidden="true"></canvas>
    <span class="m-body">{{ title }}</span>
    <span class="mob-sky-count m-secondary"
      ><strong>{{ photographed().toLocaleString() }}</strong> /
      {{ entries.length.toLocaleString() }}</span
    >
  </button>
</template>
