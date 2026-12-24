<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { IonPage, IonContent, IonInput, IonList, onIonViewWillEnter } from '@ionic/vue';
import { t } from '@myastrosky/core/i18n/index';
import {
  formatDms,
  isValidLatLon,
  parseCoordinate,
  parseDms,
  type DmsFields,
} from '@myastrosky/core/observer-location';
import { DEFAULT_OBSERVATORY_EYE_HEIGHT_M } from '@myastrosky/core/domain/observatories';
import { getGroundElevation } from '@myastrosky/app-state/api';
import { useObservatoriesStore } from '@myastrosky/app-state/stores/observatories';
import { usePlansStore } from '@myastrosky/app-state/stores/plans';
import { useSkyRegionsStore } from '@myastrosky/app-state/stores/sky-regions';
import { useHorizonProfileStore } from '@myastrosky/app-state/stores/horizon-profile';
import { useConfirm } from '../composables/useConfirm';
import { useErrorToast } from '../composables/useErrorToast';
import { useUnsavedChanges } from '../composables/useUnsavedChanges';
import { updateTargetsPrefs } from '../composables/useTargets';
import {
  getCurrentPosition,
  hasPreciseLocation,
  HORIZON_FILE_TYPES,
  pickFile,
} from '../platform-device';
import { observatoryRemoved, showSkyFrom } from '../observatories';
import AppIcon from '../components/AppIcon.vue';
import PhoneTopBar from '../components/PhoneTopBar.vue';
import PhoneBackButton from '../components/PhoneBackButton.vue';
import PhoneBadge from '../components/PhoneBadge.vue';
import PhoneButton from '../components/PhoneButton.vue';
import PhoneField from '../components/PhoneField.vue';
import PhoneFooter from '../components/PhoneFooter.vue';
import PhoneRadioSheet from '../components/PhoneRadioSheet.vue';
import PhoneRow from '../components/PhoneRow.vue';
import PhoneSectionHeader from '../components/PhoneSectionHeader.vue';
import PhoneSegmented from '../components/PhoneSegmented.vue';
import caretIcon from '../icons/chevron-down.svg?raw';
import mapPinIcon from '@icons/map-pin.svg?raw';
import refreshIcon from '@icons/refresh.svg?raw';
import telescopeIcon from '@icons/telescope.svg?raw';
import trashIcon from '@icons/trash.svg?raw';
import checkIcon from '@icons/check.svg?raw';
import PhoneSheet from '../components/PhoneSheet.vue';
import { deviceTimeZone, knownTimeZones } from '@myastrosky/core/goto-init';
import { foldText, foldedWords, includesEveryWord } from '@myastrosky/core/text-fold';
import { vPiece } from '../piece';

// The boards "Observatoire, modifier" and "…, bas de la page": the name, the position (decimal or degrees-minutes-
// seconds), the elevation (looked up from the position unless typed), the eye height and the terrain horizon, the
// observable sky (whole, or a saved region), the goto initialisation info, the plans that use it and its deletion.
// The horizon buttons and the goto info need a saved observatory.
const route = useRoute();
const router = useRouter();
const store = useObservatoriesStore();
const plans = usePlansStore();
const regions = useSkyRegionsStore();
const horizon = useHorizonProfileStore();
const { confirm } = useConfirm();
const { showError } = useErrorToast();

const routeId = String(route.params.id);
const savedId = ref<string | null>(routeId === 'new' ? null : routeId);

