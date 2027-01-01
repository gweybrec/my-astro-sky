<template>
  <BaseModal
    :title="t('goto.title')"
    size="wide"
    modal-class="!max-w-[720px]"
    body-class="modal-form-body"
    @close="emit('close')"
  >
    <div v-piece="{ kind: 'form-row', key: 'observatory.label' }" class="flex items-center gap-4">
      <label class="text-small text-[var(--text-label)]" for="goto-obs">{{
        t('observatory.label')
      }}</label>
      <select
        id="goto-obs"
        v-piece="{ kind: 'select', key: 'observatory.label' }"
        v-model="selectedId"
        class="targets-select flex-1 min-w-0"
      >
        <option v-if="!selectedId" value="" disabled>{{ t('observatory.choose') }}</option>
        <option v-for="o in store.observatories" :key="o.id" :value="o.id">{{ o.name }}</option>
      </select>
    </div>

    <p v-if="!observatory" v-piece="'empty'" class="text-small text-[var(--text-secondary)] m-0">
      {{ t('goto.chooseObservatory') }}
    </p>

    <template v-if="observatory && info">
      <div
        v-piece="{ kind: 'form-row', key: 'goto.clock' }"
        class="grid grid-cols-[1fr_auto] items-center gap-x-8 gap-y-2 px-8 py-6 rounded-lg border border-solid border-[var(--border-panel)] bg-[var(--bg-card)]"
      >
        <div v-piece="{ kind: 'fact', key: 'goto.localTime' }" class="flex flex-col gap-2">
          <div class="font-mono text-[46px] leading-none text-[var(--text-bright)]" aria-live="off">
            {{ info.localTime
            }}<span class="text-[22px] text-[var(--text-secondary)]">.{{ info.tenths }}</span>
          </div>
          <span class="text-small text-[var(--text-secondary)]">
            {{ t('goto.localTime', { offset: info.utcOffset, zone: info.timeZone }) }}
          </span>
        </div>
        <div class="flex flex-col items-end gap-2">
          <span class="text-small text-[var(--text-label)]">{{ t('goto.clock') }}</span>
          <div class="flex gap-1" role="group" :aria-label="t('goto.clock')">
            <button
              v-piece="{ kind: 'segment', value: 'device' }"
              type="button"
              :class="clock.mode === 'device' ? 'bw-filter--on' : 'bw-filter'"
              :aria-pressed="clock.mode === 'device'"
              @click="clock.setMode('device')"
            >
              {{ t('goto.clockComputer') }}
            </button>
            <button
              v-piece="{ kind: 'segment', value: 'precise' }"
              type="button"
              :class="clock.mode === 'precise' ? 'bw-filter--on' : 'bw-filter'"
              :aria-pressed="clock.mode === 'precise'"
              @click="clock.setMode('precise')"
            >
              {{ t('goto.clockPrecise') }}
            </button>
          </div>
        </div>
        <div
          v-piece="'status'"
          class="col-span-2 flex items-center gap-2 text-small text-[var(--text-secondary)]"
        >
          <span
            v-if="clock.mode === 'precise' && clock.source !== 'device'"
            class="w-2 h-2 rounded-full bg-[var(--status-success-text)] flex-none"
            aria-hidden="true"
          ></span>
          {{ sourceLine }}
        </div>
      </div>

      <dl
        class="grid grid-cols-3 m-0 rounded-lg overflow-hidden border border-solid border-[var(--border-panel)]"
      >
        <div
          v-for="(f, i) in facts"
          :key="f.key"
          v-piece="{ kind: 'fact', key: f.key }"
          class="flex flex-col gap-1 px-7 py-5 bg-[var(--bg-card)] border-solid border-[var(--border-subtle)] border-0"
          :class="{ 'border-r': i % 3 !== 2, 'border-b': i < facts.length - 3 }"
        >
          <dt class="text-small text-[var(--text-dim)]">{{ f.label }}</dt>
          <dd class="m-0 font-mono text-[var(--text-bright)] text-large">{{ f.value }}</dd>
          <dd v-if="f.sub" class="m-0 text-small text-[var(--text-dim)]">{{ f.sub }}</dd>
        </div>
      </dl>

      <div
        v-piece="{ kind: 'form-row', key: 'goto.scopePolaris' }"
        class="flex items-center gap-8 px-7 py-5 rounded-lg border border-solid border-[var(--border-panel)] bg-[var(--bg-card)]"
      >
        <svg
          v-piece="'chart'"
          width="104"
          height="104"
          viewBox="0 0 104 104"
          role="img"
          :aria-label="scopeLabel"
          class="flex-none"
        >
          <circle
            cx="52"
            cy="52"
            r="48"
            fill="none"
            stroke="var(--border-white-md)"
            stroke-width="1.5"
          />
          <circle
            cx="52"
            cy="52"
            r="34"
            fill="none"
            stroke="var(--accent-color)"
            stroke-width="1.2"
            stroke-dasharray="3 3"
          />
          <line x1="52" y1="6" x2="52" y2="98" stroke="var(--border-white-md)" />
          <line x1="6" y1="52" x2="98" y2="52" stroke="var(--border-white-md)" />
          <text x="52" y="16" text-anchor="middle" font-size="9" fill="var(--text-dim)">12</text>
          <text x="92" y="55" text-anchor="middle" font-size="9" fill="var(--text-dim)">3</text>
          <text x="52" y="96" text-anchor="middle" font-size="9" fill="var(--text-dim)">6</text>
          <text x="12" y="55" text-anchor="middle" font-size="9" fill="var(--text-dim)">9</text>
          <circle :cx="star.x" :cy="star.y" r="5" fill="var(--accent-color)" />
        </svg>
        <div class="flex flex-col gap-2 min-w-0">
          <span class="flex items-center gap-2 text-small text-[var(--text-dim)]">
            {{ scopeLabel }}
            <button
              type="button"
              class="btn-icon btn-icon--row"
              v-piece="'icon-button'"
              :aria-expanded="showHelp"
              :aria-label="t('goto.scopeHelp')"
              @click="showHelp = !showHelp"
              v-html="aboutSvg"
            ></button>
          </span>
          <span class="font-mono text-[var(--text-bright)] text-large">{{ info.dialTime }}</span>
          <span class="flex items-center gap-2">
            <label v-piece="'check-row'" class="export-checkbox-row">
              <input v-model="inverted" type="checkbox" />
              {{ t('goto.inverted') }}
            </label>
            <button
              type="button"
              class="btn-icon btn-icon--row"
              v-piece="'icon-button'"
              :aria-expanded="showInvertedHelp"
              :aria-label="t('goto.invertedInfo')"
              @click="showInvertedHelp = !showInvertedHelp"
              v-html="aboutSvg"
            ></button>
          </span>
          <p v-if="showHelp" v-piece="'helper'" class="m-0 text-small text-[var(--text-secondary)]">
            {{ t('goto.scopeHelp') }}
          </p>
          <p
            v-if="showInvertedHelp"
            v-piece="'helper'"
            class="m-0 text-small text-[var(--text-secondary)]"
          >
            {{ t('goto.invertedInfo') }}
          </p>
        </div>
      </div>
    </template>
  </BaseModal>
