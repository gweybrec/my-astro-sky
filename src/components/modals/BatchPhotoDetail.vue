<template>
  <div ref="rootEl" class="flex flex-col gap-7 min-w-0" :data-item-id="item.id">
    <!-- 1. Where the photo stands -->
    <div class="flex gap-7 items-start">
      <div
        class="shrink-0 w-[128px] h-[86px] rounded-md overflow-hidden bg-[var(--bg-input)] border border-[var(--border-white-xs)] flex items-center justify-center text-muted"
      >
        <img
          v-if="item.thumbBlobUrl"
          :src="item.thumbBlobUrl"
          alt=""
          class="w-full h-full object-cover"
        />
        <span v-else class="[&_svg]:w-7 [&_svg]:h-7" v-html="imageSvg"></span>
      </div>
      <div class="flex-1 min-w-0 flex flex-col gap-3">
        <div class="flex items-center gap-4">
          <span class="flex-1 min-w-0 truncate text-large text-bright" :title="displayName">{{
            displayName
          }}</span>
          <button
            v-if="canRemove"
            v-piece="{ kind: 'icon-button', key: 'batch.removeItem' }"
            type="button"
            class="btn-icon--danger !px-2"
            :title="t('batch.removeItem')"
            :aria-label="t('batch.removeItem')"
            @click="emit('remove')"
          >
            <span class="flex [&_svg]:w-4 [&_svg]:h-4" v-html="trashSvg"></span>
          </button>
        </div>
        <span v-if="item.rawName" class="text-base text-dim truncate">{{
          t('batch.rawConvertedBadge', { rawName: item.rawName })
        }}</span>
        <BatchSolveStatus :item="item" @cancel="emit('cancel')" />
        <div v-if="wcsError || item.wcsNotice" class="text-base text-[var(--status-warn-text)]">
          {{ wcsError || item.wcsNotice }}
        </div>
        <div v-if="item.fitsHeaders?.length">
          <button
            type="button"
            v-piece="{ kind: 'button', key: 'modal.fitsHeadersButton' }"
            class="btn-cancel !py-1h !px-6 !text-base"
            data-test="fits-headers-btn"
            :title="t('modal.fitsHeadersTitle')"
            @click="showFitsHeaders(item.fitsHeaders!)"
          >
            {{ t('modal.fitsHeadersButton') }}
          </button>
        </div>
      </div>
    </div>

    <!-- 2. Equipment and labels, at the top so they are not forgotten -->
    <div
      class="grid grid-cols-[240px_190px_1fr] gap-x-7 items-start [&>*:has(>select)]:order-first [&>.metadata-field]:!mt-0 [&_select]:!py-0 [&_select]:!h-[25.2px] [&_.tag-chips:empty]:hidden"
    >
      <MetadataEditorPanel
        fields="top"
        v-model:displayName="item.customName"
        v-model:dsoIds="item.dsoIds"
        v-model:labels="item.labels"
        v-model:pointsOfInterest="item.pointsOfInterest"
        v-model:integrations="item.integrations"
        v-model:observationDate="item.observationDate"
        v-model:captureDetails="item.captureDetails"
        v-model:gearSetupId="item.gearSetupId"
        v-model:observatoryId="item.observatoryId"
        v-model:notes="item.notes"
        :knownFilterMap="knownFilterMap"
        :gearSetups="gearSetups"
        :photo="item.photo"
        @update:labels="changed"
        @update:gearSetupId="changed"
        @update:observatoryId="changed"
      />
    </div>

    <!-- 3. Placement -->
    <section v-if="showsPlacedLine" class="flex flex-col gap-4">
      <h3 class="bw-section-title">{{ t('batch.placementTitle') }}</h3>
      <div
        class="flex items-center gap-4 px-7 py-6 border border-[var(--border-panel)] rounded-lg bg-card text-secondary"
        data-test="placed-line"
      >
        {{ placedLine }}
      </div>
    </section>
    <section v-else class="flex flex-col gap-4">
      <h3 class="bw-section-title">{{ t('mobile.gallery.chooseMethod') }}</h3>

      <!-- The hint both solves use: the target icon marks it and each solve that sends it -->
      <div
        v-piece="{ kind: 'form-row', key: 'batch.hintTarget' }"
        class="bw-hint"
        :class="{ 'opacity-45': anyOff }"
        data-test="hint"
      >
        <!-- In a narrow window the focal length and the pixel size go under the object, each with its label. -->
        <span class="bw-hint-part flex-1 min-w-[min(280px,100%)]">
          <span class="bw-hint-mark--lg" aria-hidden="true" v-html="targetSvg"></span>
          <label class="bw-field-label shrink-0" :for="`hint-target-${item.id}`">{{
            t('batch.hintTarget')
          }}</label>
          <span class="relative flex-1 min-w-0">
            <input
              :id="`hint-target-${item.id}`"
              v-piece="{ kind: 'field', key: 'batch.hintTarget' }"
              type="text"
              class="bw-hint-input"
              :placeholder="t('modal.hintsPlaceholder')"
              :value="item.hint.targetText"
              :disabled="anyOff"
              @input="onHintInput"
              @keydown.enter.prevent="selectFirstHintResult"
            />
            <span
              v-if="showHintDropdown && hintResults.length"
              class="search-results-dropdown left-0 right-0 top-full"
            >
              <span
                v-for="r in hintResults"
                :key="r.label"
                v-piece="{ kind: 'option', value: r.label }"
                class="result-item cursor-pointer block"
                @click="selectHint(r)"
              >
                <span class="block">{{ r.label }}</span>
                <span class="star-coords block"
                  >RA: {{ r.ra.toFixed(2) }}° Dec: {{ r.dec.toFixed(2) }}°</span
                >
              </span>
            </span>
          </span>
        </span>
        <span class="flex flex-wrap items-center gap-x-5 gap-y-3">
          <span class="bw-hint-part">
            <label class="bw-field-label shrink-0" :for="`hint-focal-${item.id}`">{{
              t('batch.hintFocal')
            }}</label>
            <span class="shrink-0 flex items-center gap-3 text-dim">
              <input
                :id="`hint-focal-${item.id}`"
                v-model="item.hint.focal"
                v-piece="{ kind: 'field', key: 'batch.hintFocal' }"
                type="text"
                inputmode="decimal"
                class="bw-hint-input !w-[80px]"
                :placeholder="t('batch.hintFocalPlaceholder')"
                :disabled="anyOff"
              />
              <span class="text-base">mm</span>
            </span>
          </span>
          <span class="bw-hint-part">
            <label class="bw-field-label shrink-0" :for="`hint-pixel-${item.id}`">{{
              t('batch.hintPixel')
            }}</label>
            <span class="shrink-0 flex items-center gap-3 text-dim">
              <input
                :id="`hint-pixel-${item.id}`"
                v-model="item.hint.pixel"
                v-piece="{ kind: 'field', key: 'batch.hintPixel' }"
                type="text"
                inputmode="decimal"
                class="bw-hint-input !w-[80px]"
                :placeholder="t('batch.hintPixelPlaceholder')"
                :disabled="anyOff"
              />
              <span class="text-base">µm</span>
            </span>
          </span>
        </span>
      </div>

      <!-- The solvers: one is chosen, then "Résoudre cette photo" or the window's button runs it -->
      <div class="bw-method-group" role="radiogroup" :aria-label="t('batch.solveWith')">
        <div class="bw-method-group-head">{{ t('batch.solveWith') }}</div>

        <!-- Fetch the result of a solve astrometry.net goes on with -->
        <div
          v-if="canFetch"
          v-piece="{ kind: 'form-row', key: 'batch.methodFetch' }"
          class="bw-method"
          data-test="method-fetch"
        >
          <div class="flex items-center gap-7">
            <div class="flex-1 min-w-0 flex flex-col gap-1">
              <span class="text-base text-primary">{{ t('batch.methodFetch') }}</span>
              <span class="text-small text-dim">{{ t('batch.methodFetchSub') }}</span>
            </div>
            <button
              v-piece="{ kind: 'button', key: 'batch.methodFetchButton' }"
              type="button"
              class="btn-action bw-method-control"
              @click="emit('fetch')"
            >
              {{ t('batch.methodFetchButton') }}
            </button>
          </div>
        </div>

        <label
          v-for="s in solvers"
          :key="s.solver"
          v-piece="{ kind: 'choice-row', value: s.solver }"
          :class="[
            s.done ? 'bw-method--done' : s.chosen ? 'bw-method--on' : 'bw-method',
            s.off ? '' : 'cursor-pointer',
          ]"
          :data-test="`solver-${s.solver}`"
        >
          <span class="flex items-center gap-5" :class="{ 'opacity-45': s.off && !s.done }">
            <input
              v-model="item.solver"
              type="radio"
              :name="`solver-${item.id}`"
              :value="s.solver"
              class="m-0 shrink-0 accent-[var(--accent-color)]"
              :disabled="s.off"
            />
            <span class="flex-1 min-w-0 flex flex-col gap-1">
              <span
                class="flex items-center gap-4 text-base"
                :class="s.done ? 'text-[var(--status-success-text)]' : 'text-primary'"
                >{{ s.done ? '✓ ' : '' }}{{ SOLVER_NAMES[s.solver]
                }}<span
                  class="bw-hint-mark"
                  role="img"
                  :title="t('batch.usesHint')"
                  :aria-label="t('batch.usesHint')"
                  v-html="targetSvg"
                ></span
              ></span>
              <span
                v-if="s.reason"
                class="text-small"
                :class="s.off ? 'text-dim' : 'text-[var(--status-warn-text)]'"
                data-test="solver-reason"
                >{{ s.reason }}</span
              >
            </span>
            <span
              class="bw-where text-base"
              :class="s.online ? 'text-[var(--accent-color)]' : 'text-secondary'"
              ><span
                class="bw-where-icon"
                aria-hidden="true"
                v-html="s.online ? cloudSvg : monitorSvg"
              ></span
              >{{ s.online ? t('batch.whereOnline') : t('batch.groupLocal') }}</span
            >
            <button
              v-if="s.done"
              v-piece="'button'"
              type="button"
              class="btn-cancel bw-method-control !text-primary"
              @click="removePlacement"
            >
              {{ t('batch.removePlacement') }}
            </button>
          </span>
        </label>

        <div class="bw-method">
          <div class="flex items-center justify-end">
            <button
              v-piece="'button'"
              type="button"
              class="btn-action bw-method-control"
              :disabled="!canSolve"
              data-test="solve-this"
              @click="emit('solve')"
            >
              {{ t('batch.solveThis') }}
            </button>
          </div>
        </div>
      </div>

      <!-- The other ways to place it -->
      <div class="bw-method-group" role="group" :aria-label="t('batch.otherMethods')">
        <div class="bw-method-group-head">{{ t('batch.otherMethods') }}</div>

        <!-- An already solved file -->
        <div
          v-piece="{ kind: 'form-row', key: 'gallery.loadFromWcs' }"
          :class="methodClass('file')"
          data-test="method-file"
        >
          <div class="flex items-center gap-7">
            <div
              class="flex-1 min-w-0 flex flex-col gap-1"
              :class="{ 'opacity-45': offFor('file') }"
            >
              <span :class="titleClass('file')"
                >{{ doneMark('file')
                }}{{
                  isDone('file') && item.wcsFileName
                    ? t('batch.placedByFile', { file: item.wcsFileName })
                    : t('gallery.loadFromWcs')
                }}</span
              >
              <span class="text-small text-dim">{{ t('batch.methodWcsSub') }}</span>
            </div>
            <button
              v-piece="'button'"
              v-if="isDone('file')"
              type="button"
              class="btn-cancel bw-method-control !text-primary"
              @click="removePlacement"
            >
              {{ t('batch.removePlacement') }}
            </button>
            <button
              v-piece="{ kind: 'button', key: 'batch.methodChooseFile' }"
              v-else
              type="button"
              class="btn-cancel bw-method-control !text-primary"
              :disabled="offFor('file') || wcsLoading"
              @click="triggerWcsFile"
            >
              {{ wcsLoading ? '…' : t('batch.methodChooseFile') }}
            </button>
            <input
              ref="wcsInputEl"
              type="file"
              :accept="RAW_COMPANION_ACCEPT"
              class="hidden"
              @change="handleWcsFile"
            />
          </div>
        </div>

        <!-- Identify 3 stars -->
        <div
          v-piece="{ kind: 'form-row', key: 'mobile.gallery.identifyStars' }"
          :class="methodClass('stars')"
          data-test="method-stars"
        >
          <div class="flex items-center gap-7">
            <div
              class="flex-1 min-w-0 flex flex-col gap-1"
              :class="{ 'opacity-45': offFor('stars') }"
            >
              <span :class="titleClass('stars')"
                >{{ doneMark('stars') }}{{ t('mobile.gallery.identifyStars') }}</span
              >
              <span class="text-small text-dim">{{ t('batch.methodStarsSub') }}</span>
            </div>
            <button
              v-piece="'button'"
              v-if="isDone('stars')"
              type="button"
              class="btn-cancel bw-method-control !text-primary"
              @click="removePlacement"
            >
              {{ t('batch.removePlacement') }}
            </button>
            <button
              v-piece="'button'"
              v-else
              type="button"
              class="btn-cancel bw-method-control !text-primary"
              :disabled="offFor('stars') || manualBusy"
              @click="openStars"
            >
              {{ t('batch.methodOpen') }}
            </button>
          </div>
        </div>

        <!-- Place by hand -->
        <div
          v-piece="{ kind: 'form-row', key: 'mobile.gallery.placeByHand' }"
          :class="methodClass('hand')"
          data-test="method-hand"
        >
          <div class="flex items-center gap-7">
            <div
              class="flex-1 min-w-0 flex flex-col gap-1"
              :class="{ 'opacity-45': offFor('hand') }"
            >
              <span :class="titleClass('hand')"
                >{{ doneMark('hand') }}{{ t('mobile.gallery.placeByHand') }}</span
              >
              <span class="text-small text-dim">{{ t('mobile.gallery.placeByHandSub') }}</span>
            </div>
            <button
              v-piece="'button'"
              v-if="isDone('hand')"
              type="button"
              class="btn-cancel bw-method-control !text-primary"
              @click="removePlacement"
            >
              {{ t('batch.removePlacement') }}
            </button>
            <button
              v-piece="'button'"
              v-else
              type="button"
              class="btn-cancel bw-method-control !text-primary"
              :disabled="offFor('hand') || manualBusy"
              @click="openHand"
            >
              {{ t('batch.methodOpen') }}
            </button>
          </div>
        </div>

        <!-- Re-use a solution of the astrometry.net account -->
        <div
          v-piece="{ kind: 'form-row', key: 'batch.methodReuse' }"
          :class="methodClass('reuse')"
          data-test="method-reuse"
        >
          <div class="flex items-center gap-7">
            <div class="flex-1 min-w-0 flex flex-col gap-1" :class="{ 'opacity-45': reuseOff }">
              <span :class="titleClass('reuse')"
                >{{ doneMark('reuse') }}{{ t('batch.methodReuse') }}</span
              >
              <span class="text-small text-dim">{{
                solverAvailability.astrometry
                  ? t('mobile.gallery.reuseSolutionSub')
                  : t('modal.solverNoApiKey')
              }}</span>
            </div>
            <button
              v-piece="'button'"
              v-if="isDone('reuse')"
              type="button"
              class="btn-cancel bw-method-control !text-primary"
              @click="removePlacement"
            >
              {{ t('batch.removePlacement') }}
            </button>
            <button
              v-piece="{ kind: 'button', key: 'batch.methodChoose' }"
              v-else
              type="button"
              class="btn-cancel bw-method-control !text-primary"
              :disabled="reuseOff || reuseLoading"
              @click="handleReuse"
            >
              {{ reuseLoading ? '…' : t('batch.methodChoose') }}
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- 4. The rest of the metadata -->
    <section class="flex flex-col gap-4">
      <h3 class="bw-section-title">{{ t('batch.informations') }}</h3>
      <div class="flex flex-col">
        <MetadataEditorPanel
          fields="rest"
          v-model:displayName="item.customName"
          v-model:dsoIds="item.dsoIds"
          v-model:labels="item.labels"
          v-model:pointsOfInterest="item.pointsOfInterest"
          v-model:integrations="item.integrations"
          v-model:observationDate="item.observationDate"
          v-model:captureDetails="item.captureDetails"
          v-model:gearSetupId="item.gearSetupId"
          v-model:notes="item.notes"
          :knownFilterMap="knownFilterMap"
          :gearSetups="gearSetups"
          :photo="item.photo"
          @update:displayName="changed"
          @update:dsoIds="changed"
          @update:pointsOfInterest="changed"
          @update:integrations="changed"
          @update:observationDate="changed"
          @update:captureDetails="changed"
          @update:notes="changed"
        />
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { BatchItem, BatchPlacedBy, SolverType } from '../../batch-types';
import type { SolverAvailability, GearSetupData } from '../../api';
import { reuseAstrometrySubmission } from '../../api';
import { t } from '../../i18n';
import { vPiece } from '../../piece';
import { useCanvasStore } from '../../stores/canvas';
import { searchUnified } from '@myastrosky/core/search';
import { isSolveHintComplete, typeTarget } from '@myastrosky/core/solve-hint';
import { stripExtension, getFileDimensions } from '../../file-utils';
import { showToast, showErrorToast } from '../../toast';
import {
  SOLVER_NAMES,
  clearWcsSolution,
  isItemPlaced,
  isOnlineGoing,
  isReadyToSolve,
  isSolvable,
  isSolverAvailable,
  localSolvers,
  markChanged,
} from '../../batch-utils';
import { applyWcsResultToItem } from '../../batch-wcs';
import { photoSkyModel } from '@myastrosky/core/photo-placement';
import { noSolutionMessage, readWcsFileForPhoto } from '../../wcs-load-flow';
import { showFitsHeaders } from '../../wcs-dialogs';
import { RAW_COMPANION_ACCEPT } from '@myastrosky/core/photo-formats';
import BatchSolveStatus from './BatchSolveStatus.vue';
import MetadataEditorPanel from './MetadataEditorPanel.vue';
import trashSvg from '../../icons/trash.svg?raw';
import imageSvg from '../../icons/image.svg?raw';
import targetSvg from '../../icons/target.svg?raw';
import monitorSvg from '../../icons/monitor.svg?raw';
import cloudSvg from '../../icons/cloud.svg?raw';

