<template>
  <canvas ref="canvas" class="block w-full aspect-[2]" aria-hidden="true"></canvas>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { CatalogEntry } from '@myastrosky/core/catalog/dso-registry';
import { drawSkyOval } from '@myastrosky/render/catalog-sky';

// A catalogue as a picture of the whole sky: each object a dot, lit once photographed.
const props = defineProps<{ entries: readonly CatalogEntry[] }>();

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
</script>
