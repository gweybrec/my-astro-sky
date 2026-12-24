<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { IonPage, IonContent, IonList, onIonViewWillEnter } from '@ionic/vue';
import { getLang, t } from '@myastrosky/core/i18n/index';
import { formatAlt } from '@myastrosky/core/format-utils';
import { fracToClock } from '@myastrosky/core/observation-windows';
import type { PlanSortKey } from '@myastrosky/core/domain/plans';
import { formatClock24, todayISO } from '@myastrosky/core/targets/format';
import {
  customLocationLabelOr,
  formatPlanDate,
  isPlanOverdue,
  resolvePlanNight,
  tonightISO,
  type PlanTargetInfo,
} from '@myastrosky/core/targets/plan';
import { timetableLane } from '@myastrosky/core/targets/timetable';
import { buildPlanPdfTargets } from '@myastrosky/core/targets/plan-pdf';
import { fovDeg } from '@myastrosky/core/gear-presets';
import { presetForSetupId, resolveSetupById } from '@myastrosky/core/targets/plan-setup';
import {
  deletePlanAPI,
  renamePlanAPI,
  type Plan,
  type PlanMosaic,
} from '@myastrosky/app-state/api';
import type { DSO } from '@myastrosky/core/types';
import { usePlansStore } from '@myastrosky/app-state/stores/plans';
import { useFovFramesStore } from '@myastrosky/app-state/stores/fov-frames';
import { useLivePlanStore } from '@myastrosky/app-state/stores/live-plan';
import { useObservatoriesStore } from '@myastrosky/app-state/stores/observatories';
import { catalogsReady } from '../catalogs';
import { filterColor } from '../filter-color';
import { useConfirm } from '../composables/useConfirm';
import { useErrorToast } from '../composables/useErrorToast';
import { loadGearLists, planLookups } from '../composables/usePlans';
import { withSkyMap } from '../sky-map-setup';
import { saveFile } from '../platform-device';
import { reloadTargetsPrefs, targetsPrefs } from '../composables/useTargets';
import { usePlanOnMap } from '../composables/usePlanOnMap';
import { startLivePlan } from '../composables/useLivePlan';
import PlanLiveCard from './plans/PlanLiveCard.vue';
import PlanLiveAlerts from './plans/PlanLiveAlerts.vue';
import AppIcon from '../components/AppIcon.vue';
import PhoneTopBar from '../components/PhoneTopBar.vue';
import PhoneBackButton from '../components/PhoneBackButton.vue';
import PhoneIconButton from '../components/PhoneIconButton.vue';
import PhoneLane from '../components/PhoneLane.vue';
import PhoneLaneHours from '../components/PhoneLaneHours.vue';
import PhoneSheet from '../components/PhoneSheet.vue';
import PlanSetupField from './plans/PlanSetupField.vue';
import PlanObservatoryField from './plans/PlanObservatoryField.vue';
import PhoneRow from '../components/PhoneRow.vue';
import PhoneBadge from '../components/PhoneBadge.vue';
import PhoneButton from '../components/PhoneButton.vue';
import PhoneDateSheet from '../components/PhoneDateSheet.vue';
import PhoneFab from '../components/PhoneFab.vue';
import PhoneRadioSheet from '../components/PhoneRadioSheet.vue';
import PlanActionsSheet from './plans/PlanActionsSheet.vue';
import PlanRenameSheet from './plans/PlanRenameSheet.vue';
import moreIcon from '../icons/more-vertical.svg?raw';
import sortIcon from '../icons/arrow-up-down.svg?raw';
import caretIcon from '../icons/chevron-down.svg?raw';
import telescopeIcon from '@icons/telescope.svg?raw';
import { vPiece } from '../piece';

