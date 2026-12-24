<script setup lang="ts">
import { computed } from 'vue';
import { t } from '@myastrosky/core/i18n/index';
import PhoneSheetGrab from './PhoneSheetGrab.vue';
import { useSheetDrag } from '../composables/useSheetDrag';

// A panel under a map (`.mob-pull-panel`), part of the page: in portrait a drag of its handle makes it larger or smaller
// (three heights) and a tap goes between half and tall; in landscape it stands at the left of the map, full height,
// without its handle. `fit`: as tall as its content (one object).
defineProps<{ fit?: boolean }>();
const size = defineModel<'low' | 'half' | 'tall'>('size', { required: true });
const emit = defineEmits<{ handle: [] }>();
const SIZES = ['low', 'half', 'tall'] as const;
const step = (by: number) => {
  const i = SIZES.indexOf(size.value) + by;
  if (i >= 0 && i < SIZES.length) size.value = SIZES[i];
};
const drag = useSheetDrag(
  () => step(-1),
  () => step(1),
);
const grows = computed(() => size.value !== 'tall');
function tap() {
  if (drag.wasDragged()) return;
  emit('handle');
  size.value = grows.value ? 'tall' : 'half';
}
</script>

<template>
  <section class="mob-pull-panel" :class="fit ? 'mob-pull-panel--fit' : `mob-pull-panel--${size}`">
    <div class="mob-pull-grab" v-on="drag.handlers">
      <PhoneSheetGrab
        :label="grows ? t('mobile.stats.growList') : t('mobile.stats.shrinkList')"
        @click="tap"
      />
    </div>
    <slot />
  </section>
</template>
