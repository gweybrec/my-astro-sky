<template>
  <BaseModal
    v-if="!hidden"
    :title="isNew ? t('observatory.new') : t('observatory.edit')"
    :data-key="isNew ? 'observatory.new' : 'observatory.edit'"
    size="wide"
    modal-class="!max-w-[640px]"
    body-class="modal-form-body"
    @close="emit('done', null)"
  >
    <div v-piece="{ kind: 'form-row', key: 'observatory.name' }" class="flex flex-col gap-1">
      <label class="text-small text-[var(--text-label)]" for="obs-name">
        {{ t('observatory.name') }} <span class="required-star">*</span>
      </label>
      <input
        id="obs-name"
        v-piece="{ kind: 'field', key: 'observatory.name' }"
        v-model="name"
        type="text"
        class="dialog-input"
        :class="{ 'input-error': nameError }"
        maxlength="80"
        @input="nameError = false"
      />
      <span v-if="nameError" v-piece="'helper'" class="input-error-msg">{{
        t('observatory.nameRequired')
      }}</span>
    </div>

    <div class="grid grid-cols-[150px_1fr] gap-x-6 gap-y-3 items-center">
      <span v-piece="'section-header'" class="text-small text-[var(--text-dim)]">{{
        t('observatory.position')
      }}</span>
      <div class="flex items-center gap-3 flex-wrap">
        <button
          v-piece="{ kind: 'button', key: 'observatory.useMyPosition' }"
          type="button"
          class="targets-loc-btn inline-flex items-center gap-2"
          :disabled="locating"
          @click="useMyPosition"
        >
          <span class="inline-flex w-4 h-4" aria-hidden="true" v-html="mapPinSvg"></span>
          {{ locateLabel }}
        </button>
        <div class="flex gap-1" role="group" :aria-label="t('observatory.position')">
          <button
            v-piece="{ kind: 'segment', value: 'decimal' }"
            type="button"
            :class="format === 'decimal' ? 'bw-filter--on' : 'bw-filter'"
            :aria-pressed="format === 'decimal'"
            @click="setFormat('decimal')"
          >
            {{ t('observatory.decimal') }}
          </button>
          <button
            v-piece="{ kind: 'segment', value: 'dms' }"
            type="button"
            :class="format === 'dms' ? 'bw-filter--on' : 'bw-filter'"
            :aria-pressed="format === 'dms'"
            @click="setFormat('dms')"
          >
            {{ t('observatory.dms') }}
          </button>
        </div>
      </div>

      <label v-piece="'section-header'" class="text-small text-[var(--text-dim)]" for="obs-lat">
        {{ t('observatory.latitude') }}
      </label>
      <input
        id="obs-lat"
        v-piece="{ kind: 'field', key: 'observatory.latitude' }"
        v-model="latText"
        type="text"
        class="dialog-input !w-44 flex-none"
        :class="{ 'input-error': positionError }"
        @change="onPositionTyped"
      />

      <label v-piece="'section-header'" class="text-small text-[var(--text-dim)]" for="obs-lon">
        {{ t('observatory.longitude') }}
      </label>
      <div class="flex flex-col gap-1">
        <input
          id="obs-lon"
          v-piece="{ kind: 'field', key: 'observatory.longitude' }"
          v-model="lonText"
          type="text"
          class="dialog-input !w-44 flex-none"
          :class="{ 'input-error': positionError }"
          @change="onPositionTyped"
        />
        <span v-if="positionError" v-piece="'helper'" class="input-error-msg">
          {{ t('observatory.invalidPosition') }}
        </span>
      </div>

      <label v-piece="'section-header'" class="text-small text-[var(--text-dim)]" for="obs-alt">
        {{ t('observatory.elevation') }}
      </label>
      <div class="flex items-center gap-3 flex-wrap">
        <input
          id="obs-alt"
          v-piece="{ kind: 'field', key: 'observatory.elevation' }"
          v-model="elevationText"
          type="text"
          inputmode="numeric"
          class="dialog-input !w-20 flex-none"
          @input="elevationManual = true"
        />
        <span class="text-small text-[var(--text-dim)]">m</span>
        <span
          v-if="!elevationManual && elevationText !== ''"
          v-piece="{ kind: 'badge', value: 'auto' }"
          class="text-micro px-2 rounded-full border border-solid border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]"
        >
          ✓ {{ t('observatory.elevationAuto') }}
        </span>
        <span v-if="elevationBusy" v-piece="'helper'" class="text-small text-[var(--text-dim)]">
          {{ t('observatory.elevationComputing') }}
        </span>
        <button
          v-piece="'icon-button'"
          type="button"
          class="btn-icon"
          :disabled="elevationBusy"
          :title="t('observatory.elevationRecompute')"
          :aria-label="t('observatory.elevationRecompute')"
          @click="recomputeElevation"
          v-html="refreshSvg"
        ></button>
      </div>

      <label v-piece="'section-header'" class="text-small text-[var(--text-dim)]" for="obs-eye">
        {{ t('observatory.eyeHeight') }}
      </label>
      <div class="flex items-center gap-3">
        <input
          id="obs-eye"
          v-piece="{ kind: 'field', key: 'observatory.eyeHeight' }"
          v-model="eyeText"
          type="text"
          inputmode="decimal"
          class="dialog-input !w-20 flex-none"
        />
        <span class="text-small text-[var(--text-dim)]">m</span>
      </div>

      <label v-piece="'section-header'" class="text-small text-[var(--text-dim)]" for="obs-zone">
        {{ t('observatory.timeZone') }}
      </label>
      <select
        id="obs-zone"
        v-piece="{ kind: 'select', key: 'observatory.timeZone' }"
        v-model="timeZone"
        class="targets-select min-w-0"
      >
        <option value="">{{ t('observatory.timeZoneDevice', { zone: deviceZone }) }}</option>
        <option v-for="z in zones" :key="z" :value="z">{{ z }}</option>
      </select>

      <span v-piece="'section-header'" class="text-small text-[var(--text-dim)]">{{
        t('observatory.horizon')
      }}</span>
      <div class="flex items-center gap-2 flex-nowrap" :title="isNew ? saveFirstHint : undefined">
        <span
          v-piece="{ kind: 'helper', key: 'observatory.horizon' }"
          class="text-small text-[var(--text-secondary)] flex-1"
          >{{ horizonStatus }}</span
        >
        <button
          v-piece="{ kind: 'button', key: 'observatory.compute' }"
          type="button"
          class="targets-loc-btn"
          :disabled="isNew || horizon.loading"
          @click="computeHorizon"
        >
          {{ horizonProfile ? t('observatory.recompute') : t('observatory.compute') }}
        </button>
        <button
          v-piece="'button'"
          type="button"
          class="targets-loc-btn"
          :disabled="isNew"
          @click="pickHorizonFile"
        >
          {{ t('observatory.importHorizon') }}
        </button>
        <button
          v-piece="'button'"
          type="button"
          class="targets-loc-btn"
          :disabled="isNew || !horizonProfile"
          @click="clearHorizon"
        >
          {{ t('observatory.clearHorizon') }}
        </button>
        <input
          ref="fileInput"
          type="file"
          accept=".txt,.csv,.hor,.dat"
          class="hidden"
          @change="onHorizonFile"
        />
      </div>

      <span v-piece="'section-header'" class="text-small text-[var(--text-dim)]">{{
        t('observatory.sky')
      }}</span>
      <div class="flex gap-1" role="group" :aria-label="t('observatory.sky')">
        <button
          v-piece="{ kind: 'segment', value: 'whole' }"
          type="button"
          :class="skyMode === 'whole' ? 'bw-filter--on' : 'bw-filter'"
          :aria-pressed="skyMode === 'whole'"
          @click="skyMode = 'whole'"
        >
          {{ t('observatory.wholeSky') }}
        </button>
        <button
          v-piece="{ kind: 'segment', value: 'region' }"
          type="button"
          :class="skyMode === 'region' ? 'bw-filter--on' : 'bw-filter'"
          :aria-pressed="skyMode === 'region'"
          @click="skyMode = 'region'"
        >
          {{ t('observatory.region') }}
        </button>
      </div>

      <template v-if="skyMode === 'region'">
        <span></span>
        <div class="flex items-center gap-2 flex-nowrap">
          <select
            v-if="regions.regions.length > 0"
            v-piece="'select'"
            v-model="regionId"
            class="targets-select flex-1 min-w-0"
            :aria-label="t('observatory.region')"
          >
            <option v-for="r in regions.regions" :key="r.id" :value="r.id">{{ r.name }}</option>
          </select>
          <span v-else v-piece="'helper'" class="text-small text-[var(--text-secondary)] flex-1">
            {{ t('observatory.noRegion') }}
          </span>
          <button
            v-piece="'button'"
            type="button"
            class="targets-loc-btn whitespace-nowrap"
            @click="manageRegions"
          >
            {{ t('observatory.manageRegions') }}
          </button>
        </div>
      </template>
    </div>

    <button
      v-piece="'button'"
      type="button"
      class="btn-action btn-action--full inline-flex items-center justify-center gap-2"
      :disabled="isNew"
      :title="isNew ? saveFirstHint : undefined"
      @click="openGoto"
    >
      <span class="inline-flex w-4 h-4" aria-hidden="true" v-html="telescopeSvg"></span>
      {{ t('observatory.goto') }}
    </button>

    <div v-if="usedBy.length > 0" class="flex flex-col gap-1">
      <span v-piece="'section-header'" class="text-small text-[var(--text-label)]">{{
        t('observatory.usedBy')
      }}</span>
      <ul v-piece="'list'" class="text-small text-primary m-0 pl-4">
        <li v-for="p in usedBy" :key="p.id">{{ p.name }}</li>
      </ul>
    </div>

    <template #footer>
      <button
        v-if="!isNew"
        v-piece="{ kind: 'button', key: 'observatory.delete' }"
        type="button"
        class="btn-danger mr-auto"
        :disabled="usedBy.length > 0"
        :title="usedBy.length > 0 ? t('observatory.inUse') : undefined"
        @click="remove"
      >
        {{ t('observatory.delete') }}
      </button>
      <button v-piece="'button'" type="button" class="btn-cancel" @click="emit('done', null)">
        {{ t('modal.cancel') }}
      </button>
      <button v-piece="'button'" type="button" class="btn-confirm" :disabled="saving" @click="save">
        {{ t('observatory.save') }}
      </button>
    </template>
  </BaseModal>