// The boards "Détail du plan", "Plan, actions" and "Plan, confirmer la suppression": the night of the plan, then its
// plan's equipment (a field: choosing another may ask about its mosaics, board "Ciel, changer d'équipement"), then its
// targets in the plan's sort as a timetable: each on its lane, its altitude over the same hours with its observation
// windows under the curve, and its highest altitude at the right (a plain list when no location is known). A tap opens
// the target. The alerts are behind one row. The button beside the
// actions chooses the sort (the desktop's sorts; as there, no order by hand): the list is sorted again when this page
// is entered, after a target's windows were changed on its page. The actions rename the plan, export it as a PDF (the desktop's, through the share sheet) and delete it; "Afficher sur la carte" opens the map in a mode of its own on the plan's frames (the
// desktop selects the plan's frames and opens its frame manager), its back arrow returning here. The plus opens the Cibles list for this plan (boards "Plan, ajouter une cible"), as the
// desktop's "Trouver des cibles" of a plan; the targets added there show when this page is entered again. A mosaic is
// an item of the plan like a target (its name · Mosaïque): sorted with
// them, a tap opens its page (board "Plan, détail d'une mosaïque").
// The night is a field above the equipment (the calendar sheet, as the Targets' night). When it has passed and
// the plan is still current (board "Plan, détail, date passée"), a warning row offers to archive the plan or to move
// it to tonight. An archived plan takes no new target and is not shown on the map, as on the desktop.
const route = useRoute();
const router = useRouter();
const store = usePlansStore();
const fov = useFovFramesStore();
const { confirm } = useConfirm();
const { showError, showNotice } = useErrorToast();
const { showPlan } = usePlanOnMap();
const live = useLivePlanStore();

const planId = computed(() => String(route.params.id));
const plan = computed<Plan | undefined>(() => store.plans.find((p) => p.id === planId.value));
const actionsOpen = ref(false);
const renameOpen = ref(false);
const sortOpen = ref(false);

const nightOpen = ref(false);
/** The plan's own night, else the Targets' one (the night the plan is shown for). */
const nightISO = computed(() => plan.value?.nightOf ?? targetsPrefs.lastDateISO ?? todayISO());
const nightLabel = computed(() =>
  nightISO.value === todayISO()
    ? t('mobile.targets.tonight')
    : formatPlanDate(nightISO.value, getLang()),
);
// Tonight's plan can be started (board "Plan, détail, ce soir"); once started, the live card and the alerts lead the
// page, the night and the equipment are locked (a tap says why) and the target being imaged is lit (board "Plan, en direct").
const isLive = computed(() => live.state?.planId === planId.value);
const canStart = computed(() => !!plan.value && !isLive.value && live.canStart(plan.value));
const currentId = computed(() =>
  isLive.value && live.status.kind === 'active' ? live.status.current.itemId : null,
);

function start() {
  const other = live.plan;
  if (live.isLive && other) {
    void showNotice(t('live.otherLive', { name: other.name }));
    return;
  }
  void startLivePlan(planId.value).catch((error) => void showError(error));
}

function openNight() {
  if (isLive.value) void showNotice(t('live.locked'));
  else nightOpen.value = true;
}

const overdue = computed(() => !!plan.value && isPlanOverdue(plan.value));

function setNight(dateISO: string) {
  const p = plan.value;
  if (!p) return;
  void store.updatePlanSettings(p.id, dateISO, p.setupId, p.lat, p.lon);
}

/** Archive or unarchive the plan; an archived plan's frames leave the map. */
function setArchived(archived: boolean) {
  const p = plan.value;
  if (!p) return;
  actionsOpen.value = false;
  store.setPlanArchived(p.id, archived);
  const sel = fov.selection;
  if (archived && sel.kind === 'plan' && sel.planId === p.id) fov.setSelection({ kind: 'free' });
}

const night = computed(() =>
  plan.value ? resolvePlanNight(plan.value, targetsPrefs, planLookups) : null,
);

/** The plan's own observatory (it has a goto page), when it still exists. */
const observatories = useObservatoriesStore();
const observatory = computed(() =>
  plan.value?.observatoryId ? observatories.byId.get(plan.value.observatoryId) : undefined,
);
const alertsOpen = ref(false);
/** The alert that is on, or how many are. */
const alertsValue = computed(() => {
  const o = live.state?.options ?? live.lastOptions;
  const on = [
    ...(o.remindBeforeEnd ? [t('live.remind')] : []),
    ...(o.meridianFlip ? [t('live.meridian')] : []),
  ];
  return on.length === 1 ? on[0] : String(on.length);
});

