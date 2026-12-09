<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { IonPage, IonContent, IonList, onIonViewWillEnter, onIonViewDidLeave } from '@ionic/vue';
import { t } from '@myastrosky/core/i18n/index';
import { gotoInitInfo, loadScopeInverted, saveScopeInverted } from '@myastrosky/core/goto-init';
import { formatOffset } from '@myastrosky/core/precise-clock';
import { useObservatoriesStore } from '@myastrosky/app-state/stores/observatories';
import { usePreciseClockStore } from '@myastrosky/app-state/stores/precise-clock';
import AppIcon from '../components/AppIcon.vue';
import PhoneTopBar from '../components/PhoneTopBar.vue';
import PhoneBackButton from '../components/PhoneBackButton.vue';
import PhoneButton from '../components/PhoneButton.vue';
import PhoneCheckRow from '../components/PhoneCheckRow.vue';
import PhoneHelper from '../components/PhoneHelper.vue';
import PhoneInfoButton from '../components/PhoneInfoButton.vue';
import PhoneRadioSheet from '../components/PhoneRadioSheet.vue';
import PhoneSegmented from '../components/PhoneSegmented.vue';
import caretIcon from '../icons/chevron-down.svg?raw';
import { vPiece } from '../piece';

// The board "Observatoire, info initialisation goto": what a goto mount asks for at initialisation, ticking every tenth
// of a second: the clock (the phone's, or the precise one: an online time server or the satellites), the date in both
// orders, the time zone and summer time, the position and elevation, the sidereal time, the Julian date and where the
// pole star sits in a polar scope.
const route = useRoute();
const store = useObservatoriesStore();
const clock = usePreciseClockStore();

const selectedId = ref<string | undefined>(
  route.params.id && route.params.id !== 'any' ? String(route.params.id) : undefined,
);
const sheet = ref(false);
/** The dial shows the upside-down view of the polar scope (kept for every observatory). */
const inverted = ref(loadScopeInverted());
watch(inverted, saveScopeInverted);
const nowMs = ref(clock.nowMs());
const observatory = computed(() =>
  selectedId.value ? (store.byId.get(selectedId.value) ?? null) : null,
);
const options = computed(() => store.observatories.map((o) => ({ value: o.id, label: o.name })));
const modes = [
  { value: 'device', label: t('goto.clockPhone') },
  { value: 'precise', label: t('goto.clockPrecise') },
] as const;
const mode = computed({
  get: () => clock.mode,
  set: (v) => clock.setMode(v),
});

// Decimals keep a dot in every language, as everywhere in the app.
const nf = (v: number, digits: number) => v.toFixed(digits);

const info = computed(() => {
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
  return [
    { key: 'date', label: t('goto.date'), value: i.dateDmy, sub: t('goto.dmy') },
    { key: 'dateUs', label: t('goto.dateUs'), value: i.dateMdy, sub: t('goto.mdy') },
    { key: 'utc', label: t('goto.utc'), value: i.utcTime },
    { key: 'local12', label: t('goto.local12'), value: i.localTime12 },
    // What hand controllers ask for: the standard offset, and summer time apart.
    {
      key: 'zone',
      label: t('goto.zone'),
      value: `UTC${i.standardOffset}`,
      sub: t('goto.standardOffset', { zone: i.timeZone }),
    },
    { key: 'summer', label: t('goto.summer'), value: i.summerTime ? t('goto.yes') : t('goto.no') },
    { key: 'lat', label: t('goto.latitude'), value: i.latDms, sub: `${nf(i.latDecimal, 4)}°` },
    { key: 'lon', label: t('goto.longitude'), value: i.lonDms, sub: `${nf(i.lonDecimal, 4)}°` },
    {
      key: 'alt',
      label: t('goto.elevation'),
      value: i.elevationM === null ? t('goto.unknown') : `${i.elevationM} m`,
      sub: i.elevationFt === null ? undefined : `${i.elevationFt} ft`,
    },
    { key: 'lst', label: t('goto.lst'), value: i.lst },
    { key: 'jd', label: t('goto.jd'), value: nf(i.julianDate, 5) },
    {
      key: 'ha',
      label: i.poleStar === 'polaris' ? t('goto.haPolaris') : t('goto.haSigma'),
      value: i.poleStarHa,
    },
  ];
});