</template>

<script setup lang="ts">
/**
 * Creates or edits an observatory: its name, position (decimal or degrees-minutes-seconds), ground elevation
 * (looked up from the position unless typed), eye height, terrain horizon and observable sky. The horizon buttons
 * and the goto info need a saved observatory; the delete button is off while a plan uses it.
 */
import { computed, onMounted, ref } from 'vue';
import BaseModal from '../base/BaseModal.vue';
import { useI18n } from '../../composables/useI18n';
import { useObservatoriesStore } from '@myastrosky/app-state/stores/observatories';
import { usePlansStore } from '@myastrosky/app-state/stores/plans';
import { useSkyRegionsStore } from '@myastrosky/app-state/stores/sky-regions';
import { getGroundElevation } from '@myastrosky/app-state/api';
import { DEFAULT_OBSERVATORY_EYE_HEIGHT_M } from '@myastrosky/core/domain/observatories';
import { isValidLatLon, parseCoordinate } from '@myastrosky/core/observer-location';
import { formatAngleText, parseAngleText } from '@myastrosky/core/observatory-site';
import { deviceTimeZone, knownTimeZones } from '@myastrosky/core/goto-init';
import { useHorizonStore } from '../../stores/horizon';
import { useCanvasStore } from '../../stores/canvas';
import { showErrorToast } from '../../toast';
import { locateDevice } from '../../geolocate';
import { confirmObservatoryDelete } from '../../photo-delete-confirm';
import { observatoryRemoved, openGotoInit } from '../../observatory-ui';
import { openManageRegionsModal } from '../../region-overlay';
import { vPiece } from '../../piece';
import mapPinSvg from '../../icons/map-pin.svg?raw';
import telescopeSvg from '../../icons/telescope.svg?raw';
import refreshSvg from '../../icons/rotate-right-90.svg?raw';