const name = ref('');
const format = ref<'decimal' | 'dms'>('decimal');
const formats = [
  { value: 'decimal', label: t('observatory.decimal') },
  { value: 'dms', label: t('observatory.dms') },
] as const;
const lat = ref('');
const lon = ref('');
const latDms = reactive<DmsFields>({ degrees: '', minutes: '', seconds: '' });
const lonDms = reactive<DmsFields>({ degrees: '', minutes: '', seconds: '' });
/** `labelKey`: the label's translation key, added by the build (scripts/vue-piece-keys.mjs). */
const dmsRows: { label: string; labelKey?: string; fields: DmsFields }[] = [
  { label: t('observatory.latitude'), fields: latDms },
  { label: t('observatory.longitude'), fields: lonDms },
];
const elevation = ref('');
const elevationManual = ref(false);
const elevationBusy = ref(false);
const eyeHeight = ref(String(DEFAULT_OBSERVATORY_EYE_HEIGHT_M));
const skyMode = ref<'whole' | 'region'>('whole');
const skyModes = [
  { value: 'whole', label: t('observatory.wholeSky') },
  { value: 'region', label: t('observatory.region') },
] as const;
const regionId = ref<string | undefined>(undefined);
const regionSheet = ref(false);
/** The site's time zone, '' for the device's; chosen in the sheet "Observatoire, fuseau horaire". */
const timeZone = ref('');
const zoneSheet = ref(false);
const zoneQuery = ref('');
const deviceZoneLabel = t('observatory.timeZoneDevice', { zone: deviceTimeZone() });
const zoneLabel = computed(() => timeZone.value || deviceZoneLabel);
const allZones = [
  { value: '', label: deviceZoneLabel },
  ...knownTimeZones().map((z) => ({ value: z, label: z })),
];
const zoneRows = computed(() => {
  const words = foldedWords(zoneQuery.value);
  return words.length === 0
    ? allZones
    : allZones.filter((z) => includesEveryWord(foldText(z.label), words));
});
function openZones() {
  zoneQuery.value = '';
  zoneSheet.value = true;
}
function pickZone(zone: string) {
  timeZone.value = zone;
  zoneSheet.value = false;
}
const locating = ref(false);
const locateFailed = ref(false);
const saving = ref(false);

const usedBy = computed(() => (savedId.value ? plans.plansUsingObservatory(savedId.value) : []));
const regionName = computed(
  () => regions.regions.find((r) => r.id === regionId.value)?.name ?? t('observatory.noRegion'),
);
const regionOptions = computed(() => regions.regions.map((r) => ({ value: r.id, label: r.name })));
const horizonStatus = computed(() => {
  const p = savedId.value ? horizon.profileFor(savedId.value) : null;
  if (!p) return t('observatory.horizonNoneLong');
  if (p.source !== 'auto') return t('observatory.horizonImportedLong');
  const km = p.layers?.length ? p.layers[p.layers.length - 1].maxDistKm : 40;
  return t('observatory.horizonComputedLong', { km: String(km) });
});
const hasHorizon = computed(() => !!savedId.value && !!horizon.profileFor(savedId.value));

function showPosition(la: number, lo: number) {
  lat.value = String(Math.round(la * 1e5) / 1e5);
  lon.value = String(Math.round(lo * 1e5) / 1e5);
  Object.assign(latDms, formatDms(la));
  Object.assign(lonDms, formatDms(lo));
}

/** The position typed, in the format shown; null when it cannot be read or is out of range. */
function readPosition(): { lat: number; lon: number } | null {
  const dms = format.value === 'dms';
  const la = dms ? parseDms(latDms) : parseCoordinate(lat.value);
  const lo = dms ? parseDms(lonDms) : parseCoordinate(lon.value);
  return la !== null && lo !== null && isValidLatLon(la, lo) ? { lat: la, lon: lo } : null;
}

// The other format shows the position typed so far.
watch(format, () => {
  const pos = readPositionIn(format.value === 'dms' ? 'decimal' : 'dms');
  if (pos) showPosition(pos.lat, pos.lon);
});
function readPositionIn(f: 'decimal' | 'dms') {
  const la = f === 'dms' ? parseDms(latDms) : parseCoordinate(lat.value);
  const lo = f === 'dms' ? parseDms(lonDms) : parseCoordinate(lon.value);
  return la !== null && lo !== null && isValidLatLon(la, lo) ? { lat: la, lon: lo } : null;
}

async function fetchElevation(pos: { lat: number; lon: number }) {
  elevationBusy.value = true;
  try {
    elevation.value = String(await getGroundElevation(pos.lat, pos.lon));
    elevationManual.value = false;
  } catch (error) {
    void showError(error, { message: t('errors.loadElevation') });
  } finally {
    elevationBusy.value = false;
  }
}