const props = defineProps<{
  item: BatchItem;
  solverAvailability: SolverAvailability;
  knownFilterMap: Map<string, string>;
  gearSetups: GearSetupData[];
}>();

const emit = defineEmits<{
  remove: [];
  /** Solve this photo now, with the solver chosen for it. */
  solve: [];
  /** Fetch the result of the solve astrometry.net goes on with. */
  fetch: [];
  cancel: [];
}>();

const canvasStore = useCanvasStore();
const rootEl = ref<HTMLElement | null>(null);

const displayName = computed(() => props.item.customName || stripExtension(props.item.file.name));

/** A field changed: a saved photo is "À réenregistrer". */
function changed() {
  markChanged(props.item);
}

// ─── Which rows can act ───────────────────────────────────────────────────────
const busy = computed(
  () =>
    ['solving', 'waiting', 'converting'].includes(props.item.status) ||
    props.item.saveState === 'saving',
);
const placed = computed(() => isItemPlaced(props.item));
/** Every method is locked while the photo is busy, and the others once it is placed. */
const anyOff = computed(() => busy.value || placed.value);
const offFor = (_m: BatchPlacedBy) => anyOff.value;
const isDone = (m: BatchPlacedBy) => placed.value && props.item.placedBy === m;
const doneMark = (m: BatchPlacedBy) => (isDone(m) ? '✓ ' : '');
const methodClass = (m: BatchPlacedBy) => (isDone(m) ? 'bw-method--done' : 'bw-method');
const titleClass = (m: BatchPlacedBy) =>
  isDone(m) ? 'text-base text-[var(--status-success-text)]' : 'text-base text-primary';