const props = defineProps<{ observatoryId: string | null }>();
const emit = defineEmits<{ done: [id: string | null] }>();
const { t } = useI18n();
const store = useObservatoriesStore();
const plans = usePlansStore();
const regions = useSkyRegionsStore();
const horizon = useHorizonStore();

/** The observatory once saved: a new one gets its id at the first save. */
const savedId = ref<string | null>(props.observatoryId);
const isNew = computed(() => savedId.value === null);
const saveFirstHint = computed(() => t('observatory.saveFirst'));

const name = ref('');
const format = ref<'decimal' | 'dms'>('decimal');
const latText = ref('');
const lonText = ref('');
const elevationText = ref('');
const elevationManual = ref(false);
const elevationBusy = ref(false);
const eyeText = ref(String(DEFAULT_OBSERVATORY_EYE_HEIGHT_M));
/** The site's time zone, '' for the device's. */
const timeZone = ref('');
const deviceZone = deviceTimeZone();
const zones = knownTimeZones();
const skyMode = ref<'whole' | 'region'>('whole');
const regionId = ref<string | null>(null);
const nameError = ref(false);
const positionError = ref(false);
const saving = ref(false);
const locating = ref(false);
const locateFailed = ref(false);
const hidden = ref(false);
const fileInput = ref<HTMLInputElement>();