/** The plan's items (targets and mosaics) in its sort when a location is known, else as stored. */
const rows = computed(() => {
  const p = plan.value;
  if (!p) return [];
  const items: { id: string; name: string; mosaic?: PlanMosaic; info?: PlanTargetInfo }[] = [];
  const mosaicOf = (id: string | undefined) => p.mosaics.find((m) => m.id === id);
  const label = (dso: DSO) => dso.displayName || dso.catalogs[0] || dso.id;
  if (night.value) {
    for (const info of night.value.infos) {
      items.push({
        id: info.entryId,
        name: label(info.dso),
        mosaic: mosaicOf(info.mosaicId),
        info,
      });
    }
  } else {
    for (const e of p.entries) {
      const dso = e.mosaicId || !e.dsoId ? undefined : planLookups.getDsoById(e.dsoId);
      if (dso) items.push({ id: e.id, name: label(dso) });
    }
    for (const m of p.mosaics) {
      const dso = m.dsoId ? planLookups.getDsoById(m.dsoId) : undefined;
      const name =
        m.name ??
        (dso
          ? label(dso)
          : customLocationLabelOr(m.centerRa, m.centerDec, t('fovOverlay.customLocation')));
      items.push({ id: m.id, name, mosaic: m });
    }
  }
  const win = night.value?.win;
  /** From the start of the first window to the end of the last, on the night's clock (empty without one). */
  const windowsRange = (windows: readonly { startFrac: number; endFrac: number }[]) => {
    if (!windows.length || !win) return '';
    const start = Math.min(...windows.map((w) => w.startFrac));
    const end = Math.max(...windows.map((w) => w.endFrac));
    return `${fracToClock(start, win)} – ${fracToClock(end, win)}`;
  };
  return items.map(({ id, name, mosaic, info }) => {
    const windows = mosaic
      ? (mosaic.observationWindows ?? [])
      : (p.entries.find((e) => e.id === id)?.observationWindows ?? []);
    // Windows but no night to put them on (no location): no range, and no "no window" either.
    const when = windows.length ? windowsRange(windows) : t('mobile.plans.noObsWindow');
    const tiles = mosaic
      ? `${p.entries.filter((e) => e.mosaicId === mosaic.id).length} ${t('fovOverlay.mosaicPanels')}`
      : '';
    return {
      id,
      title: mosaic ? `${name} · ${t('targets.plan.mosaicLabel')}` : name,
      sub: [when, tiles].filter(Boolean).join(' · '),
      /** Its altitude when highest, and when that is. */
      highest: info ? `${formatAlt(info.maxAltDeg)} · ${formatClock24(info.bestTimeUtc)}` : '',
      lane:
        info && win
          ? timetableLane(info.curve, win, windows, (w) => w.color || filterColor(w.filter))
          : null,
      mosaic,
    };
  });
});

function openRow(id: string) {
  const mosaic = rows.value.find((r) => r.id === id)?.mosaic;
  if (mosaic) void router.push(`/plans/${planId.value}/mosaics/${mosaic.id}`);
  else void router.push(`/plans/${planId.value}/${id}`);
}

async function load() {
  try {
    reloadTargetsPrefs();
    await catalogsReady();
    await store.load();
  } catch (error) {
    void showError(error);
  }
}
void load();
onIonViewWillEnter(load);

/** The desktop's sorts of a plan's targets, the most used first: the phone's list does not show them all at once. */
const SORT_LABELS: Record<PlanSortKey, string> = {
  window: 'targets.sort.window',
  transit: 'targets.sort.transit',
  altitude: 'targets.sort.altitude',
  rating: 'targets.sort.rating',
  size: 'targets.sort.size',
  name: 'targets.sort.name',
  magnitude: 'targets.sort.magnitude',
  difficulty: 'targets.sort.difficulty',
};
const sortOptions = computed(() =>
  (Object.keys(SORT_LABELS) as PlanSortKey[]).map((key) => ({
    value: key,
    label: t(SORT_LABELS[key]),
  })),
);
const sortKey = computed<PlanSortKey>({
  get: () => plan.value?.sortBy ?? 'transit',
  set: (key) => {
    if (plan.value) store.setPlanSort(plan.value.id, key);
  },
});