/** A new position recomputes the elevation, unless the user typed one. */
function onPositionCommit() {
  const pos = readPosition();
  if (pos && !elevationManual.value) void fetchElevation(pos);
}

function recomputeElevation() {
  const pos = readPosition();
  if (pos) void fetchElevation(pos);
  else void showError(t('observatory.invalidPosition'));
}

async function useMyPosition() {
  // The board "Observatoire, demande de position": before Android's window, why the precise position is worth it.
  if ((await hasPreciseLocation()) === false) {
    const go = await confirm({
      title: t('observatory.locationAskTitle'),
      message: t('observatory.locationAskMessage'),
      confirmLabel: t('observatory.locationAskContinue'),
    });
    if (!go) return;
  }
  locating.value = true;
  locateFailed.value = false;
  try {
    const p = await getCurrentPosition();
    showPosition(p.latitude, p.longitude);
    if (!elevationManual.value) void fetchElevation({ lat: p.latitude, lon: p.longitude });
  } catch {
    locateFailed.value = true;
  } finally {
    locating.value = false;
  }
}

function site() {
  const o = savedId.value ? store.byId.get(savedId.value) : undefined;
  return o ? { id: o.id, lat: o.lat, lon: o.lon, eyeHeightM: o.eyeHeightM } : null;
}

async function computeHorizon() {
  const s = site();
  if (!s) return;
  if (!(await horizon.computeForObservatory(s))) {
    void showError(horizon.failure, {
      message: t('horizon.error.compute'),
      category: 'horizon_compute_failed',
    });
  }
}

async function importHorizon() {
  const s = site();
  if (!s) return;
  try {
    const file = await pickFile(HORIZON_FILE_TYPES);
    if (!file) return;
    if (!(await horizon.importForObservatory(s, await file.text())) && horizon.error) {
      void showError(horizon.error);
    }
  } catch (error) {
    void showError(error);
  }
}

async function clearHorizon() {
  if (!savedId.value) return;
  const sure = await confirm({
    title: t('horizon.clear'),
    message: t('mobile.location.clearHorizon'),
    confirmLabel: t('horizon.clear'),
    destructive: true,
  });
  if (!sure) return;
  try {
    await horizon.clearForObservatory(savedId.value);
  } catch (error) {
    void showError(error);
  }
}

/** The position typed, kept at its stored value where the text shown for it was left as it was (it did not move). */
function positionToSave(read: { lat: number; lon: number }): { lat: number; lon: number } {
  const before = savedId.value ? store.byId.get(savedId.value) : undefined;
  if (!before) return read;
  const same = (stored: number, text: string, dms: DmsFields) => {
    if (format.value === 'decimal') return text === String(Math.round(stored * 1e5) / 1e5);
    const f = formatDms(stored);
    return f.degrees === dms.degrees && f.minutes === dms.minutes && f.seconds === dms.seconds;
  };
  return {
    lat: same(before.lat, lat.value, latDms) ? before.lat : read.lat,
    lon: same(before.lon, lon.value, lonDms) ? before.lon : read.lon,
  };
}

function openGoto() {
  if (savedId.value) void router.push(`/settings/observatories/${savedId.value}/goto`);
}