const locateLabel = computed(() =>
  locating.value
    ? t('observatory.locating')
    : locateFailed.value
      ? t('observatory.locateError')
      : t('observatory.useMyPosition'),
);

const usedBy = computed(() => (savedId.value ? plans.plansUsingObservatory(savedId.value) : []));

const horizonProfile = computed(() =>
  savedId.value ? (horizon.profileFor(savedId.value) ?? null) : null,
);
const horizonStatus = computed(() => {
  const p = horizonProfile.value;
  if (!p) return t('observatory.horizonNone');
  if (p.source !== 'auto') return t('observatory.horizonImported');
  const km = p.layers?.length ? p.layers[p.layers.length - 1].maxDistKm : 40;
  return t('observatory.horizonComputed', { km: String(km) });
});

function fmt(v: number): string {
  return format.value === 'dms' ? formatAngleText(v) : String(Math.round(v * 1e5) / 1e5);
}

/** The position typed, or null when it cannot be read or is out of range. */
function readPosition(): { lat: number; lon: number } | null {
  const lat = parseAngleText(latText.value);
  const lon = parseAngleText(lonText.value);
  if (lat === null || lon === null || !isValidLatLon(lat, lon)) return null;
  return { lat, lon };
}

function setFormat(next: 'decimal' | 'dms') {
  const pos = readPosition();
  format.value = next;
  if (pos) {
    latText.value = fmt(pos.lat);
    lonText.value = fmt(pos.lon);
  }
}

async function fetchElevation(pos: { lat: number; lon: number }) {
  elevationBusy.value = true;
  try {
    elevationText.value = String(await getGroundElevation(pos.lat, pos.lon));
    elevationManual.value = false;
  } catch (err) {
    showErrorToast(err, 'errors.loadElevation');
  } finally {
    elevationBusy.value = false;
  }
}

/** A new position recomputes the elevation, unless the user typed one. */
function onPositionTyped() {
  positionError.value = false;
  const pos = readPosition();
  if (pos && !elevationManual.value) void fetchElevation(pos);
}

function recomputeElevation() {
  const pos = readPosition();
  if (!pos) {
    positionError.value = true;
    return;
  }
  void fetchElevation(pos);
}