/** astrometry.net goes on with it: the photo is not sent again, its result is fetched. */
const onlineGoing = computed(() => isOnlineGoing(props.item));
const reuseOff = computed(() => anyOff.value || !props.solverAvailability.astrometry);
const canFetch = computed(
  () =>
    onlineGoing.value && !!props.item.online?.submissionId && props.solverAvailability.astrometry,
);

/** Why this solver cannot be chosen, or what it still needs; empty when it can start. */
function reasonFor(solver: SolverType): string {
  if (!isSolverAvailable(solver, props.solverAvailability)) {
    return solver === 'astrometry' ? t('modal.solverNoApiKey') : t('batch.noStarFile');
  }
  if (anyOff.value) return '';
  if (solver === 'astrometry') return onlineGoing.value ? t('batch.onlineRunning') : '';
  return solver === 'seiza' && !isSolveHintComplete(props.item.hint) ? t('batch.hintNeeded') : '';
}

/** The rows of "Résoudre avec": the solvers of this computer, then astrometry.net. */
const solvers = computed(() =>
  [...localSolvers(props.solverAvailability), 'astrometry' as const].map((solver) => {
    const online = solver === 'astrometry';
    const chosen = props.item.solver === solver;
    return {
      solver,
      online,
      chosen,
      done: chosen && isDone(online ? 'online' : 'local'),
      off:
        anyOff.value ||
        !isSolverAvailable(solver, props.solverAvailability) ||
        (online && onlineGoing.value),
      reason: reasonFor(solver),
    };
  }),
);
const canSolve = computed(
  () =>
    !anyOff.value && isSolvable(props.item) && isReadyToSolve(props.item, props.solverAvailability),
);