async function save() {
  const read = readPosition();
  const pos = read ? positionToSave(read) : null;
  if (!name.value.trim()) {
    void showError(t('observatory.nameRequired'));
    return;
  }
  if (!pos) {
    void showError(t('observatory.invalidPosition'));
    return;
  }
  const eye = parseCoordinate(eyeHeight.value);
  const typed = elevation.value.trim() === '' ? null : parseCoordinate(elevation.value);
  const fields = {
    name: name.value.trim(),
    lat: pos.lat,
    lon: pos.lon,
    eyeHeightM: eye !== null && eye >= 0 ? eye : DEFAULT_OBSERVATORY_EYE_HEIGHT_M,
    skyRegionId: skyMode.value === 'region' ? (regionId.value ?? null) : null,
    timeZone: timeZone.value || null,
    elevationManual: elevationManual.value && typed !== null,
    ...(typed !== null ? { elevationM: Math.round(typed) } : {}),
  };
  saving.value = true;
  try {
    // The store tells the sky map and the Targets search that use it.
    if (savedId.value) await store.update(savedId.value, fields);
    else savedId.value = await store.create(fields);
    const saved = store.byId.get(savedId.value);
    // Made from the screen that needed one (the sky map's switch or prompt, Cibles, a plan): that screen takes it.
    if (saved && route.query.sky === '1') showSkyFrom(saved);
    if (saved && route.query.targets === '1') {
      updateTargetsPrefs({ observatoryId: saved.id, lat: saved.lat, lon: saved.lon });
    }
    const planId = typeof route.query.plan === 'string' ? route.query.plan : null;
    if (saved && planId) await plans.setPlanObservatory(planId, saved);
    mark();
    router.back();
  } catch (error) {
    void showError(error);
  } finally {
    saving.value = false;
  }
}

async function remove() {
  const id = savedId.value;
  if (!id || usedBy.value.length > 0) return;
  const sure = await confirm({
    title: t('observatory.deleteLong'),
    message: t('observatory.confirmDelete', { name: name.value }),
    confirmLabel: t('observatory.delete'),
    destructive: true,
  });
  if (!sure) return;
  try {
    await store.remove(id);
    observatoryRemoved(id);
    router.back();
  } catch (error) {
    void showError(error);
  }
}

async function load() {
  try {
    await Promise.all([store.ensureLoaded(), plans.ensureLoaded(), regions.ensureLoaded()]);
  } catch (error) {
    void showError(error);
  }
  const o = savedId.value ? store.byId.get(savedId.value) : undefined;
  if (!o) return;
  name.value = o.name;
  showPosition(o.lat, o.lon);
  elevation.value = o.elevationM === null ? '' : String(o.elevationM);
  elevationManual.value = o.elevationManual;
  eyeHeight.value = String(o.eyeHeightM);
  timeZone.value = o.timeZone ?? '';
  skyMode.value = o.skyRegionId ? 'region' : 'whole';
  regionId.value = o.skyRegionId ?? regions.regions[0]?.id;
}
// The arrow asks before losing what was typed. The position is compared as it would be saved: showing it in degrees,
// minutes and seconds is no change.
const { mark, mayLeave } = useUnsavedChanges(
  () => t(savedId.value ? 'observatory.edit' : 'observatory.new'),
  () => {
    const read = readPosition();
    return [
      name.value,
      read ? positionToSave(read) : [lat.value, lon.value, latDms, lonDms],
      elevation.value,
      eyeHeight.value,
      timeZone.value,
      skyMode.value,
      skyMode.value === 'region' ? regionId.value : null,
    ];
  },
  () => router.back(),
);
void load().then(mark);
onIonViewWillEnter(() => void regions.load());

// Choosing "Région" without a region picks the first saved one, as the desktop does.
watch(skyMode, (mode) => {
  if (mode === 'region' && !regionId.value) regionId.value = regions.regions[0]?.id;
});
</script>

