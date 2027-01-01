<script setup lang="ts">
import { computed } from 'vue';
import { t } from '@myastrosky/core/i18n/index';
import { liveCard } from '@myastrosky/core/targets/live-plan';
import { formatClock24 } from '@myastrosky/core/targets/format';
import { useLivePlanStore } from '@myastrosky/app-state/stores/live-plan';
import PhoneButton from '../../components/PhoneButton.vue';
import { vPiece } from '../../piece';

// The top of a started plan (boards "Plan en direct 2, compact" and its "pause"): while a target is imaged, its name,
// the time left in large figures, its end and its progress, what comes next, then Passer / +10 min / Arrêter; before
// the start and between two targets, the lines beside Arrêter alone.
const live = useLivePlanStore();
const card = computed(() =>
  liveCard(live.status, live.slots, live.now, t, (ms) => formatClock24(new Date(ms))),
);
const imaging = computed(() => live.status.kind === 'active');
</script>

<template>
  <div
    v-piece="'live-card'"
    class="mob-live"
    :class="{ 'mob-live--still': !imaging }"
    role="group"
    :aria-label="t('live.section')"
  >
    <template v-if="card.progress !== null">
      <h2 class="mob-live-title m-title">{{ card.title }}</h2>
      <div class="mob-live-time m-secondary">
        <span class="mob-live-left m-body"
          ><template v-for="(p, i) in card.remaining" :key="i"
            ><b v-if="p.figure">{{ p.text }}</b
            ><template v-else>{{ p.text }}</template></template
          ></span
        >
        <span>{{ card.until }}</span>
      </div>
      <span
        class="mob-progress"
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="Math.round(card.progress * 100)"
        ><span class="mob-progress-bar" :style="{ '--progress': card.progress }"
      /></span>
    </template>
    <div class="mob-live-foot">
      <div class="mob-live-lines m-secondary">
        <h2 v-if="card.progress === null" class="mob-live-title m-title">{{ card.title }}</h2>
        <div v-if="card.line">{{ card.line }}</div>
        <div v-if="card.next">{{ card.next }}</div>
      </div>
      <div class="mob-live-actions">
        <template v-if="imaging">
          <PhoneButton @click="live.skip()">{{ t('live.skip') }}</PhoneButton>
          <PhoneButton @click="live.extend()">{{ t('live.extend') }}</PhoneButton>
        </template>
        <PhoneButton variant="danger" class="mob-live-stop" @click="live.stop()">{{
          t('live.stop')
        }}</PhoneButton>
      </div>
    </div>
  </div>
</template>