</template>

<script setup lang="ts">
/**
 * What a goto mount asks for at initialisation, for one observatory, ticking every tenth of a second: the clock
 * (the computer's, or the precise one from an online time server), the date in both orders, the time zone and
 * summer time, the position and elevation, the sidereal time, the Julian date and the pole star in a polar scope.
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import BaseModal from '../base/BaseModal.vue';
import { useI18n } from '../../composables/useI18n';
import { useObservatoriesStore } from '@myastrosky/app-state/stores/observatories';
import { usePreciseClockStore } from '@myastrosky/app-state/stores/precise-clock';
import {
  gotoInitInfo,
  loadScopeInverted,
  saveScopeInverted,
  type GotoInitInfo,
} from '@myastrosky/core/goto-init';
import { formatOffset } from '@myastrosky/core/precise-clock';
import { vPiece } from '../../piece';
import aboutSvg from '../../icons/info.svg?raw';

const props = defineProps<{ observatoryId: string | null }>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();
const store = useObservatoriesStore();
const clock = usePreciseClockStore();

const selectedId = ref<string>(props.observatoryId ?? '');
const observatory = computed(() => store.byId.get(selectedId.value) ?? null);
const nowMs = ref(clock.nowMs());
const showHelp = ref(false);
const showInvertedHelp = ref(false);
/** The polar scope shows the sky turned by half a turn (kept for every observatory). */
const inverted = ref(loadScopeInverted());
watch(inverted, saveScopeInverted);