// A saved photo whose placement is stored shows one line instead of the methods.
const showsPlacedLine = computed(
  () => placed.value && props.item.saveState !== 'new' && props.item.placementSaved,
);
const placedLine = computed(() => {
  const item = props.item;
  switch (item.placedBy) {
    case 'file':
      return `✓ ${t('batch.placedByFile', { file: item.wcsFileName ?? item.rawName ?? item.file.name })}`;
    case 'reuse':
      return `✓ ${t('batch.placedByReuse')}`;
    case 'hand':
      return t('mobile.gallery.placedByHand');
    case 'stars':
      return t('mobile.gallery.placedByStars', {
        n: String(item.solveCorrespondences?.length ?? 3),
      });
    case 'online':
      return `✓ ${t('batch.placedBySolver', { solver: SOLVER_NAMES.astrometry })}`;
    default:
      return item.solver
        ? `✓ ${t('batch.placedBySolver', { solver: SOLVER_NAMES[item.solver] })}`
        : t('mobile.gallery.placedSolved');
  }
});

const canRemove = computed(() => props.item.saveState === 'new' && !busy.value);

/** "Retirer le placement": back to "À résoudre". */
function removePlacement() {
  clearWcsSolution(props.item);
  wcsError.value = '';
  if (wcsInputEl.value) wcsInputEl.value.value = '';
}

