<template>
  <canvas
    ref="canvas"
    v-piece="'map'"
    class="block w-full h-full cursor-grab active:cursor-grabbing"
    role="img"
    :aria-label="label"
  ></canvas>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { CatalogEntry } from '@myastrosky/core/catalog/dso-registry';
import { CatalogSkyMap as SkyOfCatalog } from '@myastrosky/render/catalog-sky';
import { vPiece } from '../../piece';

// The map of one catalogue: dragged, zoomed with the wheel, a click picks an object (or none on an empty place).
const props = defineProps<{
  entries: readonly CatalogEntry[];
  /** The id of the object ringed on the map. */
  selected: string | null;
  label: string;
}>();
const emit = defineEmits<{ pick: [entry: CatalogEntry | null] }>();

const canvas = ref<HTMLCanvasElement>();
let map: SkyOfCatalog | null = null;
onMounted(() => {
  map = new SkyOfCatalog(canvas.value!, { onPick: (e) => emit('pick', e) });
  map.setEntries(props.entries);
  map.select(props.selected);
});
onBeforeUnmount(() => map?.destroy());
watch(
  () => props.entries,
  (entries) => map?.setEntries(entries),
);
watch(
  () => props.selected,
  (id) => map?.select(id),
);
defineExpose({ goTo: (id: string) => map?.goTo(id) });
</script>