// The map's mode "voir un plan": the plan's frames shown, with the frames' sheet on them.
async function showOnMap() {
  const p = plan.value;
  if (!p) return;
  actionsOpen.value = false;
  await showPlan(p);
}

// The desktop's PDF of a plan: its targets and mosaics in the plan's order, the sky views drawn with the Ciel map; the
// file goes to the share sheet.
async function exportPdf() {
  const p = plan.value;
  const n = night.value;
  actionsOpen.value = false;
  if (!p) return;
  if (!n || n.infos.length === 0) {
    void showNotice(t('targets.plan.empty'));
    return;
  }
  void showNotice(t('settings.exportView.rendering'));
  try {
    const setupId = p.setupId ?? targetsPrefs.setupId ?? null;
    if (setupId && !fov.specs.has(setupId)) await fov.loadSpecs();
    const spec = setupId ? fov.specs.get(setupId) : undefined;
    const gear = setupId ? await loadGearLists() : null;
    const preset = gear ? presetForSetupId(setupId, gear) : null;
    const { renderPlanPdf } = await import('@myastrosky/render/plan-pdf');
    const options = {
      planName: p.name,
      targets: buildPlanPdfTargets(p, n, preset ? fovDeg(preset) : null),
      showCardinal: targetsPrefs.showCardinal !== false,
      fovSpecs: spec ? [{ label: spec.label, wDeg: spec.wDeg, hDeg: spec.hDeg }] : [],
      header: {
        nightOf: p.nightOf,
        latDeg: p.lat ?? targetsPrefs.lat ?? null,
        lonDeg: p.lon ?? targetsPrefs.lon ?? null,
      },
      setup: gear && setupId ? resolveSetupById(setupId, gear) : null,
    };
    const blob = await withSkyMap((map) => renderPlanPdf(map, options));
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    await saveFile(`myastrosky-plan-${ts}.pdf`, blob);
  } catch (error) {
    void showError(error);
  }
}

function openRename() {
  actionsOpen.value = false;
  renameOpen.value = true;
}

async function rename(name: string) {
  try {
    await renamePlanAPI(planId.value, name);
    await store.load();
  } catch (error) {
    void showError(error);
  }
}

async function remove() {
  const p = plan.value;
  if (!p) return;
  actionsOpen.value = false;
  const sure = await confirm({
    title: t('targets.plan.delete'),
    message: t('targets.plan.confirmDelete', { name: p.name }),
    confirmLabel: t('targets.plan.delete'),
    destructive: true,
  });
  if (!sure) return;
  try {
    await deletePlanAPI(p.id);
    // The list reads the plans again when it is entered; leaving first keeps this page from drawing a plan that is gone.
    if (window.history.state?.back) router.back();
    else await router.replace('/tabs/plans');
  } catch (error) {
    void showError(error);
  }
}
</script>

