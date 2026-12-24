<script setup lang="ts">
import { computed } from 'vue';
import { formatClock24 } from '@myastrosky/core/targets/format';
import { timetableHours } from '@myastrosky/core/targets/timetable';

// The hours over the lanes of a plan's timetable: the night's start and end, and every fourth hour between them.
const props = defineProps<{ win: { start: Date; end: Date } }>();
const hours = computed(() => timetableHours(props.win, 4, 0.17));
</script>

<template>
  <div class="mob-lane-hours m-caption" aria-hidden="true">
    <span v-for="h in hours" :key="h.x" :style="{ left: h.x + '%' }">{{
      formatClock24(h.time)
    }}</span>
  </div>
</template>