const info = computed<GotoInitInfo | null>(() => {
  const o = observatory.value;
  return o
    ? gotoInitInfo(
        nowMs.value,
        { lat: o.lat, lon: o.lon, elevationM: o.elevationM, timeZone: o.timeZone },
        inverted.value,
      )
    : null;
});

const facts = computed(() => {
  const i = info.value;
  if (!i) return [];
  // Decimals keep a dot in every language, as everywhere in the app.
  const nf = (v: number, digits: number) => v.toFixed(digits);
  return [
    { key: 'goto.date', label: t('goto.date'), value: i.dateDmy, sub: t('goto.dmy') },
    { key: 'goto.dateUs', label: t('goto.dateUs'), value: i.dateMdy, sub: t('goto.mdy') },
    { key: 'goto.utc', label: t('goto.utc'), value: i.utcTime },
    // What hand controllers ask for: the standard offset, and summer time apart.
    {
      key: 'goto.zone',
      label: t('goto.zone'),
      value: `UTC${i.standardOffset}`,
      sub: t('goto.standardOffset', { zone: i.timeZone }),
    },
    {
      key: 'goto.summer',
      label: t('goto.summer'),
      value: i.summerTime ? t('goto.yes') : t('goto.no'),
    },
    { key: 'goto.local12', label: t('goto.local12'), value: i.localTime12 },
    {
      key: 'goto.latitude',
      label: t('goto.latitude'),
      value: i.latDms,
      sub: `${nf(i.latDecimal, 4)}°`,
    },
    {
      key: 'goto.longitude',
      label: t('goto.longitude'),
      value: i.lonDms,
      sub: `${nf(i.lonDecimal, 4)}°`,
    },
    {
      key: 'goto.elevation',
      label: t('goto.elevation'),
      value: i.elevationM === null ? t('goto.unknown') : `${i.elevationM} m`,
      sub: i.elevationFt === null ? undefined : `${i.elevationFt} ft`,
    },
    { key: 'goto.lst', label: t('goto.lst'), value: i.lst },
    { key: 'goto.jd', label: t('goto.jd'), value: nf(i.julianDate, 5) },
    {
      key: i.poleStar === 'polaris' ? 'goto.haPolaris' : 'goto.haSigma',
      label: i.poleStar === 'polaris' ? t('goto.haPolaris') : t('goto.haSigma'),
      value: i.poleStarHa,
    },
  ];
});

const scopeLabel = computed(() =>
  info.value?.poleStar === 'sigmaOctantis' ? t('goto.scopeSigma') : t('goto.scopePolaris'),
);

/** The pole star on the dial of a polar-scope reticle (a 12-hour clock, 12 at the top; see `polarScopeDial`). */
const star = computed(() => {
  const a = ((info.value?.dialAngleDeg ?? 0) * Math.PI) / 180;
  return { x: 52 + 34 * Math.sin(a), y: 52 - 34 * Math.cos(a) };
});

const sourceLine = computed(() => {
  if (clock.mode === 'device') return t('goto.deviceClock');
  if (clock.source === 'device') return clock.failed ? t('goto.failed') : t('goto.waiting');
  const offset = formatOffset(Math.abs(clock.deviceOffsetMs));
  const gap = t(clock.deviceOffsetMs >= 0 ? 'goto.computerAhead' : 'goto.computerBehind', {
    offset: offset.slice(1),
  });
  const u =
    clock.uncertaintyMs === null
      ? ''
      : ` ${t('goto.uncertainty', { u: formatOffset(clock.uncertaintyMs).slice(1) })}`;
  const source = clock.source === 'ntp' ? t('goto.sourceNtp') : t('goto.sourceGps');
  return `${source} · ${gap}${u}`;
});

let timer: ReturnType<typeof setInterval> | null = null;
let release: (() => void) | null = null;

onMounted(async () => {
  release = clock.use();
  timer = setInterval(() => {
    nowMs.value = clock.nowMs();
  }, 100);
  await store.ensureLoaded();
  if (!selectedId.value && store.observatories.length > 0)
    selectedId.value = store.observatories[0].id;
});

onUnmounted(() => {
  if (timer) clearInterval(timer);
  release?.();
});
</script>