const scopeLabel = computed(() =>
  info.value?.poleStar === 'sigmaOctantis' ? t('goto.scopeSigma') : t('goto.scopePolaris'),
);
/** The pole star on a polar-scope reticle (a 12-hour clock, 0 at the top; see `polarScopeDial`). */
const star = computed(() => {
  const a = ((info.value?.dialAngleDeg ?? 0) * Math.PI) / 180;
  return { x: 52 + 34 * Math.sin(a), y: 52 - 34 * Math.cos(a) };
});

const sourceLine = computed(() => {
  if (clock.mode === 'device') return t('goto.deviceClock');
  if (clock.source === 'device') return clock.failed ? t('goto.failed') : t('goto.waiting');
  const offset = formatOffset(Math.abs(clock.deviceOffsetMs)).slice(1);
  const gap = t(clock.deviceOffsetMs >= 0 ? 'goto.phoneAhead' : 'goto.phoneBehind', { offset });
  const u =
    clock.uncertaintyMs === null
      ? ''
      : ` ${t('goto.uncertainty', { u: formatOffset(clock.uncertaintyMs).slice(1) })}`;
  const source = clock.source === 'ntp' ? t('goto.sourceNtp') : t('goto.sourceGps');
  return `${source} · ${gap}${u}`;
});

let timer: ReturnType<typeof setInterval> | null = null;
let release: (() => void) | null = null;

function start() {
  if (!release) release = clock.use();
  if (!timer) timer = setInterval(() => (nowMs.value = clock.nowMs()), 100);
}
function stop() {
  if (timer) clearInterval(timer);
  timer = null;
  release?.();
  release = null;
}

/** The observatories read, then the first one chosen when the page was opened for none in particular. */
async function loadObservatories() {
  await store.ensureLoaded();
  if (!selectedId.value && store.observatories.length > 0) {
    selectedId.value = store.observatories[0].id;
  }
}
void loadObservatories();
onIonViewWillEnter(() => {
  start();
  void loadObservatories();
});
onIonViewDidLeave(stop);
onBeforeUnmount(stop);
</script>

