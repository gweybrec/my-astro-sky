<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { CatalogEntry } from '@myastrosky/core/catalog/dso-registry';
import { CatalogSkyMap } from '@myastrosky/render/catalog-sky';
import { vPiece } from '../piece';

// The map of one catalogue (`.mob-catalog-sky`): its objects on the sky, the photographed ones lit, moved with a finger
// and zoomed with two. A tap on an object picks it, a tap on an empty place picks none.
const props = defineProps<{
  entries: readonly CatalogEntry[];
  /** The id of the object ringed on the map. */
  selected: string | null;
  label: string;
}>();
const emit = defineEmits<{ pick: [entry: CatalogEntry | null] }>();

const canvas = ref<HTMLCanvasElement>();
let map: CatalogSkyMap | null = null;
onMounted(() => {
  map = new CatalogSkyMap(canvas.value!, { onPick: (e) => emit('pick', e) });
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

<template>
  <canvas
    ref="canvas"
    v-piece="'map'"
    class="mob-catalog-sky"
    role="img"
    :aria-label="label"
  ></canvas>
</template>