/** A placement was found by one of this panel's methods. */
function placedBy(by: BatchPlacedBy) {
  props.item.placedBy = by;
  props.item.status = 'success';
  props.item.error = '';
  // Its file's missing solution is no longer worth saying.
  props.item.wcsNotice = '';
  props.item.diagnostics = undefined;
  markChanged(props.item, { placement: true });
}

// ─── An already solved file ───────────────────────────────────────────────────
const wcsInputEl = ref<HTMLInputElement | null>(null);
const wcsLoading = ref(false);
const wcsError = ref('');

function triggerWcsFile() {
  if (!wcsInputEl.value) return;
  wcsInputEl.value.value = '';
  wcsInputEl.value.click();
}

async function handleWcsFile(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  wcsLoading.value = true;
  wcsError.value = '';
  try {
    const item = props.item;
    const { width, height } = await getFileDimensions(item.file);
    const skyModel =
      width && height && (item.solveCorrespondences?.length || item.manualPlacement)
        ? photoSkyModel({
            width,
            height,
            correspondences: item.solveCorrespondences ?? [],
            manualPlacement: item.manualPlacement ?? undefined,
          })
        : null;
    const outcome = await readWcsFileForPhoto(f, {
      width,
      height,
      dsoIds: item.dsoIds,
      skyModel,
      gearSetupId: item.gearSetupId,
    });
    if (outcome.kind === 'error') {
      wcsError.value = outcome.message;
      return;
    }
    if (outcome.kind === 'cancelled') return;
    const applied = applyWcsResultToItem(
      item,
      outcome.result,
      width,
      height,
      outcome.suggestedSetup?.id ?? null,
    );
    markChanged(item);
    if (applied.applied) {
      item.wcsNotice = '';
      item.wcsFileName = f.name;
      placedBy('file');
    } else {
      // No plate solution: the capture data was taken, the photo still has to be placed.
      item.wcsNotice = noSolutionMessage(f.name);
    }
  } catch (err: any) {
    wcsError.value = t('modal.wcsParseError', {
      filename: f.name,
      detail: err?.message || 'unknown error',
    });
  } finally {
    wcsLoading.value = false;
  }
}