<template>
  <IonPage>
    <PhoneTopBar>
      <PhoneBackButton fallback="/settings/observatories" />
      <h1 v-piece="'topbar-title'" class="mob-topbar-title mob-topbar-title--grow m-title">
        {{ t('goto.title') }}
      </h1>
    </PhoneTopBar>
    <IonContent :scroll-y="false">
      <div class="mob-scroll mob-page-fill mob-page-column mob-page-safe">
        <div class="mob-form-row goto-top">
          <PhoneButton
            variant="field"
            text-style="body"
            block
            :aria-label="
              t('mobile.format.labelValue', {
                label: t('observatory.label'),
                value: observatory?.name ?? t('observatory.choose'),
              })
            "
            @click="sheet = true"
          >
            <span class="mob-btn-label">{{ observatory?.name ?? t('observatory.choose') }}</span>
            <span class="mob-btn-caret" aria-hidden="true"><AppIcon :svg="caretIcon" /></span>
          </PhoneButton>
        </div>

        <PhoneHelper v-if="!observatory">{{ t('goto.chooseObservatory') }}</PhoneHelper>

        <template v-if="info">
          <div class="goto-clock">
            <div class="goto-clock-time" aria-live="off">
              {{ info.localTime }}<span class="goto-clock-tenths">.{{ info.tenths }}</span>
            </div>
            <span class="m-secondary">{{
              t('goto.localTime', { offset: info.utcOffset, zone: info.timeZone })
            }}</span>
            <PhoneSegmented
              v-model="mode"
              class="goto-flush"
              :options="modes"
              :label="t('goto.clock')"
            />
            <span class="goto-source m-secondary">
              <span
                v-if="clock.mode === 'precise' && clock.source !== 'device'"
                class="goto-dot"
                aria-hidden="true"
              ></span>
              {{ sourceLine }}
            </span>
          </div>

          <dl class="goto-facts">
            <!-- labelKey: written by the build beside each `label: t(…)` (scripts/vue-piece-keys.mjs). -->
            <div
              v-for="f in facts"
              :key="f.key"
              v-piece="'fact'"
              :data-key="(f as { labelKey?: string }).labelKey"
              class="mob-fact goto-fact"
            >
              <dt class="mob-fact-label m-caption">{{ f.label }}</dt>
              <dd class="mob-fact-value m-body m-mono">{{ f.value }}</dd>
              <dd v-if="f.sub" class="goto-sub m-caption">{{ f.sub }}</dd>
            </div>
          </dl>

          <div class="goto-polar">
            <svg viewBox="0 0 104 104" class="goto-dial" role="img" :aria-label="scopeLabel">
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
              <text x="52" y="16" text-anchor="middle" font-size="9" fill="var(--text-dim)">
                12
              </text>
              <text x="92" y="55" text-anchor="middle" font-size="9" fill="var(--text-dim)">3</text>
              <text x="52" y="96" text-anchor="middle" font-size="9" fill="var(--text-dim)">6</text>
              <text x="12" y="55" text-anchor="middle" font-size="9" fill="var(--text-dim)">9</text>
              <circle :cx="star.x" :cy="star.y" r="5" fill="var(--accent-color)" />
            </svg>
            <div class="goto-polar-text">
              <span class="goto-polar-label m-caption">
                {{ scopeLabel }}
                <PhoneInfoButton :title="scopeLabel" :message="t('goto.scopeHelp')" />
              </span>
              <span class="m-body m-mono goto-bright">{{ info.dialTime }}</span>
            </div>
          </div>
          <IonList class="mob-list" lines="none">
            <PhoneCheckRow v-model="inverted" :title="t('goto.inverted')">
              <template #trail>
                <PhoneInfoButton :title="t('goto.inverted')" :message="t('goto.invertedInfo')" />
              </template>
            </PhoneCheckRow>
          </IonList>
        </template>
      </div>
    </IonContent>

    <PhoneRadioSheet
      v-model:open="sheet"
      v-model:value="selectedId"
      :title="t('observatory.label')"
      :options="options"
    />
  </IonPage>
</template>

<style scoped>
.goto-top {
  padding-top: var(--space-4);
}
.goto-clock {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin: var(--space-4) var(--mobile-gutter) 0;
  padding: var(--space-6);
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
}
.goto-clock-time {
  font-family: var(--font-mono);
  font-size: var(--goto-clock-size);
  line-height: 1;
  color: var(--text-bright);
}
.goto-clock-tenths {
  font-size: var(--goto-clock-tenths-size);
  color: var(--text-secondary);
}
/* The switch sits inside the clock card, which gives the padding. */
.goto-flush {
  padding: 0;
}
.goto-source {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
.goto-dot {
  width: var(--space-4);
  height: var(--space-4);
  border-radius: 50%;
  background: var(--status-success-text);
  flex: none;
}
.goto-facts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  column-gap: var(--space-6);
  row-gap: var(--space-3);
  margin: 0;
  padding: var(--space-5) var(--mobile-gutter);
}
.goto-fact {
  min-width: 0;
  margin: 0;
}
.goto-fact dd {
  margin: 0;
}
.goto-sub {
  color: var(--text-dim);
}
.goto-polar {
  display: flex;
  align-items: center;
  gap: var(--space-6);
  margin: 0 var(--mobile-gutter) var(--space-6);
  padding: var(--space-5);
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
}
.goto-dial {
  width: var(--goto-dial-size);
  flex: none;
}
.goto-polar-text {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.goto-polar-label {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  color: var(--text-secondary);
}
.goto-bright {
  color: var(--text-bright);
}
</style>