<template>
  <IonPage>
    <PhoneTopBar>
      <PhoneBackButton fallback="/settings/observatories" :before="mayLeave" />
      <h1 v-piece="'topbar-title'" class="mob-topbar-title mob-topbar-title--grow m-title">
        {{ t(savedId ? 'observatory.edit' : 'observatory.new') }}
      </h1>
    </PhoneTopBar>
    <IonContent :scroll-y="false">
      <div class="mob-scroll mob-page mob-page-fill mob-page-column mob-page-safe">
        <PhoneField v-model="name" :label="t('observatory.name')" required />

        <PhoneSectionHeader>{{ t('observatory.position') }}</PhoneSectionHeader>
        <PhoneSegmented v-model="format" :options="formats" :label="t('observatory.position')" />
        <div v-if="format === 'decimal'" class="mob-form-row mob-form-row--pair">
          <PhoneField
            v-model="lat"
            bare
            :label="t('observatory.latitude')"
            inputmode="decimal"
            @commit="onPositionCommit"
          />
          <PhoneField
            v-model="lon"
            bare
            :label="t('observatory.longitude')"
            inputmode="decimal"
            @commit="onPositionCommit"
          />
        </div>
        <template v-else>
          <div
            v-for="row in dmsRows"
            :key="row.label"
            class="mob-form-row"
            role="group"
            :aria-label="row.label"
          >
            <span class="mob-form-label m-secondary" aria-hidden="true">{{ row.label }}</span>
            <div class="mob-coord-fields">
              <PhoneField
                v-model="row.fields.degrees"
                bare
                type="number"
                :data-key="row.labelKey"
                :aria-label="`${row.label} °`"
                @commit="onPositionCommit"
              />
              <span class="mob-coord-unit m-body" aria-hidden="true">°</span>
              <PhoneField
                v-model="row.fields.minutes"
                bare
                inputmode="decimal"
                :data-key="row.labelKey"
                :aria-label="`${row.label} ′`"
                @commit="onPositionCommit"
              />
              <span class="mob-coord-unit m-body" aria-hidden="true">′</span>
              <PhoneField
                v-model="row.fields.seconds"
                bare
                inputmode="decimal"
                :data-key="row.labelKey"
                :aria-label="`${row.label} ″`"
                @commit="onPositionCommit"
              />
              <span class="mob-coord-unit m-body" aria-hidden="true">″</span>
            </div>
          </div>
        </template>
        <div class="mob-form-row">
          <PhoneButton
            block
            :variant="locateFailed ? 'danger' : 'default'"
            :disabled="locating"
            @click="useMyPosition"
          >
            <AppIcon :svg="mapPinIcon" />{{
              t(locateFailed ? 'observatory.locateError' : 'observatory.useMyPosition')
            }}
          </PhoneButton>
        </div>
        <div class="mob-input-row">
          <label class="m-body" for="obs-elevation">{{ t('observatory.elevation') }}</label>
          <span></span>
          <span></span>
          <IonInput
            id="obs-elevation"
            v-model="elevation"
            v-piece="'field'"
            :aria-label="t('observatory.elevation')"
            class="mob-field m-body"
            type="text"
            inputmode="numeric"
            @ion-input="elevationManual = true"
          />
          <span class="mob-input-row-unit m-body">m</span>
        </div>
        <div class="mob-form-row observatory-elevation-line">
          <PhoneBadge v-if="!elevationManual && elevation !== ''" kind="success">{{
            t('observatory.elevationAuto')
          }}</PhoneBadge>
          <PhoneButton :busy="elevationBusy" @click="recomputeElevation">
            <AppIcon :svg="refreshIcon" />{{ t('observatory.elevationRecompute') }}
          </PhoneButton>
        </div>
        <div class="mob-form-row">
          <label class="mob-form-label m-secondary">{{ t('observatory.timeZone') }}</label>
          <PhoneButton
            variant="field"
            text-style="body"
            block
            :aria-label="
              t('mobile.format.labelValue', { label: t('observatory.timeZone'), value: zoneLabel })
            "
            @click="openZones"
          >
            <span class="mob-btn-label">{{ zoneLabel }}</span>
            <span class="mob-btn-caret" aria-hidden="true"><AppIcon :svg="caretIcon" /></span>
          </PhoneButton>
        </div>

        <PhoneSectionHeader>{{ t('observatory.horizon') }}</PhoneSectionHeader>
        <div class="mob-input-row">
          <label class="m-body" for="obs-eye">{{ t('observatory.eyeHeightLong') }}</label>
          <span></span>
          <span></span>
          <IonInput
            id="obs-eye"
            v-model="eyeHeight"
            v-piece="'field'"
            :aria-label="t('observatory.eyeHeightLong')"
            class="mob-field m-body"
            type="text"
            inputmode="decimal"
          />
          <span class="mob-input-row-unit m-body">m</span>
        </div>
        <div class="mob-form-row">
          <span class="m-body">{{ horizonStatus }}</span>
        </div>
        <div class="mob-btn-row">
          <PhoneButton :disabled="!savedId" :busy="horizon.loading" @click="computeHorizon">
            {{ t(hasHorizon ? 'observatory.recompute' : 'observatory.compute') }}
          </PhoneButton>
          <PhoneButton :disabled="!savedId" @click="importHorizon">
            {{ t('observatory.importHorizon') }}
          </PhoneButton>
          <PhoneButton :disabled="!hasHorizon" @click="clearHorizon">
            {{ t('observatory.clearHorizon') }}
          </PhoneButton>
        </div>

        <PhoneSectionHeader>{{ t('observatory.sky') }}</PhoneSectionHeader>
        <PhoneSegmented v-model="skyMode" :options="skyModes" :label="t('observatory.sky')" />
        <template v-if="skyMode === 'region'">
          <div class="mob-form-row">
            <PhoneButton
              variant="field"
              text-style="body"
              block
              :disabled="regions.regions.length === 0"
              :aria-label="
                t('mobile.format.labelValue', { label: t('observatory.region'), value: regionName })
              "
              @click="regionSheet = true"
            >
              <span class="mob-btn-label">{{ regionName }}</span>
              <span class="mob-btn-caret" aria-hidden="true"><AppIcon :svg="caretIcon" /></span>
            </PhoneButton>
          </div>
          <div class="mob-form-row">
            <PhoneButton block @click="router.push('/targets/regions')">
              {{ t('observatory.manageRegions') }}
            </PhoneButton>
          </div>
        </template>

        <div class="mob-form-row observatory-goto">
          <PhoneButton variant="action" size="lg" block :disabled="!savedId" @click="openGoto">
            <AppIcon :svg="telescopeIcon" />{{ t('observatory.goto') }}
          </PhoneButton>
        </div>

        <template v-if="usedBy.length">
          <PhoneSectionHeader>{{ t('observatory.usedBy') }}</PhoneSectionHeader>
          <IonList class="mob-list" lines="none">
            <PhoneRow
              v-for="plan in usedBy"
              :key="plan.id"
              :data-record="plan.id"
              :title="plan.name"
            />
          </IonList>
        </template>

        <div v-if="savedId" class="mob-section-gap">
          <IonList class="mob-list" lines="none">
            <PhoneRow
              :title="t('observatory.deleteLong')"
              :subs="usedBy.length ? [t('observatory.inUse')] : []"
              :lead="trashIcon"
              danger
              button
              :disabled="usedBy.length > 0"
              @click="remove"
            />
          </IonList>
        </div>
      </div>
    </IonContent>
    <PhoneFooter>
      <PhoneButton variant="confirm" size="lg" block :disabled="saving" @click="save">
        {{ t('observatory.save') }}
      </PhoneButton>
    </PhoneFooter>

    <PhoneRadioSheet
      v-model:open="regionSheet"
      v-model:value="regionId"
      :title="t('observatory.region')"
      :options="regionOptions"
    />
    <PhoneSheet v-model:open="zoneSheet" :title="t('observatory.timeZone')" tall>
      <template #header-extra>
        <PhoneField
          v-model="zoneQuery"
          class="mob-form-row--flush"
          type="search"
          :placeholder="t('observatory.searchTimeZone')"
          :aria-label="t('observatory.searchTimeZone')"
        />
      </template>
      <PhoneRow
        v-for="z in zoneRows"
        :key="z.value"
        :data-record="z.value || 'device'"
        :title="z.label"
        button
        @click="pickZone(z.value)"
      >
        <template v-if="z.value === timeZone" #trail
          ><AppIcon :svg="checkIcon" cls="mob-status--success"
        /></template>
      </PhoneRow>
    </PhoneSheet>
  </IonPage>
</template>

<style scoped>
.observatory-elevation-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
}
.observatory-goto {
  padding-top: var(--space-6);
}
</style>