// ─── Re-use a solution of the account ─────────────────────────────────────────
const reuseLoading = ref(false);

async function handleReuse() {
  reuseLoading.value = true;
  try {
    const choice = await canvasStore.overlay!.showSubmissionSelectionDialog({ allowUpload: false });
    if (choice.action !== 'reuse' || !choice.jobId) return;
    const result = await reuseAstrometrySubmission(props.item.file, choice.jobId);
    if (result.success && result.correspondences && result.correspondences.length >= 1) {
      props.item.wcsResult = result;
      props.item.solveCorrespondences = result.correspondences;
      props.item.manualPlacement = null;
      props.item.dsoIds = [...new Set([...props.item.dsoIds, ...(result.dsoIds ?? [])])];
      props.item.online = null;
      placedBy('reuse');
    } else {
      showToast({ message: result.error || t('modal.reuseFailed'), type: 'error', duration: 3000 });
    }
  } catch (err: any) {
    showErrorToast(err, 'modal.reuseFailed', { category: 'batch_reuse_failed' });
  } finally {
    reuseLoading.value = false;
  }
}

// ─── Identify 3 stars / place by hand ─────────────────────────────────────────
const manualBusy = ref(false);
const hostBackdrop = () => rootEl.value?.closest<HTMLElement>('.modal-backdrop') ?? null;