<template>
  <IonPage>
    <PhoneTopBar>
      <PhoneBackButton fallback="/tabs/plans" />
      <h1
        v-piece="'topbar-title'"
        :data-record="plan?.id"
        class="mob-topbar-title mob-topbar-title--grow m-title"
      >
        {{ plan?.name }}
      </h1>
      <PhoneIconButton :label="t('targets.sort.label')" @click="sortOpen = true"
        ><AppIcon :svg="sortIcon"
      /></PhoneIconButton>
      <PhoneIconButton :label="t('mobile.plans.actions')" @click="actionsOpen = true"
        ><AppIcon :svg="moreIcon"
      /></PhoneIconButton>
    </PhoneTopBar>
    <IonContent :scroll-y="false">
      <div v-if="plan" class="mob-scroll mob-page mob-page-fill mob-page-column mob-page-safe">
        <template v-if="isLive">
          <PlanLiveCard />
        </template>
        <!-- The night, the observatory and the setup, grouped in one box. -->
        <div class="mob-plan-box">
          <div class="mob-form-row">
            <PhoneButton
              variant="field"
              block
              text-style="body"
              :unavailable="isLive"
              :aria-label="
                t('mobile.targets.fieldAria', {
                  name: t('mobile.targets.fieldNight'),
                  value: nightLabel.toLowerCase(),
                })
              "
              @click="openNight"
            >
              <span class="mob-btn-key">{{ t('mobile.targets.fieldNight') }}</span>
              <span class="mob-btn-value">{{ nightLabel }}</span>
              <span class="mob-btn-caret" aria-hidden="true"><AppIcon :svg="caretIcon" /></span>
            </PhoneButton>
          </div>
          <PlanObservatoryField :plan="plan" :locked="isLive" />
          <PlanSetupField
            :plan="plan"
            bare
            :locked="isLive"
            @new-setup="router.push('/settings/setups/new')"
          />
        </div>
        <div class="mob-form-row mob-pill-row">
          <PhoneButton
            pill
            :disabled="!observatory"
            @click="router.push(`/settings/observatories/${observatory?.id}/goto`)"
          >
            <AppIcon :svg="telescopeIcon" />{{ t('observatory.goto') }}
          </PhoneButton>
          <PhoneButton v-if="canStart" pill variant="confirm" @click="start">{{
            t('live.start')
          }}</PhoneButton>
        </div>
        <IonList v-if="overdue" class="mob-list" lines="none" style="margin-bottom: var(--space-4)">
          <PhoneRow
            data-key="targets.plan.datePassedHint"
            :subs="[t('targets.plan.datePassedHint')]"
          >
            <template #badges>
              <PhoneBadge kind="warn">{{ t('targets.plan.datePassed') }}</PhoneBadge>
            </template>
            <template #actions>
              <PhoneButton @click="setArchived(true)">{{
                t('targets.plan.archiveShort')
              }}</PhoneButton>
              <PhoneButton @click="setNight(tonightISO())">{{
                t('targets.plan.moveToTonight')
              }}</PhoneButton>
            </template>
          </PhoneRow>
        </IonList>
        <IonList v-if="isLive || canStart" class="mob-list" lines="none">
          <PhoneRow
            data-key="live.alerts"
            :title="t('live.alerts')"
            :value="alertsValue"
            button
            chevron
            @click="alertsOpen = true"
          />
        </IonList>
        <IonList class="mob-list" lines="none">
          <PhoneLaneHours v-if="night && rows.length" :win="night.win" />
          <PhoneRow
            v-for="row in rows"
            :key="row.id"
            :data-record="row.id"
            :title="row.title"
            :subs="row.lane ? [] : [row.sub]"
            :value="row.highest"
            :current="row.id === currentId"
            :class="{ 'mob-lane-row': row.lane }"
            button
            :chevron="!row.lane"
            @click="openRow(row.id)"
          >
            <template v-if="row.lane" #below
              ><PhoneLane :lane="row.lane" :label="row.sub"
            /></template>
          </PhoneRow>
        </IonList>
      </div>
      <PhoneFab
        v-if="plan && !plan.archived"
        :label="t('mobile.plans.addTarget')"
        flush
        @click="router.push(`/plans/${planId}/targets`)"
      />
    </IonContent>
    <PlanActionsSheet
      v-if="plan"
      v-model:open="actionsOpen"
      :data-record="plan.id"
      :name="plan.name"
      :archived="plan.archived"
      @show-on-map="showOnMap"
      @rename="openRename"
      @export-pdf="exportPdf"
      @archive="setArchived(!plan.archived)"
      @delete="remove"
    />
    <PhoneSheet v-model:open="alertsOpen" :title="t('live.alerts')"><PlanLiveAlerts /></PhoneSheet>
    <PlanRenameSheet v-if="plan" v-model:open="renameOpen" :name="plan.name" @rename="rename" />
    <PhoneDateSheet
      v-model:open="nightOpen"
      :value="nightISO"
      :title="t('mobile.targets.fieldNight')"
      @pick="setNight"
    />
    <PhoneRadioSheet
      v-model:open="sortOpen"
      v-model:value="sortKey"
      :title="t('targets.sort.label')"
      :options="sortOptions"
    />
  </IonPage>
</template>
