<script setup lang="ts">
import type { TimetableLane } from '@myastrosky/core/targets/timetable';
import { LANE_HEIGHT, LANE_WIDTH } from '@myastrosky/core/targets/timetable';
import { vPiece } from '../piece';

// The lane of a target in a plan's timetable (`.mob-lane`): its altitude over the night as a curve, on the hours written
// over the lanes, and each observation window as the coloured part under it, with its filter. `label` says the windows
// aloud.
defineProps<{ lane: TimetableLane; label: string }>();
</script>

<template>
  <span v-piece="'chart'" class="mob-lane" role="img" :aria-label="label">
    <svg
      :viewBox="`0 0 ${LANE_WIDTH} ${LANE_HEIGHT}`"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <path class="mob-lane-area" :d="lane.area" />
      <path
        v-for="(w, n) in lane.windows"
        :key="n"
        class="mob-lane-window"
        :d="w.path"
        :fill="w.color"
      />
      <path class="mob-lane-line" :d="lane.line" />
    </svg>
    <template v-for="(w, n) in lane.windows" :key="n">
      <span
        v-if="w.label"
        class="mob-lane-label m-caption"
        aria-hidden="true"
        :style="{ left: w.labelX + '%', bottom: w.labelY + '%' }"
        >{{ w.label }}</span
      >
    </template>
  </span>
</template>