async function useMyPosition() {
  locating.value = true;
  locateFailed.value = false;
  try {
    const pos = await locateDevice();
    latText.value = fmt(pos.lat);
    lonText.value = fmt(pos.lon);
    positionError.value = false;
    if (!elevationManual.value) void fetchElevation(pos);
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
  const ok = await horizon.computeForObservatory(s);
  if (!ok && horizon.error) showErrorToast(new Error(horizon.error), 'horizon.error.compute');
}

function pickHorizonFile() {
  fileInput.value?.click();
}

async function onHorizonFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  const s = site();
  if (file && s && !(await horizon.importForObservatory(s, await file.text())) && horizon.error) {
    showErrorToast(new Error(horizon.error), 'horizon.error.parse');
  }
  input.value = '';
}

async function clearHorizon() {
  if (!savedId.value) return;
  try {
    await horizon.clearForObservatory(savedId.value);
  } catch (err) {
    showErrorToast(err, 'errors.saveObservatory');
  }
}

function manageRegions() {
  const skyMap = useCanvasStore().skyMap;
  if (!skyMap) return;
  // The region list draws on the map: this window steps aside until it is closed.
  hidden.value = true;
  openManageRegionsModal(skyMap, () => {
    hidden.value = false;
    void regions.load();
  });
}

function openGoto() {
  if (savedId.value) void openGotoInit(savedId.value);
}

async function save() {
  nameError.value = name.value.trim() === '';
  const read = readPosition();
  positionError.value = read === null;
  if (nameError.value || !read) return;
  // A position shown rounded and left as it was keeps its stored value: it did not move (a move clears the horizon).
  const before = savedId.value ? store.byId.get(savedId.value) : undefined;
  const pos = {
    lat: before && latText.value === fmt(before.lat) ? before.lat : read.lat,
    lon: before && lonText.value === fmt(before.lon) ? before.lon : read.lon,
  };
  const eye = parseCoordinate(eyeText.value);
  const elevation = elevationText.value.trim() === '' ? null : parseCoordinate(elevationText.value);
  const fields = {
    name: name.value.trim(),
    lat: pos.lat,
    lon: pos.lon,
    eyeHeightM: eye !== null && eye >= 0 ? eye : DEFAULT_OBSERVATORY_EYE_HEIGHT_M,
    skyRegionId:
      skyMode.value === 'region' ? (regionId.value ?? regions.regions[0]?.id ?? null) : null,
    elevationManual: elevationManual.value && elevation !== null,
    timeZone: timeZone.value || null,
    ...(elevation !== null ? { elevationM: Math.round(elevation) } : {}),
  };
  saving.value = true;
  try {
    // The store tells the sky map and the Targets search that use it.
    if (savedId.value) await store.update(savedId.value, fields);
    else savedId.value = await store.create(fields);
    emit('done', savedId.value);
  } catch (err) {
    showErrorToast(err, 'errors.saveObservatory');
  } finally {
    saving.value = false;
  }
}

async function remove() {
  const id = savedId.value;
  if (!id || !(await confirmObservatoryDelete(name.value))) return;
  try {
    await store.remove(id);
    observatoryRemoved(id);
    emit('done', null);
  } catch (err) {
    showErrorToast(err, 'errors.deleteObservatory');
  }
}

onMounted(async () => {
  await Promise.all([store.ensureLoaded(), plans.ensureLoaded(), regions.ensureLoaded()]);
  const o = savedId.value ? store.byId.get(savedId.value) : undefined;
  if (!o) return;
  name.value = o.name;
  latText.value = fmt(o.lat);
  lonText.value = fmt(o.lon);
  elevationText.value = o.elevationM === null ? '' : String(o.elevationM);
  elevationManual.value = o.elevationManual;
  eyeText.value = String(o.eyeHeightM);
  timeZone.value = o.timeZone ?? '';
  skyMode.value = o.skyRegionId ? 'region' : 'whole';
  regionId.value = o.skyRegionId ?? regions.regions[0]?.id ?? null;
});
</script>