async function openStars() {
  manualBusy.value = true;
  try {
    const result = await canvasStore.overlay!.openManualIdentifyModal(props.item.file, {
      initialMeta: {
        originalName: props.item.customName || undefined,
        dsoIds: props.item.dsoIds,
        labels: props.item.labels,
        pointsOfInterest: props.item.pointsOfInterest,
        integrations: props.item.integrations,
        observationDate: props.item.observationDate || null,
        notes: props.item.notes,
      },
      hostBackdrop: hostBackdrop(),
      starsOnly: true,
    });
    if (result.action === 'validate') {
      props.item.solveCorrespondences = result.correspondences;
      props.item.manualPlacement = null;
      props.item.wcsResult = null;
      placedBy('stars');
    }
  } finally {
    manualBusy.value = false;
  }
}

async function openHand() {
  manualBusy.value = true;
  try {
    const placement = await canvasStore.overlay!.openManualPlacement(
      props.item.file,
      hostBackdrop(),
    );
    if (placement) {
      props.item.solveCorrespondences = placement.correspondences;
      props.item.manualPlacement = placement.placement;
      props.item.wcsResult = null;
      if (props.item.dsoIds.length === 0) props.item.dsoIds = placement.dsoIds;
      placedBy('hand');
    }
  } finally {
    manualBusy.value = false;
  }
}

// ─── The hint both solvers use ────────────────────────────────────────────────
const hintResults = ref<{ label: string; ra: number; dec: number }[]>([]);
const showHintDropdown = ref(false);
let hintDebounce: ReturnType<typeof setTimeout> | null = null;

function onHintInput(e: Event) {
  typeTarget(props.item.hint, (e.target as HTMLInputElement).value);
  if (hintDebounce) clearTimeout(hintDebounce);
  const q = props.item.hint.targetText.trim();
  if (q.length < 2) {
    showHintDropdown.value = false;
    return;
  }
  hintDebounce = setTimeout(async () => {
    try {
      const results = await searchUnified(q, 5);
      hintResults.value = results;
      showHintDropdown.value = results.length > 0;
    } catch {
      showHintDropdown.value = false;
    }
  }, 400);
}

function selectHint(r: { label: string; ra: number; dec: number }) {
  props.item.hint.target = { ra: r.ra, dec: r.dec };
  props.item.hint.targetText = r.label;
  showHintDropdown.value = false;
}

function selectFirstHintResult() {
  if (hintResults.value.length > 0) selectHint(hintResults.value[0]);
}
</script>
