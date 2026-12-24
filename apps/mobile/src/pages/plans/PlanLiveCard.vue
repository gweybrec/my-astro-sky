<script setup lang="ts">
import { computed } from 'vue';
import { t } from '@myastrosky/core/i18n/index';
import { liveCard, numberParts } from '@myastrosky/core/targets/live-plan';
import { formatClock24 } from '@myastrosky/core/targets/format';
import { useLivePlanStore } from '@myastrosky/app-state/stores/live-plan';
import PhoneButton from '../../components/PhoneButton.vue';
import { vPiece } from '../../piece';

// The live block at the top of a started plan: what is imaged now, the time left with its end on the same line, its
// progress, what comes next, and Passer / +10 min (only while a target is imaged) / Arrêter. In landscape what comes
// next and the buttons share one row.
const live = useLivePlanStore();
const card = computed(() =>
  liveCard(live.status, live.slots, live.now, t, (ms) => formatClock24(new Date(ms))),
);
const imaging = computed(() => live.status.kind === 'active');
</script>

<template>
  <div v-piece="'live-card'" class="mob-live-card">
    <span class="m-title mob-live-title">{{ card.title }}</span>
    <span v-if="card.time" class="mob-live-time m-secondary">
      <span class="mob-live-remaining m-body"
        ><template v-for="(p, i) in numberParts(card.time.remaining)" :key="i"
          ><span v-if="p.number" class="mob-live-figure">{{ p.text }}</span
          ><template v-else>{{ p.text }}</template></template
        ></span
      >
      <span>{{ card.time.until }}</span>
    </span>
    <span v-else-if="card.line" class="mob-live-line m-secondary">{{ card.line }}</span>
    <span
      v-if="card.progress !== null"
      class="mob-progress"
      role="progressbar"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="Math.round(card.progress * 100)"
      ><span class="mob-progress-bar" :style="{ '--progress': card.progress }"
    /></span>
    <span class="mob-live-foot">
      <span v-if="card.next" class="mob-live-line mob-live-next m-secondary">{{ card.next }}</span>
      <span class="mob-live-actions">
        <template v-if="imaging">
          <PhoneButton pill @click="live.skip()">{{ t('live.skip') }}</PhoneButton>
          <PhoneButton pill @click="live.extend()">{{ t('live.extend') }}</PhoneButton>
        </template>
        <PhoneButton pill variant="danger" @click="live.stop()">{{ t('live.stop') }}</PhoneButton>
      </span>
    </span>
  </div>
</template>
