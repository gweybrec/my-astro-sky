import { installVueErrorHandler } from './vue-error-handler';
/**
 * Targets view — "Propose targets for tonight" feature.
 * A full-screen panel with gear/location/date inputs and a ranked result grid.
 */

import { t, getLang } from './i18n';
import { DSO_CATALOGS_ALL } from './dso-catalog';
import { getConstellationInfos, customLocationLabel, formatMultiplicity } from './star-catalog';
import {
  getTelescopes,
  getCameras,
  getAccessories,
  buildGearPreset,
  resolveSetupCamera,
  invalidateGearCache,
  telescopeLabel,
  cameraLabel,
  accessoryLabel,
  getFilters,
  getVisibleFilters,
  getVisibleFilterEntries,
  getHiddenGearIds,
  setHiddenGearIds,
  visibleGear,
  filterLabel,
  catalogFilterColor,
} from '@myastrosky/core/gear-catalog';
import { sortCustomFirst } from '@myastrosky/core/gear-sort';
import {
  CUSTOM_GEAR_FIELDS,
  buildCustomGearData,
  gearFieldHint,
} from '@myastrosky/core/gear-custom-fields';
import { chooseTelescope } from '@myastrosky/core/setup-gear';
import type {
  TelescopeData,
  CameraData,
  AccessoryData,
  CustomGearType,
} from '@myastrosky/core/gear-catalog';
import {
  formatGearFovLabel,
  fovDeg,
  formatFov,
  computeFovTargetScale,
} from '@myastrosky/core/gear-presets';
import { getHemisphere } from '@myastrosky/core/projection';
import { escapeHtml } from '@myastrosky/core/html';
import { withObservatoryPlace } from '@myastrosky/core/observatory-site';
import { buildSetupInfoRows } from '@myastrosky/core/setup-info';
import type { ObserverLocation } from '@myastrosky/core/target-recommender';
import { formatPaDeg } from '@myastrosky/core/frame-orientation';
import { formatRA, formatDec, formatAlt, cardinalLetter } from '@myastrosky/core/format-utils';
import { attachAnchoredPanel } from './popup-utils';
import type { GearPreset } from '@myastrosky/core/gear-presets';
import { recommendRecipe } from '@myastrosky/core/imaging-recipe';
import {
  createCustomGear,
  deleteCustomGear,
  getPhotos,
  getGearSetups,
  type GearSetupData,
  type Plan,
  type PlanMosaic,
  type PlanSortKey,
} from './api';
import { requestSetupSwitch } from './setup-switch';
import { markPiece } from './piece';
import { showKeyValueTooltip, showTextTooltip, showCustomTooltip } from './tooltip-utils';
import { showToast, showErrorToast } from './toast';
import type { SkyMap } from '@myastrosky/render/sky-map';
import type { TargetSuggestion } from '@myastrosky/core/target-recommender';
import type { DSO } from '@myastrosky/core/types';
import { createTargetsChip, createFilterBadge, buildIntegrationFilterField } from './chip-utils';
import {
  newObservationWindow,
  windowDurationMs,
  framesInWindow,
  windowTimeOptions,
  parseFrameSeconds,
  snapStepFrac,
  formatWindowDuration,
  fracToClock,
  clockToFrac,
  resolveWindowColor,
  toBandFill,
  cssColorToHex,
  MIN_WINDOW_FRAC,
  OBS_WINDOW_FILTERS,
} from '@myastrosky/core/observation-windows';
import type { ObservationWindow } from './api';
import moreSvg from './icons/more-horizontal.svg?raw';
import exportSvg from './icons/export.svg?raw';
import trashSvg from './icons/trash.svg?raw';
import archiveSvg from './icons/archive.svg?raw';
import unarchiveSvg from './icons/unarchive.svg?raw';
import penSvg from './icons/pen.svg?raw';
import moonSvg from './icons/moon.svg?raw';
import mapPinSvg from './icons/map-pin.svg?raw';
import listPlusSvg from './icons/list-plus.svg?raw';
import targetSvg from './icons/target.svg?raw';
import trajectorySvg from './icons/trajectory.svg?raw';
import calendarSvg from './icons/calendar.svg?raw';
import { createApp, h, watch, type App } from 'vue';
import DateTimePicker from './components/base/DateTimePicker.vue';
import { buildSetupControls, buildFovFrameSpecs } from './fov-overlay';
import { pinia } from './pinia-instance';
import { usePlansStore } from '@myastrosky/app-state/stores/plans';
import { useFovFramesStore } from '@myastrosky/app-state/stores/fov-frames';
import { useUiStore } from './stores/ui';
import { useHorizonStore } from './stores/horizon';
import { useSkyRegionsStore } from '@myastrosky/app-state/stores/sky-regions';
import { openManageRegionsModal } from './region-overlay';
import { mountObservatorySelect } from './observatory-ui';
import { useObservatoriesStore } from '@myastrosky/app-state/stores/observatories';
import { deleteFrameWithUndo } from './frame-delete';
import { getDSOById } from './dso-catalog';
import {
  maxAltDuringWindow,
  sampleAltCurve,
  azimuthCrossings,
  thinCrossingsByX,
  isCardinalAz,
  type AltSample,
} from '@myastrosky/core/sky-geometry';
import { outlineFromGrid } from '@myastrosky/core/mosaic';
import { sortPlanTargets, firstWindowFracByEntry } from '@myastrosky/core/plan-sort';
import { buildPlanPdfTargets } from '@myastrosky/core/targets/plan-pdf';
import { downloadBlob } from './file-utils';
import { reportUnknownRendererError } from './error-reporter';
import {
  confirmPlanDelete,
  confirmPlanEntryDelete,
  confirmPlanFinished,
} from './photo-delete-confirm';
import { buildLivePlanPanel, type LivePlanPanel } from './live-plan-panel';
import { useLivePlanStore } from '@myastrosky/app-state/stores/live-plan';
import { createWebLiveAlerts } from '@myastrosky/render/live-alerts-web';
import {
  loadTargetsPrefs as loadPrefs,
  saveTargetsPrefs as savePrefs,
  skyAreaModeOf,
  type SkyAreaMode,
  type SortKey,
  type TargetsPrefs,
} from '@myastrosky/core/targets/prefs';
import { ALL_DSO_TYPES } from '@myastrosky/core/targets/filters';
import {
  formatArcmin,
  formatTime,
  formatHours,
  todayISO,
  snapToObservationTime,
  NIGHT_TIME_OPTIONS,
  formatClock24,
} from '@myastrosky/core/targets/format';
import { buildPageList, sortSuggestions, shuffleArray } from '@myastrosky/core/targets/sorting';
import {
  nightWindow,
  moonSeparationAt,
  moonEventsInWindow,
  getPlanObserverFor,
} from '@myastrosky/core/targets/night';
import {
  buildMoonOverlay,
  computePlanTargets,
  defaultPlanName,
  formatPlanDate,
  isPlanOverdue,
  moonPhaseForWindow,
  moonSeparationRating,
  planItemCount,
  resolvePlanNight,
  scorePlanEntry,
  tonightISO,
  type MoonOverlay,
  type PlanTargetInfo,
} from '@myastrosky/core/targets/plan';
import { altChartScale } from '@myastrosky/core/targets/alt-chart';
import {
  LANE_HEIGHT,
  LANE_WIDTH,
  timetableHours,
  timetableLane,
} from '@myastrosky/core/targets/timetable';
import {
  presetForSetupId,
  resolveSetupById,
  type GearLists,
} from '@myastrosky/core/targets/plan-setup';
import { runTargetRecommendation } from '@myastrosky/core/targets/recommend';
import { outsideLabels } from '@myastrosky/core/targets/outside';

/**
 * Tiny SVG of the Moon for one of the 8 standard phases (index 0 = new …
 * 4 = full … 7 = waning crescent). The illuminated portion is built from a
 * semicircle plus a terminator half-ellipse; waning phases mirror the waxing
 * geometry horizontally. Northern-hemisphere convention (waxing lit on the
 * right). The dark portion is left as the disk outline so it reads as the
 * unlit limb against the chart background.
 */
/**
 * The night field of the search and of each plan: a button showing the night, which opens the app's calendar (the
 * photo sheet's, a day only). The night is replaced by a picked day or "Aujourd'hui", or kept by "Annuler", a click
 * outside or Escape; it can never be removed.
 */
export function buildNightDateField(value: string, onPick: (dateISO: string) => void): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'relative inline-flex';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className =
    'targets-coord-input !min-w-0 !max-w-none !flex-none w-auto inline-flex items-center gap-3 cursor-pointer';
  btn.title = t('gallery.sheet.chooseDate');
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.dataset.test = 'night-field';
  markPiece(btn, { kind: 'button', key: 'targets.date.label' });
  const text = document.createElement('span');
  const icon = document.createElement('span');
  icon.className = 'inline-flex w-[14px] h-[14px] text-dim [&>svg]:w-full [&>svg]:h-full';
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = calendarSvg;
  btn.append(text, icon);
  wrap.appendChild(btn);

  let current = value;
  const show = () => {
    text.textContent = formatPlanDate(current, getLang());
    btn.setAttribute('aria-label', `${t('targets.date.label')} ${text.textContent}`);
  };
  show();

  let popup: { app: App; el: HTMLElement } | null = null;
  const close = () => {
    if (!popup) return;
    popup.app.unmount();
    popup.el.remove();
    popup = null;
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    close();
    btn.focus();
  };
  btn.addEventListener('click', () => {
    if (popup) return close();
    const el = document.createElement('div');
    el.className = 'contents';
    wrap.appendChild(el);
    const app = createApp({
      render: () =>
        h(DateTimePicker, {
          value: current,
          dateOnly: true,
          showToday: true,
          align: 'left',
          onConfirm: (dateISO: string) => {
            close();
            if (dateISO === current) return;
            current = dateISO;
            show();
            onPick(dateISO);
          },
          onCancel: close,
        }),
    });
    installVueErrorHandler(app, 'targets-date-picker');
    app.mount(el);
    popup = { app, el };
    // On a short window the panel scrolls so the whole calendar, its buttons included, is in view.
    el.querySelector('[data-test=date-picker]')?.scrollIntoView?.({ block: 'nearest' });
    btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('keydown', onKey, true);
  });
  return wrap;
}

function moonPhaseIconSvg(phaseIndex: number): string {
  const r = 5,
    c = 6,
    size = 12;
  const f = [0, 0.25, 0.5, 0.75, 1, 0.75, 0.5, 0.25][phaseIndex] ?? 0.5; // illuminated fraction
  const waning = phaseIndex >= 5;
  let lit = '';
  if (f >= 0.999) {
    lit = `<circle cx="${c}" cy="${c}" r="${r}" fill="var(--moon-lit)"/>`;
  } else if (f > 0.001) {
    const b = r * (1 - 2 * f); // terminator x-radius (signed: crescent vs gibbous)
    const innerSweep = b <= 0 ? 1 : 0;
    const d = `M${c},${c - r} A${r},${r} 0 0 1 ${c},${c + r} A${Math.abs(b).toFixed(2)},${r} 0 0 ${innerSweep} ${c},${c - r} Z`;
    lit = `<path d="${d}" fill="var(--moon-lit)"/>`;
  }
  const flip = waning ? ` transform="translate(${size},0) scale(-1,1)"` : '';
  return (
    `<svg width="14" height="14" viewBox="0 0 ${size} ${size}" class="block">` +
    `<circle cx="${c}" cy="${c}" r="${r}" fill="var(--bg-card)" stroke="var(--moon-curve)" stroke-width="0.75"/>` +
    `<g${flip}>${lit}</g></svg>`
  );
}

// ─── DSO type labels ──────────────────────────────────────────────────────────

/** What a line of a plan's timetable shows of its target; `windows` reads its observation windows as they are now. */
interface PlanLineItem {
  title: string;
  sub: string;
  windows: () => readonly ObservationWindow[];
}

/** A lane's drawing, stretched to its box (`plan-lane`). */
function laneSvg(...paths: { d: string; class: string; fill?: string }[]): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${LANE_WIDTH} ${LANE_HEIGHT}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  for (const p of paths) {
    const path = document.createElementNS(ns, 'path');
    for (const [name, value] of Object.entries(p)) path.setAttribute(name, value);
    svg.appendChild(path);
  }
  return svg;
}

function dsoTypeLabel(type: string): string {
  return t(`dso.types.${type}`) || type;
}

// ─── Custom gear modal ────────────────────────────────────────────────────────

export function openAddGearModal(gearType: CustomGearType, onSaved: () => void): void {
  const titleKeys: Record<string, string> = {
    telescope: 'targets.gear.addTelescopeTitle',
    camera: 'targets.gear.addCameraTitle',
    accessory: 'targets.gear.addAccessoryTitle',
    filter: 'targets.gear.addFilterTitle',
  };

  // The shared field list, with its labels and choices in the current language.
  const fields = CUSTOM_GEAR_FIELDS[gearType].map((f) => ({
    ...f,
    label: t(`targets.gear.fields.${f.name}`),
    helpKey: f.name,
    options: f.options?.map((o) => ({ value: o.value, label: t(o.labelKey) })),
  }));

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';

  const modal = document.createElement('div');
  modal.className = 'modal gear-custom-modal';
  markPiece(modal, { kind: 'dialog', key: titleKeys[gearType] });

  const header = document.createElement('div');
  header.className = 'modal-header';
  const titleEl = document.createElement('h2');
  titleEl.textContent = t(titleKeys[gearType]);
  const closeBtn = document.createElement('button');
  closeBtn.className = 'modal-close';
  markPiece(closeBtn, { kind: 'close-button' });
  closeBtn.innerHTML = '&times;';
  closeBtn.addEventListener('click', () => backdrop.remove());
  header.appendChild(titleEl);
  header.appendChild(closeBtn);

  const body = document.createElement('div');
  body.className = 'modal-body gear-custom-modal-body';

  const inputMap = new Map<string, HTMLInputElement | HTMLSelectElement>();

  for (const field of fields) {
    const wrapper = document.createElement('div');
    wrapper.className = 'gear-form-field';
    const fieldKey = `targets.gear.fields.${field.name}`;
    markPiece(wrapper, { kind: 'form-row', key: fieldKey });

    const label = document.createElement('label');
    label.className = 'targets-label gear-form-label';
    const labelText = document.createElement('span');
    labelText.textContent = field.required ? `${field.label} *` : field.label;
    label.appendChild(labelText);
    if (field.helpKey) {
      const helpIcon = document.createElement('span');
      helpIcon.className = 'hints-info-icon';
      markPiece(helpIcon, { kind: 'icon-button', key: fieldKey });
      helpIcon.textContent = 'ℹ';
      const hk = field.helpKey;
      helpIcon.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        showTextTooltip(helpIcon, t(`targets.gear.fields.help.${hk}`));
      });
      label.appendChild(helpIcon);
    }

    let input: HTMLInputElement | HTMLSelectElement;
    if (field.type === 'select' && field.options) {
      const sel = document.createElement('select');
      sel.className = 'targets-select';
      for (const opt of field.options) {
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.label;
        sel.appendChild(o);
      }
      input = sel;
    } else if (field.type === 'color') {
      // Same swatch the POI category editor uses (PoiTypesModal.vue).
      const inp = document.createElement('input');
      inp.type = 'color';
      inp.className = 'w-8 h-8 flex-none cursor-pointer bg-transparent border-none p-0';
      inp.value = field.defaultValue ?? '#2850a0';
      input = inp;
    } else {
      const inp = document.createElement('input');
      const isNum = field.type === 'number';
      inp.type = isNum ? 'number' : 'text';
      inp.className = isNum ? 'targets-coord-input gear-modal-number-input' : 'targets-coord-input';
      if (field.step) inp.step = field.step;
      const hint = gearFieldHint(field);
      if (hint) inp.placeholder = hint;
      input = inp;
    }
    input.id = `custom-gear-${field.key}`;
    markPiece(input, { kind: input.localName === 'select' ? 'select' : 'field', key: fieldKey });
    label.htmlFor = input.id;

    wrapper.appendChild(label);
    wrapper.appendChild(input);
    body.appendChild(wrapper);
    inputMap.set(field.key, input);
  }

  const footer = document.createElement('div');
  footer.className = 'gear-custom-modal-footer';

  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'btn-cancel';
  markPiece(cancelBtn, { kind: 'button', key: 'targets.gear.cancel' });
  cancelBtn.textContent = t('targets.gear.cancel');
  cancelBtn.addEventListener('click', () => backdrop.remove());

  const saveBtn = document.createElement('button');
  saveBtn.className = 'targets-generate-btn';
  markPiece(saveBtn, { kind: 'button', key: 'targets.gear.save' });
  saveBtn.textContent = t('targets.gear.save');
  saveBtn.addEventListener('click', async () => {
    // Validate required fields
    let firstError: HTMLElement | null = null;
    for (const field of fields) {
      if (!field.required) continue;
      const input = inputMap.get(field.key);
      if (!input) continue;
      const val = input.value.trim();
      const wrapper = input.closest('.gear-form-field') as HTMLElement;
      // Remove previous error
      wrapper.querySelector('.gear-required-msg')?.remove();
      (input as HTMLElement).style.border = '';
      if (!val) {
        (input as HTMLElement).style.border = '2px solid #e55';
        const errMsg = document.createElement('span');
        errMsg.className = 'gear-required-msg';
        markPiece(errMsg, { kind: 'helper', key: 'targets.gear.requiredField' });
        errMsg.textContent = t('targets.gear.requiredField');
        wrapper.appendChild(errMsg);
        if (!firstError) firstError = input as HTMLElement;
      }
    }
    if (firstError) {
      firstError.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    const values: Record<string, string> = {};
    for (const field of fields) values[field.key] = inputMap.get(field.key)?.value ?? '';
    const data = buildCustomGearData(gearType, values);

    saveBtn.disabled = true;
    saveBtn.textContent = '…';
    try {
      await createCustomGear(gearType, data);
      invalidateGearCache(gearType);
      backdrop.remove();
      onSaved();
    } catch (err: any) {
      saveBtn.disabled = false;
      saveBtn.textContent = t('targets.gear.save');
      showErrorToast(err, 'serverErrors.INTERNAL_ERROR', { category: 'custom_gear_create_failed' });
    }
  });

  footer.appendChild(cancelBtn);
  footer.appendChild(saveBtn);

  modal.appendChild(header);
  modal.appendChild(body);
  modal.appendChild(footer);
  backdrop.appendChild(modal);
  document.body.appendChild(backdrop);
}

// ─── Manage gear modal ────────────────────────────────────────────────────────

export function openManageGearModal(
  gearType: CustomGearType,
  allGear: Array<{ id: string; label: string }>,
  hiddenIds: Set<string>,
  onClose: (newHiddenIds: Set<string>, deletedIds: Set<string>) => void,
): void {
  const titleKeys: Record<string, string> = {
    telescope: 'targets.gear.manageTelescopeTitle',
    camera: 'targets.gear.manageCameraTitle',
    accessory: 'targets.gear.manageAccessoryTitle',
    filter: 'targets.gear.manageFilterTitle',
  };
  const addKeys: Record<string, string> = {
    telescope: 'targets.gear.addTelescope',
    camera: 'targets.gear.addCamera',
    accessory: 'targets.gear.addAccessory',
    filter: 'targets.gear.addFilter',
  };
  const selectedCountKeys: Record<string, string> = {
    telescope: 'targets.gear.telescopesSelected',
    camera: 'targets.gear.camerasSelected',
    accessory: 'targets.gear.accessoriesSelected',
    filter: 'targets.gear.filtersSelected',
  };

  // Accessories and filters are both optional: a rig may have no reducer, and a
  // user may own no catalogued filter (generic band names still work).
  const requireOne = gearType !== 'accessory' && gearType !== 'filter';
  const currentHidden = new Set(hiddenIds);
  const pendingDeletes = new Map<string, { label: string; dismissFn: () => void }>();

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';

  const modal = document.createElement('div');
  modal.className = 'modal gear-custom-modal';
  markPiece(modal, { kind: 'dialog', key: titleKeys[gearType] });

  // ── Header ──────────────────────────────────────────────────────────────────
  const header = document.createElement('div');
  header.className = 'modal-header';
  const titleEl = document.createElement('h2');
  titleEl.textContent = t(titleKeys[gearType]);
  const closeBtn = document.createElement('button');
  closeBtn.className = 'modal-close';
  markPiece(closeBtn, { kind: 'close-button' });
  closeBtn.innerHTML = '&times;';
  header.appendChild(titleEl);
  header.appendChild(closeBtn);

  // ── Body ─────────────────────────────────────────────────────────────────────
  const body = document.createElement('div');
  body.className = 'modal-body gear-manage-modal-body';

  const countEl = document.createElement('div');
  countEl.className = 'gear-manage-count';
  markPiece(countEl, { kind: 'helper', key: selectedCountKeys[gearType] });

  const list = document.createElement('div');
  list.className = 'gear-manage-list';

  function updateCount(): void {
    const total = allGear.filter((g) => !pendingDeletes.has(g.id)).length;
    const selected = allGear.filter(
      (g) => !currentHidden.has(g.id) && !pendingDeletes.has(g.id),
    ).length;
    const base = t(selectedCountKeys[gearType], {
      selected: String(selected),
      total: String(total),
    });
    if (requireOne && selected === 0) {
      countEl.className = 'gear-manage-count gear-manage-count--error';
      countEl.textContent = `${base}. ${t('targets.gear.atLeastOneRequired')}`;
      closeBtn.disabled = true;
    } else {
      countEl.className = 'gear-manage-count';
      countEl.textContent = base;
      closeBtn.disabled = false;
    }
  }

  function buildRow(gear: { id: string; label: string }): HTMLElement {
    const isCustom = gear.id.startsWith('custom-');

    const row = document.createElement('div');
    row.className = 'gear-manage-row';
    markPiece(row, { kind: 'pick-row', record: gear.id });

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'gear-manage-checkbox';
    checkbox.checked = !currentHidden.has(gear.id);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) {
        currentHidden.delete(gear.id);
      } else {
        currentHidden.add(gear.id);
      }
      updateCount();
    });

    const nameEl = document.createElement('span');
    nameEl.className = 'gear-manage-name';
    nameEl.textContent = gear.label;

    row.appendChild(checkbox);
    row.appendChild(nameEl);

    if (isCustom) {
      const trashBtn = document.createElement('button');
      trashBtn.type = 'button';
      trashBtn.className = 'integration-row-trash';
      markPiece(trashBtn, { kind: 'icon-button', key: 'photos.delete' });
      trashBtn.innerHTML = trashSvg;
      trashBtn.addEventListener('click', () => {
        row.remove();
        currentHidden.delete(gear.id);

        const dismissFn = showToast({
          message: t('targets.gear.deleted', { name: gear.label }),
          type: 'undo',
          actionLabel: t('targets.gear.undo'),
          duration: 5000,
          onAction: () => {
            pendingDeletes.delete(gear.id);
            list.insertBefore(buildRow(gear), list.firstChild);
            updateCount();
          },
          onExpire: () => {
            pendingDeletes.delete(gear.id);
            deleteCustomGear(gear.id)
              .then(() => invalidateGearCache(gearType))
              .catch((err: unknown) => {
                // The row is already gone from the list: say so, it comes back on the next open.
                showErrorToast(err, 'serverErrors.INTERNAL_ERROR', {
                  category: 'custom_gear_delete_failed',
                });
              });
          },
        });

        pendingDeletes.set(gear.id, { label: gear.label, dismissFn });
        updateCount();
      });
      row.appendChild(trashBtn);
    }

    return row;
  }

  for (const gear of allGear) {
    list.appendChild(buildRow(gear));
  }

  body.appendChild(countEl);
  body.appendChild(list);

  // ── Footer ───────────────────────────────────────────────────────────────────
  const footer = document.createElement('div');
  footer.className = 'gear-manage-modal-footer';

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'targets-generate-btn';
  markPiece(addBtn, { kind: 'button', key: addKeys[gearType] });
  addBtn.textContent = t(addKeys[gearType]);
  addBtn.addEventListener('click', () => {
    backdrop.remove();
    openAddGearModal(gearType, () => {
      void manageGearList(gearType).then((gearWithLabels) =>
        openManageGearModal(gearType, gearWithLabels, currentHidden, onClose),
      );
    });
  });

  footer.appendChild(addBtn);

  // ── Close handler ─────────────────────────────────────────────────────────────
  closeBtn.addEventListener('click', () => {
    for (const [id, item] of pendingDeletes) {
      item.dismissFn();
      deleteCustomGear(id)
        .then(() => invalidateGearCache(gearType))
        .catch(() => {});
    }
    backdrop.remove();
    onClose(currentHidden, new Set(pendingDeletes.keys()));
  });

  modal.appendChild(header);
  modal.appendChild(body);
  modal.appendChild(footer);
  backdrop.appendChild(modal);
  document.body.appendChild(backdrop);

  updateCount();
}

/** Every item of one kind, the user's own first, with the name the manage list shows. */
async function manageGearList(type: CustomGearType): Promise<Array<{ id: string; label: string }>> {
  if (type === 'telescope') {
    return sortCustomFirst(await getTelescopes()).map((g) => ({
      id: g.id,
      label: telescopeLabel(g),
    }));
  }
  if (type === 'camera') {
    return sortCustomFirst(await getCameras()).map((g) => ({ id: g.id, label: cameraLabel(g) }));
  }
  if (type === 'accessory') {
    return sortCustomFirst(await getAccessories()).map((g) => ({
      id: g.id,
      label: accessoryLabel(g),
    }));
  }
  return sortCustomFirst(await getFilters()).map((g) => ({ id: g.id, label: filterLabel(g) }));
}

// ─── Gear section helpers (exported for reuse) ───────────────────────────────

export interface GearSectionPrefs {
  telescopeId: string;
  cameraId: string | null;
  accessoryId: string | null;
}

export interface GearSectionCallbacks {
  onPrefsChange: (partial: Partial<GearSectionPrefs>) => void;
  onRebuild: (container: HTMLElement) => void;
}

export function buildGearRow(
  labelKey: string,
  options: { value: string; label: string }[],
  selectedValue: string,
  disabledTooltip?: string,
): { row: HTMLElement; select: HTMLSelectElement } {
  const row = document.createElement('div');
  row.className = 'targets-form-row targets-gear-row';
  markPiece(row, { kind: 'form-row', key: labelKey });

  const lbl = document.createElement('label');
  lbl.className = 'targets-label';
  lbl.textContent = t(labelKey);

  const select = document.createElement('select');
  select.className = 'targets-select';
  markPiece(select, { kind: 'select', key: labelKey });
  select.style.flex = '1';
  if (disabledTooltip) {
    select.disabled = true;
    select.title = disabledTooltip;
  }
  for (const opt of options) {
    const o = document.createElement('option');
    o.value = opt.value;
    o.textContent = opt.label;
    if (opt.value === selectedValue) o.selected = true;
    select.appendChild(o);
  }

  row.appendChild(lbl);
  row.appendChild(select);
  return { row, select };
}

/** The "i" after a label; `labelKey` null when it is part of its line (the search form's setup). */
export function buildInfoButton(labelKey: string | null, onClick: () => void): HTMLSpanElement {
  const btn = document.createElement('span');
  btn.className = 'hints-info-icon';
  if (labelKey) markPiece(btn, { kind: 'icon-button', key: labelKey });
  btn.textContent = 'ℹ';
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return btn;
}

export function buildAddButton(labelKey: string, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'targets-add-gear-btn';
  markPiece(btn, { kind: 'button', key: labelKey });
  btn.textContent = t(labelKey);
  btn.addEventListener('click', onClick);
  return btn;
}

export function buildGearSectionContent(
  container: HTMLElement,
  prefs: GearSectionPrefs,
  callbacks: GearSectionCallbacks,
): void {
  container.innerHTML = `<div class="targets-form-row"><span class="targets-label" style="color:#888">…</span></div>`;

  Promise.all([getTelescopes(), getCameras(), getAccessories(), getFilters()])
    .then(([telescopes, cameras, accessories, filters]) => {
      container.innerHTML = '';

      const fovHintEl = document.createElement('div');
      fovHintEl.className = 'targets-fov-hint';

      const updateFovHint = (
        tel: TelescopeData | undefined,
        cam: CameraData | undefined,
        acc: AccessoryData | null,
      ): void => {
        if (!tel || !cam) {
          fovHintEl.textContent = '';
          fovHintEl.removeAttribute('data-piece');
          return;
        }
        const preset = buildGearPreset(tel, cam, acc);
        markPiece(fovHintEl, { kind: 'helper', key: 'targets.gear.effectiveFocalLength' });
        fovHintEl.textContent = `${t('targets.gear.effectiveFocalLength')}: ${formatGearFovLabel(preset)}`;
      };

      // ── Telescope row ────────────────────────────────────────────────────
      const visibleTelescopes = visibleGear(
        sortCustomFirst(telescopes),
        'telescope',
        prefs.telescopeId,
      );
      if (!visibleTelescopes.find((tel) => tel.id === prefs.telescopeId)) {
        callbacks.onPrefsChange({ telescopeId: visibleTelescopes[0]?.id ?? '' });
      }

      const { row: telRow, select: telSelect } = buildGearRow(
        'targets.gear.telescope',
        visibleTelescopes.map((tel) => ({ value: tel.id, label: telescopeLabel(tel) })),
        prefs.telescopeId,
      );
      const telInfoBtn = buildInfoButton('targets.gear.telescope', () => {
        const tel = visibleTelescopes.find((t) => t.id === telSelect.value);
        if (!tel) return;
        showKeyValueTooltip(telInfoBtn, [
          [t('targets.gear.info.brand'), tel.brand],
          [t('targets.gear.info.model'), tel.model],
          [t('targets.gear.info.opticalDesign'), tel.optical_design],
          [t('targets.gear.info.mountInterface'), tel.mount_interface],
          [t('targets.gear.info.opticalNotes'), tel.optical_notes],
          [
            t('targets.gear.info.recommendedUse'),
            tel.recommended_use?.map((u) => t(`targets.gear.info.useLabels.${u}`)).join(', ') ??
              null,
          ],
        ]);
      });
      telRow.appendChild(telInfoBtn);
      container.appendChild(telRow);

      const telManageBtn = buildAddButton('targets.gear.manageTelescope', () => {
        const all = sortCustomFirst(telescopes).map((tel) => ({
          id: tel.id,
          label: telescopeLabel(tel),
        }));
        openManageGearModal(
          'telescope',
          all,
          getHiddenGearIds('telescope'),
          (newHidden, deleted) => {
            if (deleted.size > 0) invalidateGearCache('telescope');
            setHiddenGearIds('telescope', new Set([...newHidden].filter((id) => !deleted.has(id))));
            const visible = sortCustomFirst(telescopes).filter(
              (t) => !newHidden.has(t.id) && !deleted.has(t.id),
            );
            const newTelId = visible.find((t) => t.id === prefs.telescopeId)
              ? prefs.telescopeId
              : (visible[0]?.id ?? '');
            callbacks.onPrefsChange({ telescopeId: newTelId });
            callbacks.onRebuild(container);
          },
        );
      });
      container.appendChild(telManageBtn);

      // ── Camera row ───────────────────────────────────────────────────────
      const currentTel = visibleTelescopes.find((t) => t.id === prefs.telescopeId);
      const isSmart = currentTel?.is_smart_telescope ?? false;

      const visibleCameras = visibleGear(sortCustomFirst(cameras), 'camera', prefs.cameraId);
      if (prefs.cameraId && !visibleCameras.find((c) => c.id === prefs.cameraId)) {
        callbacks.onPrefsChange({ cameraId: visibleCameras[0]?.id ?? null });
      }

      // Determine camera ID: for smart telescopes, use integrated camera
      const initialCamId = currentTel
        ? (resolveSetupCamera(currentTel, cameras, prefs.cameraId)?.id ?? prefs.cameraId)
        : prefs.cameraId;

      const { row: camRow, select: camSelect } = buildGearRow(
        'targets.gear.camera',
        visibleCameras.map((cam) => ({ value: cam.id, label: cameraLabel(cam) })),
        initialCamId ?? visibleCameras[0]?.id ?? '',
        isSmart ? t('targets.gear.smartTelescopeLocked') : undefined,
      );
      const camInfoBtn = buildInfoButton('targets.gear.camera', () => {
        const cam = visibleCameras.find((c) => c.id === camSelect.value);
        if (!cam) return;
        showKeyValueTooltip(camInfoBtn, [
          [t('targets.gear.info.brand'), cam.brand],
          [t('targets.gear.info.model'), cam.model],
          [t('targets.gear.info.sensor'), cam.sensor],
          [
            t('targets.gear.info.sensorSize'),
            `${cam.sensor_width_mm} × ${cam.sensor_height_mm} mm`,
          ],
          [t('targets.gear.info.resolution'), `${cam.resolution_x} × ${cam.resolution_y} px`],
          [
            t('targets.gear.info.recommendedUse'),
            cam.recommended_use?.map((u) => t(`targets.gear.info.useLabels.${u}`)).join(', ') ??
              null,
          ],
        ]);
      });
      camRow.appendChild(camInfoBtn);
      container.appendChild(camRow);

      const camManageBtn = buildAddButton('targets.gear.manageCamera', () => {
        const all = sortCustomFirst(cameras).map((cam) => ({
          id: cam.id,
          label: cameraLabel(cam),
        }));
        openManageGearModal('camera', all, getHiddenGearIds('camera'), (newHidden, deleted) => {
          if (deleted.size > 0) invalidateGearCache('camera');
          setHiddenGearIds('camera', new Set([...newHidden].filter((id) => !deleted.has(id))));
          const visible = sortCustomFirst(cameras).filter(
            (c) => !newHidden.has(c.id) && !deleted.has(c.id),
          );
          const newCamId =
            prefs.cameraId && visible.find((c) => c.id === prefs.cameraId)
              ? prefs.cameraId
              : (visible[0]?.id ?? null);
          callbacks.onPrefsChange({ cameraId: newCamId });
          callbacks.onRebuild(container);
        });
      });
      if (isSmart) camManageBtn.classList.add('hidden');
      container.appendChild(camManageBtn);

      // ── Accessory row ────────────────────────────────────────────────────
      const visibleAccessories = visibleGear(
        sortCustomFirst(accessories),
        'accessory',
        prefs.accessoryId,
      );
      if (prefs.accessoryId && !visibleAccessories.find((a) => a.id === prefs.accessoryId)) {
        callbacks.onPrefsChange({ accessoryId: null });
      }

      const accOptions = [
        { value: '', label: t('targets.gear.noAccessory') },
        ...visibleAccessories.map((acc) => ({ value: acc.id, label: accessoryLabel(acc) })),
      ];
      const { row: accRow, select: accSelect } = buildGearRow(
        'targets.gear.accessory',
        accOptions,
        isSmart ? '' : (prefs.accessoryId ?? ''),
        isSmart ? t('targets.gear.smartTelescopeLocked') : undefined,
      );
      const accInfoBtn = buildInfoButton('targets.gear.accessory', () => {
        const acc = visibleAccessories.find((a) => a.id === accSelect.value);
        if (!acc) {
          showTextTooltip(accInfoBtn, t('targets.gear.noAccessorySelected'));
          return;
        }
        showKeyValueTooltip(accInfoBtn, [
          [t('targets.gear.info.brand'), acc.brand],
          [t('targets.gear.info.model'), acc.model],
          [t('targets.gear.info.accessoryNotes'), acc.notes],
          [t('targets.gear.info.threadInput'), acc.thread_input],
          [t('targets.gear.info.threadOutput'), acc.thread_output],
        ]);
      });
      accRow.appendChild(accInfoBtn);
      container.appendChild(accRow);

      const accManageBtn = buildAddButton('targets.gear.manageAccessory', () => {
        const all = sortCustomFirst(accessories).map((acc) => ({
          id: acc.id,
          label: accessoryLabel(acc),
        }));
        openManageGearModal(
          'accessory',
          all,
          getHiddenGearIds('accessory'),
          (newHidden, deleted) => {
            if (deleted.size > 0) invalidateGearCache('accessory');
            setHiddenGearIds('accessory', new Set([...newHidden].filter((id) => !deleted.has(id))));
            const visible = sortCustomFirst(accessories).filter(
              (a) => !newHidden.has(a.id) && !deleted.has(a.id),
            );
            const newAccId =
              prefs.accessoryId && visible.find((a) => a.id === prefs.accessoryId)
                ? prefs.accessoryId
                : null;
            callbacks.onPrefsChange({ accessoryId: newAccId });
            callbacks.onRebuild(container);
          },
        );
      });
      if (isSmart) accManageBtn.classList.add('hidden');
      container.appendChild(accManageBtn);

      // ── Filters ──────────────────────────────────────────────────────────
      // No select: unlike the three above, a filter is not part of the rig — it is
      // picked per integration row / observation window. This button only curates
      // WHICH filters those autocompletes offer.
      const filtersManageBtn = buildAddButton('targets.gear.manageFilter', () => {
        const all = sortCustomFirst(filters).map((f) => ({ id: f.id, label: filterLabel(f) }));
        openManageGearModal('filter', all, getHiddenGearIds('filter'), (newHidden, deleted) => {
          if (deleted.size > 0) invalidateGearCache('filter');
          setHiddenGearIds('filter', new Set([...newHidden].filter((id) => !deleted.has(id))));
          callbacks.onRebuild(container);
        });
      });
      container.appendChild(filtersManageBtn);

      // ── FOV hint ─────────────────────────────────────────────────────────
      container.appendChild(fovHintEl);

      // Initial hint — resolve against the full catalog, not `visibleCameras`: a smart
      // scope's integrated camera must still resolve even if the user hid it.
      const currentCam = currentTel
        ? (resolveSetupCamera(currentTel, cameras, prefs.cameraId) ?? undefined)
        : undefined;
      const currentAcc = isSmart
        ? null
        : (visibleAccessories.find((a) => a.id === (prefs.accessoryId ?? '')) ?? null);
      updateFovHint(currentTel, currentCam, currentAcc);

      // ── Change handlers ──────────────────────────────────────────────────
      telSelect.addEventListener('change', () => {
        // Switching to a smart telescope also pins its sealed-in sensor and clears the
        // accessory: both pickers are disabled and never fire `change`, so without this
        // the setup would be saved with whatever camera and accessory were there before.
        const nextTel = visibleTelescopes.find((tel) => tel.id === telSelect.value);
        const current = {
          telescopeId: telSelect.value,
          cameraId: prefs.cameraId,
          accessoryId: prefs.accessoryId,
        };
        callbacks.onPrefsChange(nextTel ? chooseTelescope(current, nextTel, cameras) : current);
        callbacks.onRebuild(container);
      });

      camSelect.addEventListener('change', () => {
        if (!isSmart) {
          callbacks.onPrefsChange({ cameraId: camSelect.value });
          const tel = visibleTelescopes.find((t) => t.id === telSelect.value);
          const cam = visibleCameras.find((c) => c.id === camSelect.value);
          const acc = accSelect.value
            ? (visibleAccessories.find((a) => a.id === accSelect.value) ?? null)
            : null;
          updateFovHint(tel, cam, acc);
        }
      });

      accSelect.addEventListener('change', () => {
        if (!isSmart) {
          callbacks.onPrefsChange({ accessoryId: accSelect.value || null });
          const tel = visibleTelescopes.find((t) => t.id === telSelect.value);
          const cam = visibleCameras.find((c) => c.id === camSelect.value);
          const acc = accSelect.value
            ? (visibleAccessories.find((a) => a.id === accSelect.value) ?? null)
            : null;
          updateFovHint(tel, cam, acc);
        }
      });
    })
    .catch(() => {
      const row = document.createElement('div');
      row.className = 'targets-form-row';
      row.style.color = '#e55';
      row.textContent = t('errors.loadGearCatalog');
      container.replaceChildren(row);
    });
}

// ─── TargetsView class ────────────────────────────────────────────────────────

export class TargetsView {
  private container: HTMLElement;
  private skyMap: SkyMap;
  private onNavigate: (ra: number, dec: number, setupId: string | null) => void;

  public onEditDSO: ((dso: DSO) => void) | null = null;
  private prefs: TargetsPrefs;
  private lastPool: TargetSuggestion[] = [];
  /** The objects outside the criteria (altitude, size, photographed), listed after the targets, dimmed. */
  private lastOutside: TargetSuggestion[] = [];
  /** The darkest hours searched on a night without astronomical darkness; null on a night that gets dark. */
  private lastNoAstroDarkness: { start: Date; end: Date } | null = null;
  /** The altitude range of the last search, which the "too low / too high" warnings print. */
  private lastAltRange = { minAltDeg: 20, maxAltDeg: 80 };
  private lastSuggestions: TargetSuggestion[] = [];
  private lastPreset: ReturnType<typeof buildGearPreset> | null = null;
  private lastMode: 'best' | 'random' = 'best';
  private currentPage = 0;
  private lastLocation: ObserverLocation | null = null;
  private lastDateNight: Date | null = null;
  private generateBtn: HTMLButtonElement | null = null;
  private randomBtn: HTMLButtonElement | null = null;

  /** Recommend surface (gear/location/date/filters + results), built once and
   * reparented into the "Find targets" overlay on first mount. Persists across
   * open/close so filters and results survive being hidden. */
  private recommendRoot: HTMLElement | null = null;
  /** The recommend form's setup row, rebuilt on every reopen (see getRecommendElement). */
  private recommendGearField: HTMLElement | null = null;
  /** Greys the "Observatory" sky choice out without an observatory and redraws its note (set by buildForm). */
  private refreshObservatorySky: (() => void) | null = null;
  private plansStore = usePlansStore(pinia);
  private fovFramesStore = useFovFramesStore(pinia);
  private uiStore = useUiStore(pinia);
  private skyRegionsStore = useSkyRegionsStore(pinia);
  private observatoriesStore = useObservatoriesStore(pinia);
  /** The observatory pickers of the plan sections, unmounted when the plans view is rebuilt. */
  private planObservatoryPickers: (() => void)[] = [];
  /** Live per-entry position-angle value spans, keyed by entryId (rebuilt each render). */
  private paSpans = new Map<string, HTMLElement>();
  /** The live panels of the plan sections shown (rebuilt each render). */
  private livePanels: LivePlanPanel[] = [];
  private planPickerEl: HTMLElement | null = null;
  private planPickerOutside: ((ev: MouseEvent) => void) | null = null;
  private planPickerEsc: ((ev: KeyboardEvent) => void) | null = null;
  private planPickerCleanup: (() => void) | null = null;

  constructor(
    skyMap: SkyMap,
    onNavigate: (ra: number, dec: number, setupId: string | null) => void,
  ) {
    this.skyMap = skyMap;
    this.onNavigate = onNavigate;
    this.prefs = loadPrefs();
    // The date is the one setting that goes stale on its own: unlike gear/location,
    // which rarely change, a persisted date silently points at a past night if the
    // app is reopened later. Reset it to today on every app start, but only here in
    // the constructor (which runs once) — show()/hide() reuse this same instance, so
    // closing/reopening the modal within a session keeps whatever date was picked.
    this.prefs.lastDateISO = todayISO();
    this.container = document.getElementById('plans-container')!;
    this.render();
    // Keep plan-row PA readouts in sync when a frame is rotated on the map
    // (frame rotation writes paDeg back through the plans store).
    this.plansStore.$subscribe(() => this.refreshPaReadouts());
    // Load plans in the background; refresh the plans view when ready.
    this.plansStore.ensureLoaded().then(() => this.render());
    this.installLivePlan();
    // Sky regions: kick off the fetch early so it's already resolved by the time
    // the region dropdown is built (see buildForm, which owns its own refresh hook
    // since the recommend form — unlike the plans view — is built once and never
    // rebuilt by this.render()).
    this.skyRegionsStore.ensureLoaded();
    void this.observatoriesStore.ensureLoaded();
  }

  /**
   * The live plan on the desktop: its night from this view's settings, its alerts as the system's notifications while
   * the app is open, the plan sections' live panels refreshed in place as time passes, and "Archiver le plan ?" once it
   * has finished.
   */
  private installLivePlan(): void {
    const live = useLivePlanStore(pinia);
    live.install({
      resolveNight: (p) =>
        resolvePlanNight(p, this.prefs, {
          getDsoById: getDSOById,
          customLabel: customLocationLabel,
        }),
      alerts: createWebLiveAlerts(),
      t,
      clock: (ms) => formatClock24(new Date(ms)),
    });
    watch(
      () => [live.now, live.status, live.state, live.lastOptions],
      () => this.livePanels.forEach((p) => p.refresh()),
    );
    let asking = false;
    watch(
      () => live.askArchive,
      async (ask) => {
        if (!ask || asking) return;
        asking = true;
        const yes = await confirmPlanFinished(live.plan?.name ?? '');
        asking = false;
        live.answerArchive(yes);
        this.render();
      },
      { immediate: true },
    );
  }

  /** Update the live position-angle spans from current plan-entry values. */
  private refreshPaReadouts(): void {
    if (this.paSpans.size === 0) return;
    for (const [entryId, span] of this.paSpans) {
      let paDeg: number | null = null;
      for (const p of this.plansStore.plans) {
        const e = p.entries.find((en) => en.id === entryId);
        if (e) {
          paDeg = e.paDeg;
          break;
        }
      }
      span.textContent = paDeg != null ? formatPaDeg(paDeg) : '—';
    }
  }

  show(): void {
    this.container.style.display = 'flex';
    // A focus request (jump from the FOV popup) must survive the async reload
    // re-render below, which would otherwise rebuild the plan collapsed: the first
    // render consumes (and clears) the signal, so re-apply it for the second.
    const focusPlanId = this.uiStore.pendingPlanFocusId;
    this.render();
    this.plansStore.ensureLoaded().then(() => {
      if (focusPlanId) this.uiStore.pendingPlanFocusId = focusPlanId;
      this.render();
    });
  }

  hide(): void {
    this.container.style.display = 'none';
  }

  /**
   * Lazily build the "Find targets" recommend surface (gear/location/date/
   * filters + results) and return its root element. Built exactly once — the
   * caller (TargetsOverlay.vue) mounts this element into the overlay on first
   * open and never rebuilds it, so all filter/result state survives repeated
   * open/close within the session. Only the setup row is rebuilt on each reopen:
   * a setup created elsewhere (plan header, sky-map popup) must show up, and
   * enable Generate, without a reload.
   */
  getRecommendElement(): HTMLElement {
    if (this.recommendRoot) {
      if (this.recommendGearField) this.buildGearSection(this.recommendGearField);
    } else {
      const root = document.createElement('div');
      root.className = 'targets-recommend-root';
      root.appendChild(this.buildForm());
      const resultsEl = document.createElement('div');
      resultsEl.className = 'targets-results';
      resultsEl.id = 'targets-results';
      root.appendChild(resultsEl);
      this.recommendRoot = root;
    }
    return this.recommendRoot;
  }

  // ─── Render ────────────────────────────────────────────────────────────────

  private render(): void {
    this.container.innerHTML = '';
    this.paSpans.clear();
    this.livePanels = [];
    this.container.className = 'targets-view';
    const inner = document.createElement('div');
    inner.className = 'targets-inner';
    this.container.appendChild(inner);
    inner.appendChild(this.buildPlansView());
  }

  // ─── Form ─────────────────────────────────────────────────────────────────

  private buildForm(): HTMLElement {
    // One "search settings" area (old layout + label) holding everything — setup,
    // location, date and all filters — laid out in two columns:
    //   left  = observing context + what to look for (setup, location, date,
    //           object types, constellations)
    //   right = filter refinements (sky direction, altitude, rating, difficulty,
    //           catalogue, exclusions)
    // Primary actions sit on a full-width row at the bottom.
    const details = document.createElement('details');
    details.className = 'targets-form-details';
    details.open = true;
    const summary = document.createElement('summary');
    summary.className = 'targets-form-summary';
    summary.textContent = t('targets.formTitle');
    markPiece(summary, { kind: 'fold', key: 'targets.formTitle' });
    details.appendChild(summary);

    const form = document.createElement('div');
    form.className = 'targets-form';
    details.appendChild(form);

    const filterCols = document.createElement('div');
    filterCols.className = 'grid grid-cols-2 gap-x-10 gap-y-6 items-start';
    const filterColL = document.createElement('div');
    filterColL.className = 'flex flex-col gap-6 min-w-0';
    const filterColR = document.createElement('div');
    filterColR.className = 'flex flex-col gap-6 min-w-0';
    filterCols.appendChild(filterColL);
    filterCols.appendChild(filterColR);
    form.appendChild(filterCols);

    // Filter change-handlers call this; the section title is static, so it's a
    // no-op kept for call-site compatibility.
    const updateFiltersSummary = (): void => {};

    // Label-left form row helper (matches the filter rows).
    const formRow = (labelKey: string, control: HTMLElement): HTMLElement => {
      const rowEl = document.createElement('div');
      rowEl.className = 'targets-form-row';
      markPiece(rowEl, { kind: 'form-row', key: labelKey });
      const lbl = document.createElement('div');
      lbl.className = 'targets-label';
      lbl.textContent = t(labelKey);
      rowEl.appendChild(lbl);
      rowEl.appendChild(control);
      return rowEl;
    };

    // ── Setup (gear) — the FOV summary hint renders directly beneath it. ──
    const gearField = document.createElement('div');
    this.recommendGearField = gearField;
    this.buildGearSection(gearField);
    filterColL.appendChild(gearField);

    // ── Observatory: the search is made from its position (the settings keep a copy of it) ──
    const locControl = document.createElement('div');
    mountObservatorySelect(locControl, {
      value: this.prefs.observatoryId ?? null,
      onChange: (o) => {
        this.prefs.observatoryId = o?.id ?? null;
        if (o) {
          this.prefs.lat = o.lat;
          this.prefs.lon = o.lon;
        }
        savePrefs(this.prefs);
        this.refreshObservatorySky?.();
      },
    });
    filterColL.appendChild(formRow('observatory.label', locControl));

    // ── Date ──
    const dateField = buildNightDateField(this.prefs.lastDateISO ?? todayISO(), (dateISO) => {
      this.prefs.lastDateISO = dateISO;
      savePrefs(this.prefs);
    });
    filterColL.appendChild(formRow('targets.date.label', dateField));

    // ── Observation time window ──────────────────────────────────────────────
    const timeWindowRow = document.createElement('div');
    timeWindowRow.className = 'targets-form-row';
    markPiece(timeWindowRow, { kind: 'form-row', key: 'targets.timeWindowLabel' });
    const timeWindowLabel = document.createElement('div');
    timeWindowLabel.className = 'targets-label';
    timeWindowLabel.textContent = t('targets.timeWindowLabel');
    timeWindowLabel.title = t('targets.timeWindowTooltip') ?? '';

    const timeWindowEntry = document.createElement('div');
    timeWindowEntry.className = 'targets-coord-entry';

    // A labelled version of the shared time-picker (see buildTimeDropdown): the
    // global observation window offers the full night grid (NIGHT_TIME_OPTIONS)
    // with a "not set" clear entry.
    const makeTimeDropdown = (
      labelKey: string,
      defaultVal: string,
      onChange: (value: string) => void,
    ): void => {
      const group = document.createElement('div');
      group.className = 'targets-dms-group';

      const lbl = document.createElement('span');
      lbl.className = 'targets-dms-label';
      lbl.textContent = t(`targets.${labelKey}`);

      // Self-heal a value from before this dropdown existed (e.g. a stray
      // unaligned/daytime value a native <input type="time"> once allowed).
      const initial = defaultVal ? snapToObservationTime(defaultVal) : '';
      if (initial && initial !== defaultVal) onChange(initial);

      const dd = this.buildTimeDropdown({
        value: initial,
        options: NIGHT_TIME_OPTIONS,
        labelKey: `targets.${labelKey}`,
        includeClear: true,
        clearLabel: t('targets.timeWindowNotSet'),
        onSelect: onChange,
      });

      group.appendChild(lbl);
      group.appendChild(dd.el);
      timeWindowEntry.appendChild(group);
    };

    makeTimeDropdown('timeWindowStart', this.prefs.obsStartTime ?? '', (value) => {
      this.prefs.obsStartTime = value || null;
      savePrefs(this.prefs);
    });
    makeTimeDropdown('timeWindowEnd', this.prefs.obsEndTime ?? '', (value) => {
      this.prefs.obsEndTime = value || null;
      savePrefs(this.prefs);
    });

    timeWindowRow.appendChild(timeWindowLabel);
    timeWindowRow.appendChild(timeWindowEntry);
    filterColL.appendChild(timeWindowRow);

    // ── DSO type filter ──────────────────────────────────────────────────────
    const typeRow = document.createElement('div');
    typeRow.className = 'targets-form-row targets-type-filter-row';
    markPiece(typeRow, { kind: 'form-row', key: 'targets.typeFilter' });
    const typeLabel = document.createElement('div');
    typeLabel.className = 'targets-label';
    typeLabel.textContent = t('targets.typeFilter');
    const typeFilters = document.createElement('div');
    typeFilters.className = 'targets-type-filters';
    const enabledTypeSet = new Set(this.prefs.enabledTypes ?? [...ALL_DSO_TYPES]);
    for (const type of ALL_DSO_TYPES) {
      const chip = createTargetsChip(dsoTypeLabel(type));
      markPiece(chip, { kind: 'check-chip', value: type });
      const cb = chip.querySelector('input')!;
      cb.checked = enabledTypeSet.has(type);
      cb.addEventListener('change', () => {
        if (cb.checked) enabledTypeSet.add(type);
        else enabledTypeSet.delete(type);
        this.prefs.enabledTypes = [...enabledTypeSet];
        savePrefs(this.prefs);
        updateFiltersSummary();
      });
      typeFilters.appendChild(chip);
    }
    typeRow.appendChild(typeLabel);
    typeRow.appendChild(typeFilters);
    filterColL.appendChild(typeRow);

    // ── Constellation filter ─────────────────────────────────────────────────
    // Deduplicate by IAU id (Serpens appears twice in the data as Caput + Cauda)
    const seen = new Set<string>();
    const allConstInfos = getConstellationInfos()
      .filter((c) => {
        if (seen.has(c.id)) return false;
        seen.add(c.id);
        return true;
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
    const totalConsts = allConstInfos.length;
    const constRow = document.createElement('div');
    constRow.className = 'targets-form-row';
    markPiece(constRow, { kind: 'form-row', key: 'targets.constellationFilter' });
    const constLabel = document.createElement('div');
    constLabel.className = 'targets-label';
    constLabel.textContent = t('targets.constellationFilter');
    const constSelectBtn = document.createElement('button');
    constSelectBtn.type = 'button';
    constSelectBtn.className = 'targets-loc-btn';
    constSelectBtn.textContent = t('targets.constellationSelect');
    markPiece(constSelectBtn, { kind: 'button', key: 'targets.constellationSelect' });
    const constCountEl = document.createElement('span');
    constCountEl.className = 'targets-const-count';
    markPiece(constCountEl, { kind: 'helper', key: 'targets.constellationCountLabel' });
    const updateConstCount = () => {
      const n = this.prefs.enabledConstellations?.length ?? totalConsts;
      constCountEl.textContent = `${n} / ${totalConsts} ${t('targets.constellationCountLabel')}`;
    };
    updateConstCount();
    constSelectBtn.addEventListener('click', () => {
      const selectedSet = new Set<string>(
        this.prefs.enabledConstellations ?? allConstInfos.map((c) => c.id),
      );
      const backdrop = document.createElement('div');
      backdrop.className = 'modal-backdrop';
      const modal = document.createElement('div');
      modal.className = 'modal targets-const-modal';
      markPiece(modal, { kind: 'dialog', key: 'targets.constellationModalTitle' });
      const header = document.createElement('div');
      header.className = 'modal-header';
      const titleEl = document.createElement('h2');
      titleEl.textContent = t('targets.constellationModalTitle');
      const closeBtn = document.createElement('button');
      closeBtn.className = 'modal-close';
      closeBtn.textContent = '×';
      markPiece(closeBtn, { kind: 'close-button' });
      const save = () => {
        this.prefs.enabledConstellations =
          selectedSet.size === totalConsts ? undefined : [...selectedSet];
        savePrefs(this.prefs);
        updateConstCount();
        backdrop.remove();
      };
      closeBtn.addEventListener('click', save);
      header.appendChild(titleEl);
      header.appendChild(closeBtn);
      const body = document.createElement('div');
      body.className = 'targets-const-modal-body';
      // Select-all tristate checkbox (reuses fov-popup-select-all-row pattern)
      const selectAllRow = document.createElement('label');
      selectAllRow.className = 'fov-popup-select-all-row';
      markPiece(selectAllRow, { kind: 'check-row', key: 'targets.constellationSelectAll' });
      const selectAllCb = document.createElement('input');
      selectAllCb.type = 'checkbox';
      selectAllCb.style.margin = '0';
      const selectAllLabel = document.createElement('span');
      selectAllLabel.textContent = t('targets.constellationSelectAll');
      selectAllRow.appendChild(selectAllCb);
      selectAllRow.appendChild(selectAllLabel);
      const grid = document.createElement('div');
      grid.className = 'targets-const-grid';
      const chipCbs: HTMLInputElement[] = [];
      const updateSelectAllCb = () => {
        const n = chipCbs.filter((cb) => cb.checked).length;
        selectAllCb.indeterminate = n > 0 && n < totalConsts;
        selectAllCb.checked = n === totalConsts;
      };
      selectAllCb.addEventListener('change', () => {
        const checked = selectAllCb.checked;
        chipCbs.forEach((cb) => {
          cb.checked = checked;
        });
        allConstInfos.forEach((c) => {
          if (checked) selectedSet.add(c.id);
          else selectedSet.delete(c.id);
        });
      });
      for (const c of allConstInfos) {
        const chip = createTargetsChip(c.displayName);
        markPiece(chip, { kind: 'check-chip', value: c.id });
        const cb = chip.querySelector('input') as HTMLInputElement;
        cb.value = c.id;
        cb.checked = selectedSet.has(c.id);
        cb.addEventListener('change', () => {
          if (cb.checked) selectedSet.add(c.id);
          else selectedSet.delete(c.id);
          updateSelectAllCb();
        });
        chipCbs.push(cb);
        grid.appendChild(chip);
      }
      updateSelectAllCb();
      body.appendChild(selectAllRow);
      body.appendChild(grid);
      const footer = document.createElement('div');
      footer.className = 'modal-footer';
      const doneBtn = document.createElement('button');
      doneBtn.type = 'button';
      doneBtn.className = 'targets-generate-btn';
      doneBtn.textContent = t('targets.constellationDone');
      markPiece(doneBtn, { kind: 'button', key: 'targets.constellationDone' });
      doneBtn.addEventListener('click', save);
      footer.appendChild(doneBtn);
      modal.appendChild(header);
      modal.appendChild(body);
      modal.appendChild(footer);
      backdrop.appendChild(modal);
      document.body.appendChild(backdrop);
    });
    constRow.appendChild(constLabel);
    constRow.appendChild(constSelectBtn);
    constRow.appendChild(constCountEl);
    filterColR.appendChild(constRow);

    // ── Sky area: the N/S/E/W directions or one drawn region, never both ────
    // A two-way switch picks which filter the search uses (prefs.skyAreaMode); only
    // that side's controls are shown, and each side keeps its value when hidden.
    const skyRow = document.createElement('div');
    skyRow.className = 'targets-form-row targets-type-filter-row';
    markPiece(skyRow, { kind: 'form-row', key: 'targets.horizon.label' });
    const skyLabel = document.createElement('div');
    skyLabel.className = 'targets-label';
    skyLabel.textContent = t('targets.horizon.label');
    const skyBody = document.createElement('div');
    skyBody.className = 'flex flex-col items-start gap-3 min-w-0';

    const modeSwitch = document.createElement('div');
    modeSwitch.className = 'flex flex-wrap gap-2';
    modeSwitch.setAttribute('role', 'group');
    modeSwitch.setAttribute('aria-label', t('targets.horizon.label'));
    const modeBtns = new Map<SkyAreaMode, HTMLButtonElement>();
    const MODE_DEFS = [
      ['directions', 'targets.skyArea.directions', 'targets.horizon.tooltip'],
      ['region', 'targets.skyArea.region', 'targets.skyRegion.tooltip'],
      ['observatory', 'observatory.optionObservatory', 'observatory.sky'],
    ] as const;
    for (const [mode, labelKey, tipKey] of MODE_DEFS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = t(labelKey);
      btn.title = t(tipKey) ?? '';
      btn.dataset.skyMode = mode;
      markPiece(btn, { kind: 'segment', value: mode });
      btn.addEventListener('click', () => setSkyMode(mode, true));
      modeBtns.set(mode, btn);
      modeSwitch.appendChild(btn);
    }

    // Directions side
    const compassEl = document.createElement('div');
    compassEl.className = 'targets-type-filters';
    const enabledDirSet = new Set(this.prefs.horizonDirs ?? ['N', 'S', 'E', 'W']);
    const DIR_DEFS: [string, 'north' | 'south' | 'east' | 'west', string][] = [
      ['N', 'north', '↑'],
      ['S', 'south', '↓'],
      ['E', 'east', '→'],
      ['W', 'west', '←'],
    ];
    for (const [key, i18nKey, arrow] of DIR_DEFS) {
      const chip = createTargetsChip(`${arrow} ${t(`targets.horizon.${i18nKey}`)}`, {
        title: t(`targets.horizon.${i18nKey}Tooltip`) ?? key,
      });
      markPiece(chip, { kind: 'check-chip', value: key });
      const cb = chip.querySelector('input')!;
      cb.checked = enabledDirSet.has(key);
      cb.addEventListener('change', () => {
        if (cb.checked) enabledDirSet.add(key);
        else enabledDirSet.delete(key);
        this.prefs.horizonDirs = [...enabledDirSet];
        savePrefs(this.prefs);
      });
      compassEl.appendChild(chip);
    }

    // Region side: the select of saved regions (or, with none saved, a line saying so) + Manage.
    const regionControls = document.createElement('div');
    regionControls.className = 'flex items-stretch gap-2';

    const regionSelect = document.createElement('select');
    regionSelect.className = 'targets-select !max-w-sm';
    markPiece(regionSelect, { kind: 'select', key: 'targets.skyArea.region' });
    const noRegionEl = document.createElement('span');
    noRegionEl.className = 'self-center text-small text-secondary';
    noRegionEl.textContent = t('targets.skyRegion.noneSaved');
    markPiece(noRegionEl, { kind: 'helper', key: 'targets.skyRegion.noneSaved' });
    const renderRegionOptions = (): void => {
      const selected = this.prefs.skyRegionId ?? '';
      regionSelect.innerHTML = '';
      const noneOpt = document.createElement('option');
      noneOpt.value = '';
      noneOpt.textContent = t('targets.skyRegion.none');
      regionSelect.appendChild(noneOpt);
      for (const region of this.skyRegionsStore.regions) {
        const opt = document.createElement('option');
        opt.value = region.id;
        opt.textContent = region.name;
        regionSelect.appendChild(opt);
      }
      regionSelect.value = this.skyRegionsStore.regions.some((r) => r.id === selected)
        ? selected
        : '';
      const anySaved = this.skyRegionsStore.regions.length > 0;
      regionSelect.classList.toggle('hidden', !anySaved);
      noRegionEl.classList.toggle('hidden', anySaved);
    };
    renderRegionOptions();
    // The recommend form is built once and never rebuilt (see getRecommendElement),
    // so this dropdown needs its own refresh hook rather than relying on the
    // Plans-view-only this.render(): re-render its options once the initial
    // background load resolves, and again on every later create/delete so a
    // region saved from the manage modal shows up without reopening the panel.
    // detached: true — this first runs inside TargetsOverlay.vue's onMounted, and
    // Pinia ties $subscribe to the active component by default; without it, the
    // subscription would be torn down the moment that overlay first unmounts
    // (e.g. closed to make room for the region-drawing flow) and never fire again.
    this.skyRegionsStore.ensureLoaded().then(renderRegionOptions);
    this.skyRegionsStore.$subscribe(renderRegionOptions, { detached: true });
    regionSelect.addEventListener('change', () => {
      this.prefs.skyRegionId = regionSelect.value || null;
      savePrefs(this.prefs);
    });

    const manageRegionsBtn = document.createElement('button');
    manageRegionsBtn.type = 'button';
    manageRegionsBtn.className = 'display-controls-btn text-small whitespace-nowrap';
    manageRegionsBtn.textContent = t('targets.skyRegion.manage');
    markPiece(manageRegionsBtn, { kind: 'button', key: 'targets.skyRegion.manage' });
    manageRegionsBtn.addEventListener('click', () => {
      // Hide the Targets search sheet (it covers the whole map) so the sky map
      // is visible and clickable for drawing/viewing regions; restore it once
      // the user is done with the region flow.
      this.uiStore.closeTargetsOverlay();
      openManageRegionsModal(this.skyMap, () => this.uiStore.openTargetsOverlay());
    });

    regionControls.appendChild(regionSelect);
    regionControls.appendChild(noRegionEl);
    regionControls.appendChild(manageRegionsBtn);

    // Observatory side: what the chosen observatory sees (its region, or the whole sky).
    const obsNote = document.createElement('div');
    obsNote.className =
      'flex items-center gap-2 px-4 py-2 rounded-md text-base text-[var(--text-secondary)] bg-[var(--accent-fill-sm)] border border-solid border-[var(--accent-fill-lg)]';
    const renderObsNote = (): void => {
      const o = this.prefs.observatoryId
        ? this.observatoriesStore.byId.get(this.prefs.observatoryId)
        : undefined;
      obsNote.replaceChildren();
      markPiece(obsNote, {
        kind: 'helper',
        key: o ? 'observatory.skyNote' : 'observatory.skyNoteNone',
      });
      if (!o) {
        obsNote.textContent = t('observatory.skyNoteNone');
        return;
      }
      const region = o.skyRegionId
        ? this.skyRegionsStore.regions.find((r) => r.id === o.skyRegionId)
        : undefined;
      // The sentence holds its bold (`<b>{name}</b>`); the names the user typed go into it escaped.
      const sky = region
        ? t('observatory.skyNoteRegion', { region: escapeHtml(region.name) })
        : t('observatory.skyNoteWhole');
      obsNote.innerHTML = t('observatory.skyNote', { name: escapeHtml(o.name), sky });
      for (const b of obsNote.querySelectorAll('b'))
        b.className = 'font-medium text-[var(--text-bright)]';
    };

    /** Shows one side; a click on Region with no region chosen opens the list at once. */
    const setSkyMode = (mode: SkyAreaMode, fromClick: boolean): void => {
      for (const [m, btn] of modeBtns) {
        const on = m === mode;
        btn.className = on ? 'bw-filter--on' : 'bw-filter';
        btn.setAttribute('aria-pressed', String(on));
      }
      compassEl.classList.toggle('hidden', mode !== 'directions');
      regionControls.classList.toggle('hidden', mode !== 'region');
      obsNote.classList.toggle('hidden', mode !== 'observatory');
      if (mode === 'observatory') renderObsNote();
      if (!fromClick) return;
      this.prefs.skyAreaMode = mode;
      savePrefs(this.prefs);
      if (mode === 'region' && !regionSelect.value && !regionSelect.classList.contains('hidden')) {
        regionSelect.focus();
        try {
          regionSelect.showPicker();
        } catch {
          // showPicker needs a user gesture and a recent browser; the focus is enough otherwise
        }
      }
    };
    // Greyed out while no observatory is chosen; without one, a stored 'observatory' choice falls back to directions.
    this.refreshObservatorySky = (): void => {
      // A deleted observatory counts as none (once the list is read).
      const id = this.prefs.observatoryId;
      const has = !!id && (!this.observatoriesStore.loaded || this.observatoriesStore.byId.has(id));
      const btn = modeBtns.get('observatory')!;
      btn.disabled = !has;
      if (!has && skyAreaModeOf(this.prefs) === 'observatory') setSkyMode('directions', true);
      else renderObsNote();
    };
    setSkyMode(skyAreaModeOf(this.prefs), false);
    this.refreshObservatorySky();
    void this.observatoriesStore.ensureLoaded().then(() => this.refreshObservatorySky?.());

    skyBody.appendChild(modeSwitch);
    skyBody.appendChild(compassEl);
    skyBody.appendChild(regionControls);
    skyBody.appendChild(obsNote);
    skyRow.appendChild(skyLabel);
    skyRow.appendChild(skyBody);
    filterColR.appendChild(skyRow);

    // ── Altitude range filter ─────────────────────────────────────────────────
    const altRow = document.createElement('div');
    altRow.className = 'targets-form-row';
    markPiece(altRow, { kind: 'form-row', key: 'targets.altRangeLabel' });
    const altLabel = document.createElement('div');
    altLabel.className = 'targets-label';
    altLabel.textContent = t('targets.altRangeLabel');
    altLabel.title = t('targets.altRangeTooltip') ?? '';

    const altEntry = document.createElement('div');
    altEntry.className = 'targets-coord-entry';

    const makeAltGroup = (
      labelKey: string,
      defaultVal: number,
      min: number,
      max: number,
    ): HTMLInputElement => {
      const group = document.createElement('div');
      group.className = 'targets-dms-group';
      const lbl = document.createElement('span');
      lbl.className = 'targets-dms-label';
      lbl.textContent = t(`targets.${labelKey}`);
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.className = 'targets-dms-input';
      inp.setAttribute('aria-label', t(`targets.${labelKey}`) + ' °');
      markPiece(inp, { kind: 'field', key: `targets.${labelKey}` });
      inp.min = String(min);
      inp.max = String(max);
      inp.step = '1';
      inp.value = String(defaultVal);
      const unit = document.createElement('span');
      unit.className = 'targets-dms-sep';
      unit.textContent = '°';
      group.appendChild(lbl);
      group.appendChild(inp);
      group.appendChild(unit);
      altEntry.appendChild(group);
      return inp;
    };

    const minAltInput = makeAltGroup('minAlt', this.prefs.minAltDeg ?? 20, 0, 89);
    const maxAltInput = makeAltGroup('maxAlt', this.prefs.maxAltDeg ?? 80, 1, 90);

    minAltInput.addEventListener('change', () => {
      const v = parseInt(minAltInput.value, 10);
      if (!isNaN(v)) {
        this.prefs.minAltDeg = v;
        savePrefs(this.prefs);
        updateFiltersSummary();
      }
    });
    maxAltInput.addEventListener('change', () => {
      const v = parseInt(maxAltInput.value, 10);
      if (!isNaN(v)) {
        this.prefs.maxAltDeg = v;
        savePrefs(this.prefs);
        updateFiltersSummary();
      }
    });

    altRow.appendChild(altLabel);
    altRow.appendChild(altEntry);
    filterColR.appendChild(altRow);

    // ── Rating filter ────────────────────────────────────────────────────────
    const ratingRow = document.createElement('div');
    ratingRow.className = 'targets-form-row targets-type-filter-row';
    markPiece(ratingRow, { kind: 'form-row', key: 'targets.ratingFilter' });
    const ratingLabel = document.createElement('div');
    ratingLabel.className = 'targets-label';
    ratingLabel.textContent = t('targets.ratingFilter');
    const ratingFilters = document.createElement('div');
    ratingFilters.className = 'targets-type-filters';
    const enabledRatingSet = new Set(this.prefs.enabledRatings ?? [1, 2, 3, 4, 5]);
    for (let r = 1; r <= 5; r++) {
      const chip = createTargetsChip('★'.repeat(r), { extraClass: 'targets-rating-chip' });
      markPiece(chip, { kind: 'check-chip', value: String(r) });
      const cb = chip.querySelector('input')!;
      cb.checked = enabledRatingSet.has(r);
      cb.addEventListener('change', () => {
        if (cb.checked) enabledRatingSet.add(r);
        else enabledRatingSet.delete(r);
        this.prefs.enabledRatings = [...enabledRatingSet];
        savePrefs(this.prefs);
        updateFiltersSummary();
      });
      ratingFilters.appendChild(chip);
    }
    ratingRow.appendChild(ratingLabel);
    ratingRow.appendChild(ratingFilters);
    filterColR.appendChild(ratingRow);

    // ── Difficulty filter ────────────────────────────────────────────────────
    const diffRow = document.createElement('div');
    diffRow.className = 'targets-form-row targets-type-filter-row';
    markPiece(diffRow, { kind: 'form-row', key: 'targets.difficultyFilter' });
    const diffLabel = document.createElement('div');
    diffLabel.className = 'targets-label';
    diffLabel.textContent = t('targets.difficultyFilter');
    const diffFilters = document.createElement('div');
    diffFilters.className = 'targets-type-filters';
    const enabledDiffSet = new Set(this.prefs.enabledDifficulties ?? [1, 2, 3, 4, 5]);
    for (let d = 1; d <= 5; d++) {
      const chip = createTargetsChip('◆'.repeat(d), { extraClass: 'targets-difficulty-chip' });
      markPiece(chip, { kind: 'check-chip', value: String(d) });
      const cb = chip.querySelector('input')!;
      cb.checked = enabledDiffSet.has(d);
      cb.addEventListener('change', () => {
        if (cb.checked) enabledDiffSet.add(d);
        else enabledDiffSet.delete(d);
        this.prefs.enabledDifficulties = [...enabledDiffSet];
        savePrefs(this.prefs);
      });
      diffFilters.appendChild(chip);
    }
    diffRow.appendChild(diffLabel);
    diffRow.appendChild(diffFilters);
    filterColR.appendChild(diffRow);

    // ── Catalog filter ───────────────────────────────────────────────────────
    const catRow = document.createElement('div');
    catRow.className = 'targets-form-row targets-type-filter-row';
    markPiece(catRow, { kind: 'form-row', key: 'targets.catalogFilter' });
    const catLabel = document.createElement('div');
    catLabel.className = 'targets-label';
    catLabel.textContent = t('targets.catalogFilter');
    const catFilters = document.createElement('div');
    catFilters.className = 'targets-type-filters';
    const enabledCatSet = new Set(this.prefs.enabledCatalogs ?? [...DSO_CATALOGS_ALL]);
    for (const cat of DSO_CATALOGS_ALL) {
      // Catalogue codes (M, NGC…) are shown as-is; Other is a word, so translated
      const chip = createTargetsChip(cat === 'Other' ? t('dso.catalogLabels.Other') : cat);
      markPiece(chip, { kind: 'check-chip', value: cat });
      const cb = chip.querySelector('input')!;
      cb.checked = enabledCatSet.has(cat);
      cb.addEventListener('change', () => {
        if (cb.checked) enabledCatSet.add(cat);
        else enabledCatSet.delete(cat);
        this.prefs.enabledCatalogs = [...enabledCatSet];
        savePrefs(this.prefs);
        updateFiltersSummary();
      });
      catFilters.appendChild(chip);
    }
    catRow.appendChild(catLabel);
    catRow.appendChild(catFilters);
    filterColR.appendChild(catRow);

    // ── Exclude oversized / Exclude photographed ─────────────────────────────
    const oversizedRow = document.createElement('div');
    oversizedRow.className = 'targets-form-row';
    const oversizedChip = createTargetsChip(t('targets.excludeOversized'), {
      extraClass: 'targets-oversized-chip',
      title: t('targets.excludeOversizedTooltip'),
    });
    markPiece(oversizedChip, { kind: 'check-chip', key: 'targets.excludeOversized' });
    const oversizedCb = oversizedChip.querySelector('input')!;
    oversizedCb.checked = this.prefs.excludeOversized ?? false;
    oversizedCb.addEventListener('change', () => {
      this.prefs.excludeOversized = oversizedCb.checked;
      savePrefs(this.prefs);
    });
    oversizedRow.appendChild(oversizedChip);

    const excludePhotographedChip = createTargetsChip(t('targets.excludePhotographed'), {
      extraClass: 'targets-oversized-chip',
      title: t('targets.excludePhotographedTooltip'),
    });
    markPiece(excludePhotographedChip, { kind: 'check-chip', key: 'targets.excludePhotographed' });
    const excludePhotographedCb = excludePhotographedChip.querySelector('input')!;
    excludePhotographedCb.checked = this.prefs.excludePhotographed ?? false;
    excludePhotographedCb.addEventListener('change', () => {
      this.prefs.excludePhotographed = excludePhotographedCb.checked;
      savePrefs(this.prefs);
    });
    oversizedRow.appendChild(excludePhotographedChip);

    const respectHorizonChip = createTargetsChip(t('horizon.respectHorizon'), {
      extraClass: 'targets-oversized-chip',
      title: t('horizon.respectHorizonHint'),
    });
    markPiece(respectHorizonChip, { kind: 'check-chip', key: 'horizon.respectHorizon' });
    const respectHorizonCb = respectHorizonChip.querySelector('input')!;
    respectHorizonCb.checked = this.prefs.respectHorizon ?? false;
    respectHorizonCb.addEventListener('change', () => {
      this.prefs.respectHorizon = respectHorizonCb.checked;
      savePrefs(this.prefs);
    });
    oversizedRow.appendChild(respectHorizonChip);

    filterColR.appendChild(oversizedRow);

    // ── Primary actions — old placement + style: full-width row at the bottom. ─
    const btnRow = document.createElement('div');
    btnRow.className = 'targets-btn-row';
    this.generateBtn = document.createElement('button');
    this.generateBtn.className = 'targets-generate-btn';
    this.generateBtn.textContent = t('targets.generateBest');
    markPiece(this.generateBtn, { kind: 'button', key: 'targets.generateBest' });
    this.generateBtn.addEventListener('click', () => {
      this.runRecommendation(this.generateBtn!, 'best');
    });
    this.randomBtn = document.createElement('button');
    this.randomBtn.className = 'targets-generate-btn targets-generate-btn--random';
    this.randomBtn.textContent = t('targets.generateRandom');
    markPiece(this.randomBtn, { kind: 'button', key: 'targets.generateRandom' });
    this.randomBtn.addEventListener('click', () => {
      this.runRecommendation(this.randomBtn!, 'random');
    });
    btnRow.appendChild(this.generateBtn);
    btnRow.appendChild(this.randomBtn);
    form.appendChild(btnRow);

    updateFiltersSummary();
    return details;
  }

  // ─── Gear section (async, setup-based) ────────────────────────────────────

  private buildGearSection(container: HTMLElement, hintContainer?: HTMLElement): void {
    container.innerHTML = '';
    if (hintContainer) hintContainer.innerHTML = '';

    // ── Row: label (with info icon inside) + select + edit + delete ────────────
    const row = document.createElement('div');
    row.className = 'targets-form-row targets-gear-row';
    markPiece(row, { kind: 'form-row', key: 'targets.gear.setup' });

    const label = document.createElement('label');
    label.className = 'targets-label';
    label.style.display = 'inline-flex';
    label.style.alignItems = 'center';
    label.style.gap = 'var(--space-2)';
    label.appendChild(document.createTextNode(t('targets.gear.setup')));

    // Info icon is inside the label so it sits flush after the label text
    const infoIcon = buildInfoButton(null, () => {});
    label.appendChild(infoIcon);

    const select = document.createElement('select');
    // Cap the width so a short setup name doesn't stretch a giant dropdown
    // across the header column.
    select.className = 'targets-select !max-w-sm';
    markPiece(select, { kind: 'select', key: 'targets.gear.setup' });

    let allSetups: GearSetupData[] = [];

    const rebuildSection = () => {
      this.buildGearSection(container, hintContainer);
    };

    // Unified [+] create / [edit] (edit owns deletion) controls, shared with the
    // plan-details and sky-map FOV popup dropdowns.
    const {
      addBtn,
      editBtn,
      refresh: refreshControls,
    } = buildSetupControls({
      getSelectedSetup: () => allSetups.find((s) => s.id === select.value),
      onMutated: () => {
        this.fovFramesStore.loadSpecs();
        rebuildSection();
      },
      createEnabled: false,
    });

    row.appendChild(label);
    row.appendChild(select);
    row.appendChild(addBtn);
    row.appendChild(editBtn);
    container.appendChild(row);

    // ── FOV summary caption. Routed to hintContainer (a full-width line below
    //    the header grid) so it never stretches the setup cell. ───────────────
    const fovHintEl = document.createElement('div');
    fovHintEl.className = 'targets-fov-hint';
    markPiece(fovHintEl, { kind: 'helper', key: 'targets.gear.effectiveFocalLength' });
    (hintContainer ?? container).appendChild(fovHintEl);

    const updateGearInfo = (setup: GearSetupData | undefined) => {
      fovHintEl.textContent = '';
      infoIcon.onclick = null;
      if (!setup) return;
      Promise.all([getTelescopes(), getCameras(), getAccessories()])
        .then(([tels, cams, accs]) => {
          const tel = tels.find((t) => t.id === setup.telescopeId);
          if (!tel) return;
          const cam = resolveSetupCamera(tel, cams, setup.cameraId);
          const acc =
            tel.is_smart_telescope || !setup.accessoryId
              ? null
              : (accs.find((a) => a.id === setup.accessoryId) ?? null);
          if (!cam) return;
          const preset = buildGearPreset(tel, cam, acc);
          fovHintEl.textContent = `${t('targets.gear.effectiveFocalLength')}: ${formatGearFovLabel(preset)}`;
          const tooltipRows = buildSetupInfoRows(tel, cam, acc);
          infoIcon.onclick = (e) => {
            e.stopPropagation();
            showKeyValueTooltip(infoIcon, tooltipRows);
          };
        })
        .catch(() => {});
    };

    getGearSetups()
      .then((setups) => {
        allSetups = setups;
        select.innerHTML = '';

        if (setups.length === 0) {
          const opt = document.createElement('option');
          opt.value = '';
          opt.textContent = t('targets.gear.noSetup');
          select.appendChild(opt);
          select.disabled = true;
          if (this.generateBtn) {
            this.generateBtn.disabled = true;
            this.generateBtn.title = t('targets.gear.noSetupTooltip');
          }
          if (this.randomBtn) {
            this.randomBtn.disabled = true;
            this.randomBtn.title = t('targets.gear.noSetupTooltip');
          }
          // The previously-selected setup no longer exists — clear the stale pref.
          if (this.prefs.setupId) {
            this.prefs.setupId = null;
            savePrefs(this.prefs);
          }
          refreshControls();
          updateGearInfo(undefined);
          return;
        }

        select.disabled = false;
        if (this.generateBtn) {
          this.generateBtn.disabled = false;
          this.generateBtn.title = '';
        }
        if (this.randomBtn) {
          this.randomBtn.disabled = false;
          this.randomBtn.title = '';
        }

        for (const s of setups) {
          const opt = document.createElement('option');
          opt.value = s.id;
          opt.textContent = s.name;
          select.appendChild(opt);
        }

        // Restore or auto-select
        const savedId = this.prefs.setupId;
        const match = savedId ? setups.find((s) => s.id === savedId) : null;
        select.value = match ? savedId! : setups[0].id;
        if (!match) {
          this.prefs.setupId = setups[0].id;
          savePrefs(this.prefs);
        }

        const selectedSetup = () => allSetups.find((s) => s.id === select.value);
        refreshControls();
        updateGearInfo(selectedSetup());

        select.addEventListener('change', () => {
          this.prefs.setupId = select.value || null;
          savePrefs(this.prefs);
          updateGearInfo(selectedSetup());
          refreshControls();
        });
      })
      .catch(() => {
        select.innerHTML = '';
        const opt = document.createElement('option');
        opt.textContent = '…';
        select.appendChild(opt);
      });
  }

  // ─── Run recommendation ────────────────────────────────────────────────────

  private async runRecommendation(btn: HTMLButtonElement, mode: 'best' | 'random'): Promise<void> {
    const resultsEl = document.getElementById('targets-results')!;
    // The observatory's own position: the settings only keep a copy of it.
    const prefs = withObservatoryPlace(this.prefs, this.observatoriesStore.byId);

    const lat = prefs.lat ?? NaN;
    const lon = prefs.lon ?? NaN;
    if (isNaN(lat) || isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      resultsEl.innerHTML = `<div class="targets-empty" data-piece="empty" data-key="targets.location.notSet">${t('targets.location.notSet')}</div>`;
      return;
    }

    const allGenBtns = [this.generateBtn, this.randomBtn].filter(
      (b): b is HTMLButtonElement => !!b,
    );
    allGenBtns.forEach((b) => {
      b.disabled = true;
    });
    btn.textContent = t('targets.generating');
    const savedScroll = resultsEl.scrollTop;
    resultsEl.innerHTML = `<div class="targets-spinner"></div>`;

    await new Promise((r) => setTimeout(r, 10));

    try {
      const dateStr = this.prefs.lastDateISO ?? todayISO();
      const photographedIds = this.prefs.excludePhotographed
        ? new Set((await getPhotos()).flatMap((p) => p.dsoIds))
        : null;
      const result = runTargetRecommendation({
        prefs,
        dateStr,
        gear: await this.loadGearLists(),
        photographedIds,
        horizonProfile: this.prefs.observatoryId
          ? useHorizonStore(pinia).profileFor(this.prefs.observatoryId)
          : useHorizonStore(pinia).profile,
        observatoryRegionId: this.prefs.observatoryId
          ? (this.observatoriesStore.byId.get(this.prefs.observatoryId)?.skyRegionId ?? null)
          : null,
        regions: this.skyRegionsStore.regions,
        includeOutside: true,
      });

      if (result.kind === 'empty') {
        const key =
          result.reason === 'no-window-overlap'
            ? 'targets.results.noWindowOverlap'
            : result.reason === 'no-location'
              ? 'targets.location.notSet'
              : 'targets.results.empty';
        resultsEl.innerHTML = `<div class="targets-empty" data-piece="empty" data-key="${key}">${t(key)}</div>`;
        allGenBtns.forEach((b) => {
          b.disabled = false;
        });
        btn.textContent = t(mode === 'random' ? 'targets.generateRandom' : 'targets.generateBest');
        return;
      }
      const { suggestions, preset, location, dateNight } = result;
      this.lastOutside = result.outside;
      this.lastAltRange = result.altRange;
      this.lastNoAstroDarkness = result.noAstroDarkness;

      allGenBtns.forEach((b) => {
        b.disabled = false;
      });
      btn.textContent = t(mode === 'random' ? 'targets.generateRandom' : 'targets.generateBest');

      this.lastPool = mode === 'random' ? shuffleArray(suggestions) : suggestions;
      this.lastMode = mode;
      this.currentPage = 0;
      this.lastSuggestions = this.lastPool;
      this.lastPreset = preset;
      this.lastLocation = location;
      this.lastDateNight = dateNight;
      this.renderResults(resultsEl);
      resultsEl.scrollTop = savedScroll;
    } catch (err: any) {
      allGenBtns.forEach((b) => {
        b.disabled = false;
      });
      btn.textContent = t(mode === 'random' ? 'targets.generateRandom' : 'targets.generateBest');
      resultsEl.innerHTML = `<div class="targets-empty">${err.message}</div>`;
    }
  }

  // ─── Render results ────────────────────────────────────────────────────────

  private renderResults(el: HTMLElement): void {
    el.innerHTML = '';
    if ((this.lastPool.length === 0 && this.lastOutside.length === 0) || !this.lastPreset) {
      el.innerHTML = `<div class="targets-empty" data-piece="empty" data-key="targets.results.empty">${t('targets.results.empty')}</div>`;
      return;
    }

    const sortKey = this.prefs.sortBy ?? 'rating';
    const pageSize = this.prefs.pageSize ?? 15;
    // The targets, then the objects outside the criteria under their own title, in the same sort and the same pages.
    const sortedTargets = sortSuggestions(this.lastPool, sortKey);
    const sortedOutside = sortSuggestions(this.lastOutside, sortKey);
    const sorted = [...sortedTargets, ...sortedOutside];
    const total = sortedTargets.length;
    const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
    this.currentPage = Math.max(0, Math.min(this.currentPage, totalPages - 1));
    const pageSlice = sorted.slice(this.currentPage * pageSize, (this.currentPage + 1) * pageSize);

    const navigate = (p: number): void => {
      this.currentPage = Math.max(0, Math.min(p, totalPages - 1));
      this.renderResults(el);
    };

    const toolbar = document.createElement('div');
    toolbar.className = 'targets-sort-bar';
    markPiece(toolbar, { kind: 'toolbar' });

    const sortLabel = document.createElement('span');
    sortLabel.className = 'targets-sort-label';
    sortLabel.textContent = t('targets.sort.label');
    const sortSelect = document.createElement('select');
    sortSelect.className = 'targets-sort-select';
    markPiece(sortSelect, { kind: 'select', key: 'targets.sort.label' });
    const sortOpts: [SortKey, () => string][] = [
      ['rating', () => t('targets.sort.rating')],
      ['score', () => t('targets.sort.score')],
      ['altitude', () => t('targets.sort.altitude')],
      ['transit', () => t('targets.sort.transit')],
      ['magnitude', () => t('targets.sort.magnitude')],
      ['size', () => t('targets.sort.size')],
      ['fov-fit', () => t('targets.sort.fovFit')],
      ['name', () => t('targets.sort.name')],
      ['difficulty', () => t('targets.sort.difficulty')],
    ];
    for (const [value, labelFn] of sortOpts) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = labelFn();
      opt.selected = value === sortKey;
      sortSelect.appendChild(opt);
    }
    sortSelect.addEventListener('change', () => {
      this.prefs.sortBy = sortSelect.value as SortKey;
      savePrefs(this.prefs);
      this.currentPage = 0;
      this.renderResults(el);
    });
    toolbar.appendChild(sortLabel);
    toolbar.appendChild(sortSelect);

    const pageSizeSelect = document.createElement('select');
    pageSizeSelect.className = 'targets-sort-select';
    pageSizeSelect.title = t('targets.perPage');
    markPiece(pageSizeSelect, { kind: 'select', key: 'targets.perPage' });
    for (const n of [5, 10, 15, 20, 25, 30, 35, 40, 45, 50]) {
      const opt = document.createElement('option');
      opt.value = String(n);
      opt.textContent = `${n} ${t('targets.perPage')}`;
      opt.selected = n === pageSize;
      pageSizeSelect.appendChild(opt);
    }
    pageSizeSelect.addEventListener('change', () => {
      this.prefs.pageSize = parseInt(pageSizeSelect.value, 10);
      savePrefs(this.prefs);
      this.currentPage = 0;
      this.renderResults(el);
    });
    toolbar.appendChild(pageSizeSelect);

    const nightInfo = this.buildNightInfoBar();
    if (nightInfo) toolbar.appendChild(nightInfo);

    const paginationEl = document.createElement('div');
    paginationEl.className = 'targets-pagination';
    const navBtn = (label: string, titleKey: string, targetPage: number): HTMLButtonElement => {
      const b = document.createElement('button');
      b.className = 'targets-pagination-btn';
      b.textContent = label;
      b.title = t(titleKey);
      markPiece(b, { kind: 'button', key: titleKey });
      b.addEventListener('click', () => navigate(targetPage));
      return b;
    };
    const cp = this.currentPage;
    paginationEl.appendChild(navBtn('«', 'targets.pagination.first', 0));
    paginationEl.appendChild(navBtn('‹', 'targets.pagination.prev', cp - 1));
    for (const p of buildPageList(cp, totalPages)) {
      if (p === null) {
        const dot = document.createElement('span');
        dot.className = 'targets-pagination-ellipsis';
        dot.textContent = '…';
        paginationEl.appendChild(dot);
      } else {
        const b = document.createElement('button');
        b.className =
          'targets-pagination-btn targets-pagination-btn--page' +
          (p === cp ? ' targets-pagination-btn--active' : '');
        b.textContent = String(p + 1);
        markPiece(b, { kind: 'button', value: String(p + 1) });
        b.addEventListener('click', () => navigate(p));
        paginationEl.appendChild(b);
      }
    }
    paginationEl.appendChild(navBtn('›', 'targets.pagination.next', cp + 1));
    paginationEl.appendChild(navBtn('»', 'targets.pagination.last', totalPages - 1));
    const infoEl = document.createElement('span');
    infoEl.className = 'targets-pagination-info';
    infoEl.textContent = `${total} ${t('targets.pagination.results')}`;
    markPiece(infoEl, { kind: 'helper', key: 'targets.pagination.results' });
    paginationEl.appendChild(infoEl);
    toolbar.appendChild(paginationEl);
    el.appendChild(toolbar);

    // A night without astronomical darkness: one information line under the toolbar, with the darkest hours searched.
    if (this.lastNoAstroDarkness) {
      const darkness = document.createElement('div');
      darkness.className = 'targets-darkness-line';
      markPiece(darkness, { kind: 'helper', key: 'targets.results.noAstroDarkness' });
      darkness.setAttribute('role', 'status');
      const icon = document.createElement('span');
      icon.className = 'targets-darkness-icon';
      icon.innerHTML = moonSvg;
      const text = document.createElement('span');
      text.textContent = t('targets.results.noAstroDarkness', {
        start: formatTime(this.lastNoAstroDarkness.start),
        end: formatTime(this.lastNoAstroDarkness.end),
      });
      darkness.append(icon, text);
      el.appendChild(darkness);
    }

    pageSlice.forEach((s, i) => {
      const absoluteIndex = this.currentPage * pageSize + i;
      if (absoluteIndex === sortedTargets.length) {
        const title = document.createElement('h3');
        title.className = 'targets-outside-title';
        title.textContent = t('targets.outside.title', { n: sortedOutside.length });
        markPiece(title, { kind: 'section-header', key: 'targets.outside.title' });
        el.appendChild(title);
      }
      el.appendChild(
        this.buildTargetCard(s, this.lastPreset!, sorted, absoluteIndex, pageSize, navigate),
      );
    });
  }

  // ─── Target card ───────────────────────────────────────────────────────────

  /**
   * Title/chips/rating + meta stats + integration recipe for a target
   * suggestion — shared by the results-card (`moon: null`, unchanged look)
   * Used by the results card. The trajectory popup uses its own
   * `buildTrajectoryPopupMeta` instead — a wide one-line layout without the
   * title (already in the popup's header) or max-altitude/transit (already
   * shown on the chart), so the two intentionally diverge rather than share
   * a single over-flagged method.
   */
  private buildTargetInfoBlock(
    s: TargetSuggestion,
    preset: ReturnType<typeof buildGearPreset>,
  ): HTMLElement {
    const block = document.createElement('div');
    const { dso } = s;
    // Multiple/double stars are point-like visual targets: no imaging recipe, no FOV fit,
    // no difficulty — the type chip shows the multiplicity instead.
    const isMS = dso.type === 'MS';
    const recipe = isMS ? null : recommendRecipe(dso, preset);

    const header = document.createElement('div');
    header.className = 'target-card-header';
    const titleRow = document.createElement('div');
    titleRow.className = 'target-card-title-row';
    const titleEl = document.createElement('div');
    titleEl.className = 'target-card-title';
    const bestName = dso.displayName || dso.catalogs[0] || dso.id;
    let fullVisibleName = bestName;
    if (dso.displayName) {
      titleEl.appendChild(
        Object.assign(document.createElement('span'), { textContent: dso.displayName }),
      );
      const primaryId = dso.catalogs[0] || dso.id;
      const idSpan = document.createElement('span');
      idSpan.className = 'target-card-catalog-id';
      idSpan.textContent = ' ' + primaryId;
      titleEl.appendChild(idSpan);
      fullVisibleName = `${dso.displayName} ${primaryId}`;
    } else {
      titleEl.textContent = bestName;
    }
    // Lead with the full (untruncated) visible name — the title/id can be cut
    // by the card's ellipsis — then the "also known as" cross-references.
    const otherNames = dso.catalogs.slice(dso.displayName ? 1 : 1);
    titleEl.title =
      otherNames.length > 0
        ? `${fullVisibleName}\n${t('dso.alsoKnownAs')}: ${otherNames.join(' · ')}`
        : fullVisibleName;
    titleRow.appendChild(titleEl);
    if (dso.rating !== null) {
      const ratingEl = document.createElement('div');
      ratingEl.className = 'target-card-rating';
      // A multiple star at 0★ is unresolvable with the current setup — explain why.
      ratingEl.title =
        isMS && dso.rating === 0
          ? t('targets.tooltips.multipleUnresolvable')
          : t('targets.tooltips.rating');
      ratingEl.textContent = '★'.repeat(dso.rating) + '☆'.repeat(5 - dso.rating);
      markPiece(ratingEl, { kind: 'rating' });
      titleRow.appendChild(ratingEl);
    }
    header.appendChild(titleRow);

    const chipsRow = document.createElement('div');
    chipsRow.className = 'target-card-chips';
    const typeEl = document.createElement('div');
    typeEl.className = 'target-card-type';
    // Multiple stars show their multiplicity (e.g. "Binary · 34.3″") in place of a type.
    typeEl.textContent =
      isMS && dso.multiplicity ? formatMultiplicity(dso.multiplicity) : dsoTypeLabel(dso.type);
    markPiece(typeEl, { kind: 'badge', value: 'type' });
    chipsRow.appendChild(typeEl);
    if (dso.constellation) {
      const constEl = document.createElement('div');
      constEl.className = 'target-card-const';
      constEl.textContent = dso.constellation.toUpperCase();
      const constInfo = getConstellationInfos().find((c) => c.id === dso.constellation);
      if (constInfo) constEl.title = constInfo.name;
      markPiece(constEl, { kind: 'badge', value: 'constellation' });
      chipsRow.appendChild(constEl);
    }
    // Larger than a smart telescope's frame, within its mosaic mode: the user enlarges the frame to suit. The short
    // label keeps it on the chips' row; the full wording is its tooltip.
    if (s.needsMosaic) {
      chipsRow.appendChild(
        markPiece(
          Object.assign(document.createElement('div'), {
            className: 'targets-card-mosaic',
            textContent: t('targets.mosaic'),
            title: t('targets.mosaicRecommended'),
          }),
          { kind: 'badge', value: 'mosaic' },
        ),
      );
    }
    header.appendChild(chipsRow);
    // Outside the search's criteria: the card is dimmed, with one warning chip per criterion missed under the chips.
    const outside = s.outside ? outsideLabels(s, this.lastAltRange) : [];
    if (outside.length) {
      titleRow.classList.add('targets-card-dim');
      chipsRow.classList.add('targets-card-dim');
      const warnRow = document.createElement('div');
      warnRow.className = 'target-card-chips';
      for (const label of outside) {
        warnRow.appendChild(
          markPiece(
            Object.assign(document.createElement('div'), {
              className: 'targets-card-warn',
              textContent: label,
            }),
            { kind: 'badge', record: label },
          ),
        );
      }
      header.appendChild(warnRow);
    }
    block.appendChild(header);

    const meta = document.createElement('div');
    meta.className = 'target-card-meta';
    meta.appendChild(
      this.metaItem(
        t('targets.results.maxAlt'),
        formatAlt(s.maxAltDeg),
        t('targets.tooltips.maxAlt'),
        'targets.results.maxAlt',
      ),
    );
    meta.appendChild(
      this.metaItem(
        t('targets.results.bestTime'),
        formatTime(s.bestTimeUtc),
        t('targets.tooltips.bestTime'),
        'targets.results.bestTime',
      ),
    );
    if (dso.mag !== null)
      meta.appendChild(
        this.metaItem(
          'Mag',
          dso.mag.toFixed(1),
          t('targets.tooltips.mag'),
          'targets.sort.magnitude',
        ),
      );
    if (dso.majAxis)
      meta.appendChild(
        this.metaItem(
          t('targets.results.size'),
          formatArcmin(dso.majAxis),
          t('targets.tooltips.size'),
          'targets.results.size',
        ),
      );
    block.appendChild(meta);
    if (outside.length) meta.classList.add('targets-card-dim');

    const meta2 = document.createElement('div');
    meta2.className = 'target-card-meta';
    if (dso.difficulty !== null) {
      const diffEl = this.metaItem(
        t('targets.sort.difficulty'),
        '◆'.repeat(dso.difficulty) + '◇'.repeat(5 - dso.difficulty),
        t('targets.tooltips.difficulty'),
        'targets.sort.difficulty',
      );
      diffEl.querySelector('.target-meta-value')!.className =
        'target-meta-value target-card-difficulty';
      meta2.appendChild(diffEl);
    }
    meta2.appendChild(
      this.metaItem(
        t('targets.results.score'),
        `${Math.round(s.score * 100)}%`,
        t('targets.tooltips.score'),
        'targets.results.score',
      ),
    );
    // FOV fit is meaningless for a point-like star.
    if (!isMS)
      meta2.appendChild(
        this.metaItem(
          t('targets.results.fov'),
          `${Math.round(s.fovFitScore * 100)}%`,
          t('targets.tooltips.fov'),
          'targets.results.fov',
        ),
      );
    block.appendChild(meta2);
    if (outside.length) meta2.classList.add('targets-card-dim');

    // Imaging recipe (total integration + per-filter breakdown) — omitted for visual
    // doubles, which have no recipe (`recipe` is null for multiple-star cards).
    block.appendChild(this.buildRecipeBlock(recipe));

    return block;
  }

  /**
   * Indicative total integration time + collapsible per-filter breakdown.
   * Returns an empty fragment when `recipe` is null (visual doubles have no
   * recipe). Shared by the results card and the trajectory popup so the two
   * don't duplicate this rendering.
   */
  private buildRecipeBlock(recipe: ReturnType<typeof recommendRecipe> | null): DocumentFragment {
    const frag = document.createDocumentFragment();
    if (!recipe) return frag;

    const totalEl = document.createElement('div');
    totalEl.className = 'target-integration-total';
    totalEl.textContent = `${t('targets.results.integrationTotal')}: ${formatHours(recipe.totalHours)}`;
    markPiece(totalEl, { kind: 'fact', key: 'targets.results.integrationTotal' });
    frag.appendChild(totalEl);

    const details = document.createElement('details');
    details.className = 'target-details';
    const summary = document.createElement('summary');
    summary.textContent = t('targets.results.filtersTitle');
    markPiece(summary, { kind: 'fold', key: 'targets.results.filtersTitle' });
    details.appendChild(summary);
    const filterList = document.createElement('div');
    filterList.className = 'target-filter-list';
    for (const f of recipe.filters) {
      const row = document.createElement('div');
      row.className = 'target-filter-row';
      markPiece(row, { kind: 'line' });
      const badge = createFilterBadge(f.name);
      const detail = document.createElement('span');
      detail.className = 'target-filter-detail';
      detail.textContent = `${f.count} × ${f.subSeconds}s = ${formatHours(f.hours)}`;
      row.appendChild(badge);
      row.appendChild(detail);
      filterList.appendChild(row);
    }
    details.appendChild(filterList);
    frag.appendChild(details);
    return frag;
  }

  /**
   * The three per-target action buttons — open on map, edit (catalogued DSOs
   * only, null for multiple stars), add to/remove from plan — shared by the
   * results card and the trajectory popup. Callers that are themselves a
   * modal (the trajectory popup) should chain an extra close on `navBtn`'s
   * and `editBtn`'s click (both navigate away from the current view); the
   * results card isn't a modal, so it doesn't need to. `planBtn` never closes
   * anything here or on the card — it's a lightweight toggle with toast
   * feedback, not a navigation.
   */
  private buildTargetActionButtons(
    dso: DSO,
    isMS: boolean,
  ): {
    navBtn: HTMLButtonElement;
    editBtn: HTMLButtonElement | null;
    planBtn: HTMLButtonElement;
  } {
    const navBtn = this.iconActionBtn(mapPinSvg, 'targets.results.openOnMap');
    navBtn.addEventListener('click', () => {
      this.onNavigate(dso.ra, dso.dec, this.prefs.setupId);
      this.uiStore.closeTargetsOverlay();
    });

    // Editing applies only to catalogued DSOs, not synthetic multiple-star targets.
    const editBtn = isMS ? null : this.iconActionBtn(penSvg, 'dso.edit');
    editBtn?.addEventListener('click', () => {
      this.onEditDSO?.(dso);
    });

    const planBtn = this.iconActionBtn(listPlusSvg, 'targets.plan.addToPlan');
    if (!isMS) {
      planBtn.setAttribute('data-plan-dso', dso.id);
      this.refreshPlanBtnState(planBtn, dso.id);
    }
    planBtn.addEventListener('click', () => {
      // Opened from a specific plan's "Find targets" button: add/remove straight
      // from that plan, no picker needed. Opened generically (e.g. from the Sky
      // map, no plan context) falls back to the full plan picker.
      const ctxPlanId = this.uiStore.targetsOverlayPlanId;
      const ctxPlan = ctxPlanId ? this.plansStore.plans.find((p) => p.id === ctxPlanId) : null;
      if (isMS) {
        // A multiple star isn't in the DSO catalog: add it as a custom-location entry at
        // its coords (it then lists as the star's name via the nearest-named-star rule).
        if (ctxPlan) {
          this.plansStore.addCustomEntry(ctxPlan.id, dso.ra, dso.dec).then(() => {
            showToast({
              message: t('targets.plan.addedToPlan', { name: ctxPlan.name }),
              type: 'info',
              duration: 2000,
            });
          });
        } else {
          this.openPlanPicker(planBtn, dso.id, { ra: dso.ra, dec: dso.dec });
        }
        return;
      }
      if (ctxPlan) {
        const wasIn = this.plansStore.isInPlan(dso.id, ctxPlan.id);
        this.plansStore.toggleEntry(ctxPlan.id, dso.id).then(() => {
          this.refreshPlanBtnState(planBtn, dso.id);
          showToast({
            message: t(wasIn ? 'targets.plan.removedFromPlan' : 'targets.plan.addedToPlan', {
              name: ctxPlan.name,
            }),
            type: 'info',
            duration: 2000,
          });
        });
      } else {
        this.openPlanPicker(planBtn, dso.id);
      }
    });

    return { navBtn, editBtn, planBtn };
  }

  private buildTargetCard(
    s: TargetSuggestion,
    preset: ReturnType<typeof buildGearPreset>,
    sorted: TargetSuggestion[],
    absoluteIndex: number,
    pageSize: number,
    navigate: (page: number) => void,
  ): HTMLElement {
    const card = document.createElement('div');
    card.className = 'target-card';
    const { dso } = s;
    markPiece(card, { kind: 'target-card', record: dso.id });
    const isMS = dso.type === 'MS';
    card.appendChild(this.buildTargetInfoBlock(s, preset));

    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'target-actions-row';

    const trajBtn = this.iconActionBtn(trajectorySvg, 'targets.results.trajectory');
    trajBtn.addEventListener('click', () => {
      this.openTrajectoryPopup(sorted, absoluteIndex, pageSize, navigate);
    });

    const { navBtn, editBtn, planBtn } = this.buildTargetActionButtons(dso, isMS);

    actionsDiv.appendChild(navBtn);
    if (editBtn) actionsDiv.appendChild(editBtn);
    actionsDiv.appendChild(planBtn);
    actionsDiv.appendChild(trajBtn);
    card.appendChild(actionsDiv);

    return card;
  }

  /**
   * Stats row for the trajectory popup (plus an optional actions group
   * pinned to the right — the popup passes its nav/edit/plan buttons here,
   * matching the results card), followed by the integration recipe.
   * Type/constellation chips and the rating now live in the popup's own
   * header (beside the title), and there's no max-altitude/transit (already
   * shown on the chart above/below this block) — this is deliberately not
   * `buildTargetInfoBlock`, which is a narrow stacked column built for the
   * results-card grid and doesn't fit a wide modal.
   */
  private buildTrajectoryPopupMeta(
    s: TargetSuggestion,
    preset: ReturnType<typeof buildGearPreset>,
    moon: MoonOverlay | null,
    actionsEl: HTMLElement | null,
  ): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'flex flex-col gap-4';
    const { dso } = s;
    const isMS = dso.type === 'MS';
    const recipe = isMS ? null : recommendRecipe(dso, preset);

    // Stats can wrap onto a second line on their own; the actions group
    // stays pinned to the right on the row's first line either way.
    const row = document.createElement('div');
    row.className = 'flex items-center justify-between gap-6';
    const statsGroup = document.createElement('div');
    statsGroup.className = 'flex flex-wrap items-center gap-6 min-w-0';
    row.appendChild(statsGroup);

    if (dso.mag !== null)
      statsGroup.appendChild(
        this.metaItem(
          'Mag',
          dso.mag.toFixed(1),
          t('targets.tooltips.mag'),
          'targets.sort.magnitude',
        ),
      );
    if (dso.majAxis)
      statsGroup.appendChild(
        this.metaItem(
          t('targets.results.size'),
          formatArcmin(dso.majAxis),
          t('targets.tooltips.size'),
          'targets.results.size',
        ),
      );
    if (dso.difficulty !== null) {
      const diffEl = this.metaItem(
        t('targets.sort.difficulty'),
        '◆'.repeat(dso.difficulty) + '◇'.repeat(5 - dso.difficulty),
        t('targets.tooltips.difficulty'),
        'targets.sort.difficulty',
      );
      diffEl.querySelector('.target-meta-value')!.className =
        'target-meta-value target-card-difficulty';
      statsGroup.appendChild(diffEl);
    }
    statsGroup.appendChild(
      this.metaItem(
        t('targets.results.score'),
        `${Math.round(s.score * 100)}%`,
        t('targets.tooltips.score'),
        'targets.results.score',
      ),
    );
    if (!isMS)
      statsGroup.appendChild(
        this.metaItem(
          t('targets.results.fov'),
          `${Math.round(s.fovFitScore * 100)}%`,
          t('targets.tooltips.fov'),
          'targets.results.fov',
        ),
      );
    if (moon) {
      const moonSep = this.moonSepMetaItem(
        moonSeparationAt(dso.ra, dso.dec, s.bestTimeUtc),
        moon.illum,
      );
      if (moonSep) statsGroup.appendChild(moonSep);
    }

    if (actionsEl) row.appendChild(actionsEl);

    wrap.appendChild(row);
    wrap.appendChild(this.buildRecipeBlock(recipe));
    return wrap;
  }

  /**
   * Trajectory popup for a results-list target: the same info block + chart
   * as a plan-details row (view-only, one at a time so the chart can be
   * taller), with prev/next stepping across the whole sorted result set
   * (crossing result-page boundaries). Closing the popup pages the results
   * list to whichever page the last-viewed result lives on.
   */
  private openTrajectoryPopup(
    sorted: TargetSuggestion[],
    absoluteIndex: number,
    pageSize: number,
    navigate: (page: number) => void,
  ): void {
    let idx = absoluteIndex;

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    const modal = document.createElement('div');
    modal.className = 'modal';
    // Wider than the default `.modal` (960px): the header now carries the
    // title plus type/constellation chips and rating on one row, and the
    // stats row below needs room too. Inline style, not a `max-w-[…]`
    // utility class — `.modal`'s own `max-width` in the legacy style.css has
    // equal specificity and wins the cascade depending on stylesheet load
    // order, so a class-based override isn't reliable here (same reason the
    // chart height below uses an inline style instead of an arbitrary-value
    // class).
    modal.style.maxWidth = '1100px';

    const header = document.createElement('div');
    header.className = 'modal-header';
    // Title row (name + chips + rating, rebuilt each render) above the aka
    // line (rebuilt each render, only present when other catalog ids exist).
    const titleWrap = document.createElement('div');
    titleWrap.className = 'flex flex-col gap-1 flex-1 min-w-0';
    const closeBtn = document.createElement('button');
    closeBtn.className = 'modal-close';
    closeBtn.innerHTML = '&times;';
    markPiece(closeBtn, { kind: 'close-button' });
    header.appendChild(titleWrap);
    header.appendChild(closeBtn);

    const body = document.createElement('div');
    body.className = 'modal-body flex flex-col gap-4 p-7';

    const infoSlot = document.createElement('div');
    infoSlot.className = 'flex flex-col gap-4';

    // Arrows flank the chart specifically (not the whole info+chart stack) so
    // they stay vertically centered on the thing being paged through, the
    // same way the gallery carousel centers on its photo.
    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'gallery-carousel-btn gallery-carousel-prev';
    prevBtn.innerHTML = '&#8249;';
    prevBtn.title = t('targets.results.prevResult');
    prevBtn.setAttribute('aria-label', t('targets.results.prevResult'));
    markPiece(prevBtn, { kind: 'icon-button', key: 'targets.results.prevResult' });

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'gallery-carousel-btn gallery-carousel-next';
    nextBtn.innerHTML = '&#8250;';
    nextBtn.title = t('targets.results.nextResult');
    nextBtn.setAttribute('aria-label', t('targets.results.nextResult'));
    markPiece(nextBtn, { kind: 'icon-button', key: 'targets.results.nextResult' });

    const chartBox = document.createElement('div');
    chartBox.className = 'relative';
    // The arrows are absolutely positioned at left:16/right:16 of this box
    // (the shared `.gallery-carousel-btn` rule — same as the gallery's own
    // arrows). At ~50px wide that reaches to ~66px from each edge, which
    // would sit on top of the chart's axis labels and curve if the chart
    // filled the box edge-to-edge. Reserving 80px of blank padding here
    // keeps the arrows over empty space instead of over plotted content.
    chartBox.style.paddingLeft = '80px';
    chartBox.style.paddingRight = '80px';
    // In-flow children (unlike the absolutely-positioned arrows) share the
    // 80px padding above, so the timeline row's start/end labels line up
    // with the chart's x-axis ends below without any extra spacer math.
    const timelineSlot = document.createElement('div');
    const chartSlot = document.createElement('div');
    chartBox.appendChild(prevBtn);
    chartBox.appendChild(timelineSlot);
    chartBox.appendChild(chartSlot);
    chartBox.appendChild(nextBtn);

    body.appendChild(infoSlot);
    body.appendChild(chartBox);
    modal.appendChild(header);
    modal.appendChild(body);
    backdrop.appendChild(modal);

    const render = (): void => {
      const s = sorted[idx];
      const { dso } = s;
      const isMS = dso.type === 'MS';

      // Title + type/constellation chips + rating on one row, aka-line
      // below — rebuilt fresh each render (same pattern as infoSlot/chartSlot
      // below). `buildTrajectoryPopupMeta` never renders any of this.
      markPiece(modal, { kind: 'dialog', record: dso.id });
      titleWrap.innerHTML = '';
      const titleRow = document.createElement('div');
      titleRow.className = 'flex items-center gap-3 flex-wrap';

      const nameEl = document.createElement('h2');
      const nameSpan = document.createElement('span');
      nameSpan.textContent = dso.displayName || dso.catalogs[0] || dso.id;
      nameEl.appendChild(nameSpan);
      if (dso.displayName) {
        const idSpan = document.createElement('span');
        idSpan.className = 'target-card-catalog-id';
        // Leading space: nameEl is a plain (non-flex) h2 now that it sits
        // beside the type/constellation chips in a flex row of its own, so
        // there's no flex `gap` to space these two inline spans apart.
        idSpan.textContent = ' ' + (dso.catalogs[0] || dso.id);
        nameEl.appendChild(idSpan);
      }
      titleRow.appendChild(nameEl);

      const typeEl = document.createElement('div');
      typeEl.className = 'target-card-type';
      typeEl.textContent =
        isMS && dso.multiplicity ? formatMultiplicity(dso.multiplicity) : dsoTypeLabel(dso.type);
      markPiece(typeEl, { kind: 'badge', value: 'type' });
      titleRow.appendChild(typeEl);

      if (dso.constellation) {
        const constEl = document.createElement('div');
        constEl.className = 'target-card-const';
        constEl.textContent = dso.constellation.toUpperCase();
        const constInfo = getConstellationInfos().find((c) => c.id === dso.constellation);
        if (constInfo) constEl.title = constInfo.name;
        markPiece(constEl, { kind: 'badge', value: 'constellation' });
        titleRow.appendChild(constEl);
      }

      if (dso.rating !== null) {
        const ratingEl = document.createElement('div');
        ratingEl.className = 'target-card-rating';
        ratingEl.title =
          isMS && dso.rating === 0
            ? t('targets.tooltips.multipleUnresolvable')
            : t('targets.tooltips.rating');
        ratingEl.textContent = '★'.repeat(dso.rating) + '☆'.repeat(5 - dso.rating);
        markPiece(ratingEl, { kind: 'rating' });
        titleRow.appendChild(ratingEl);
      }

      titleWrap.appendChild(titleRow);
      const otherNames = dso.catalogs.slice(1);
      if (otherNames.length > 0) {
        const akaLine = document.createElement('div');
        akaLine.className = 'text-small text-dim font-normal';
        markPiece(akaLine, { kind: 'helper', key: 'dso.alsoKnownAs' });
        akaLine.textContent = `${t('dso.alsoKnownAs')}: ${otherNames.join(' · ')}`;
        titleWrap.appendChild(akaLine);
      }

      const loc = this.lastLocation!;
      const win = nightWindow(loc, this.lastDateNight!);
      const curve = sampleAltCurve(dso.ra, dso.dec, loc.latDeg, loc.lonDeg, win.start, win.end, 10);
      const moon = buildMoonOverlay(loc, win, this.prefs.showMoon !== false);

      // Same three actions as the results card, on the right of the stats
      // row. Nav/edit both navigate away from this view, so — unlike the
      // card, which isn't a modal — they also close this popup; add-to-plan
      // is a lightweight toggle and stays open, same as the card.
      const {
        navBtn: popupNavBtn,
        editBtn: popupEditBtn,
        planBtn: popupPlanBtn,
      } = this.buildTargetActionButtons(dso, isMS);
      popupNavBtn.addEventListener('click', close);
      popupEditBtn?.addEventListener('click', close);
      const actionsGroup = document.createElement('div');
      actionsGroup.className = 'flex items-center gap-2 shrink-0';
      actionsGroup.appendChild(popupNavBtn);
      if (popupEditBtn) actionsGroup.appendChild(popupEditBtn);
      actionsGroup.appendChild(popupPlanBtn);

      infoSlot.innerHTML = '';
      infoSlot.appendChild(this.buildTrajectoryPopupMeta(s, this.lastPreset!, moon, actionsGroup));
      infoSlot.appendChild(this.buildChartToggles(render));

      // Night start/end + moon rise/set, aligned to the chart's x-axis —
      // same row (and overlap-prevention via `spaceMoonMarkers`) as plan
      // details, paired here with a gutter spacer instead of the plan row's
      // own spacers so it lines up with this popup's chart layout.
      timelineSlot.innerHTML = '';
      const timelineRow = document.createElement('div');
      timelineRow.className = 'flex items-end gap-3 pb-1';
      const gutterSpacer = document.createElement('span');
      gutterSpacer.className = `${TargetsView.axisGutterWidth(moon)} shrink-0`;
      timelineRow.append(gutterSpacer, this.buildTimelineChartArea(win, loc, moon));
      timelineSlot.appendChild(timelineRow);

      chartSlot.innerHTML = '';
      chartSlot.appendChild(this.buildPlanChart(curve, win, s.bestTimeUtc, moon, 340));

      prevBtn.disabled = idx <= 0;
      nextBtn.disabled = idx >= sorted.length - 1;
    };

    const step = (delta: number): void => {
      const next = Math.max(0, Math.min(sorted.length - 1, idx + delta));
      if (next === idx) return;
      idx = next;
      render();
    };
    prevBtn.addEventListener('click', () => step(-1));
    nextBtn.addEventListener('click', () => step(1));

    const close = (): void => {
      backdrop.remove();
      document.removeEventListener('keydown', onKey);
      const finalPage = Math.floor(idx / pageSize);
      if (finalPage !== this.currentPage) navigate(finalPage);
    };
    closeBtn.addEventListener('click', close);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });

    const onKey = (e: KeyboardEvent): void => {
      // Stop here — the underlying Targets overlay is itself a BaseModal.vue
      // with its own window-level Escape handler; without this, closing the
      // popup on Escape also closes the overlay behind it.
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      )
        return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        step(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        step(1);
      }
    };
    document.addEventListener('keydown', onKey);

    render();
    document.body.appendChild(backdrop);
  }

  /** A square icon-only action button (`btn-icon`) holding an inline SVG. */
  private iconActionBtn(svg: string, titleKey: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-icon target-icon-btn';
    btn.title = t(titleKey);
    btn.setAttribute('aria-label', btn.title);
    markPiece(btn, { kind: 'icon-button', key: titleKey });
    btn.innerHTML = svg;
    return btn;
  }

  /** Empty-target-list state for a plan: message + a "Find targets" CTA that
   * opens the overlay scoped to this plan. */
  private buildPlanEmptyState(plan: Plan): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'targets-empty flex flex-col items-center gap-3';
    markPiece(wrap, { kind: 'empty', key: 'targets.plan.empty' });
    const msg = document.createElement('div');
    msg.textContent = t('targets.plan.empty');
    wrap.appendChild(msg);
    const cta = document.createElement('button');
    cta.type = 'button';
    cta.className = 'btn-action inline-flex items-center gap-2';
    markPiece(cta, { kind: 'button', key: 'targets.findTargets' });
    cta.innerHTML = `<span class="w-4 h-4 inline-flex">${targetSvg}</span>`;
    cta.appendChild(document.createTextNode(t('targets.findTargets')));
    cta.addEventListener('click', () => this.uiStore.openTargetsOverlay(plan.id));
    wrap.appendChild(cta);
    return wrap;
  }

  /** Highlight the plan-list button when the DSO is already in at least one plan. */
  private refreshPlanBtnState(btn: HTMLButtonElement, dsoId: string): void {
    // Only a current plan counts: an archived one is out of every picker.
    const inPlan = this.plansStore.plansContaining(dsoId).some((p) => !p.archived);
    btn.classList.toggle('bg-[var(--accent-fill-sm)]', inPlan);
  }

  /** A label and its value. `key`: the translation key that names it among the facts beside it. */
  private metaItem(label: string, value: string, tooltip: string, key: string): HTMLElement {
    const el = document.createElement('div');
    el.className = 'target-meta-item';
    markPiece(el, { kind: 'fact', key });
    el.title = tooltip;
    const l = document.createElement('span');
    // Labels stay on a single line — a wrapped label misaligns the meta grid.
    l.className = 'target-meta-label whitespace-nowrap';
    l.textContent = label;
    const v = document.createElement('span');
    v.className = 'target-meta-value';
    v.textContent = value;
    el.appendChild(l);
    el.appendChild(v);
    return el;
  }

  /**
   * Moon-distance meta item, coloured by `moonDangerLevel` (separation + phase).
   * Returns null when there is no separation to show (moon overlay off / never rises).
   */
  private moonSepMetaItem(sepDeg: number | null, illum: number): HTMLElement | null {
    if (sepDeg == null) return null;
    const rating = moonSeparationRating(sepDeg, illum);
    // Lead with an adjective so the number reads as a distance from the target,
    // e.g. "Close (34°)" / "Far (109°)".
    const item = this.metaItem(
      t('targets.plan.moonSeparation'),
      `${t(rating.labelKey)} (${formatAlt(sepDeg)})`,
      t('targets.plan.moonSeparationHelp'),
      'targets.plan.moonSeparation',
    );
    const value = item.querySelector('.target-meta-value') as HTMLElement;
    // Inline style (not a utility class): `.target-meta-value` sets its own colour
    // and would win the cascade tie by source order, so set it directly here.
    value.style.color = `var(${rating.colorToken})`;
    // The "Moon distance" value ("Medium (67°)") is longer than most — keep it
    // on one line too (labels are already nowrap via metaItem).
    value.classList.add('whitespace-nowrap');
    return item;
  }

  // ─── My Plans (night plans) ─────────────────────────────────────────────────

  /** Observer for a given observation night ISO date (falls back to the global date / today). */
  /**
   * Open the sky map zoomed to fit a whole mosaic: selects the mosaic's plan,
   * shows the frames, and zooms using the mosaic's overall envelope (cols × rows
   * tiles) as the frame for the scale calculation — so the entire mosaic fits.
   */
  private async navigateToMosaic(
    planId: string,
    mosaic: PlanMosaic,
    setupId: string | null,
  ): Promise<void> {
    this.fovFramesStore.setSelection({ kind: 'plan', planId });
    this.fovFramesStore.setFramesVisible(true);
    const preset = await this.planPreset(setupId);
    let scale: number;
    if (preset) {
      const { wDeg: tileW, hDeg: tileH } = fovDeg(preset);
      const env = outlineFromGrid(mosaic.cols, mosaic.rows, tileW, tileH, mosaic.overlapPct);
      const view = this.skyMap.getView();
      scale = computeFovTargetScale(
        env.wDeg,
        env.hDeg,
        mosaic.centerDec,
        getHemisphere(),
        Math.min(view.width, view.height),
      );
    } else {
      scale = Math.max(this.skyMap.getView().scale, 400);
    }
    this.uiStore.switchView('skymap');
    this.skyMap.navigateTo(mosaic.centerRa, mosaic.centerDec, scale);
    this.fovFramesStore.requestPopupOpen();
  }

  /** The gear lists a setup id is resolved against (the resolution itself is `presetForSetupId` / `resolveSetupById` in core). */
  private async loadGearLists(): Promise<GearLists> {
    const [setups, telescopes, cameras, accessories] = await Promise.all([
      getGearSetups(),
      getTelescopes(),
      getCameras(),
      getAccessories(),
    ]);
    return { setups, telescopes, cameras, accessories };
  }

  /** Resolve a gear setup id to a {@link GearPreset} (telescope+camera+accessory). */
  private async planPreset(setupId: string | null): Promise<GearPreset | null> {
    if (!setupId) return null;
    try {
      return presetForSetupId(setupId, await this.loadGearLists());
    } catch (err) {
      reportUnknownRendererError('plan_preset_failed', err, { setupId });
      return null;
    }
  }

  /** Resolve a gear setup id to its name + raw telescope/camera/accessory (for the PDF summary). */
  private async resolvePlanSetup(setupId: string | null): Promise<{
    name: string;
    tel: TelescopeData;
    cam: CameraData;
    acc: AccessoryData | null;
  } | null> {
    if (!setupId) return null;
    try {
      return resolveSetupById(setupId, await this.loadGearLists());
    } catch (err) {
      reportUnknownRendererError('plan_setup_resolve_failed', err, { setupId });
      return null;
    }
  }

  private defaultPlanName(): string {
    return defaultPlanName(this.prefs.lastDateISO ?? todayISO(), t);
  }

  /**
   * Toggle a tooltip listing each mosaic panel's computable metadata (max
   * altitude, angle, centre RA/Dec). The table scrolls when a mosaic has many
   * panels so the popup never overflows the viewport.
   */
  private showMosaicPanelDetails(
    anchor: HTMLElement,
    plan: Plan,
    mosaic: PlanMosaic,
    loc: ObserverLocation,
    win: { start: Date; end: Date },
  ): void {
    const tiles = plan.entries
      .filter((e) => e.mosaicId === mosaic.id && e.ra != null && e.dec != null)
      .sort((a, b) => a.position - b.position);

    showCustomTooltip(anchor, (tip) => {
      markPiece(tip, { kind: 'popover', key: 'targets.plan.panelDetailsTitle' });
      const heading = document.createElement('h3');
      markPiece(heading, { kind: 'section-header', key: 'targets.plan.panelDetailsTitle' });
      heading.textContent = t('targets.plan.panelDetailsTitle');
      tip.appendChild(heading);

      // Scroll wrapper — bounded to the viewport so long mosaics stay usable.
      const scroll = document.createElement('div');
      scroll.className = 'max-h-[50vh] overflow-y-auto';
      const table = document.createElement('table');
      table.className = 'dso-info-table';

      const headers = [
        t('targets.plan.panelColumn'),
        t('targets.results.maxAlt'),
        t('fovOverlay.angleLabel'),
        'RA',
        'Dec',
      ];
      const thead = document.createElement('thead');
      const htr = document.createElement('tr');
      markPiece(htr, { kind: 'section-header', key: 'targets.plan.panelColumn' });
      for (const h of headers) {
        const th = document.createElement('th');
        th.className = 'text-left text-dim font-medium pr-4 pb-1 whitespace-nowrap';
        th.textContent = h;
        htr.appendChild(th);
      }
      thead.appendChild(htr);
      table.appendChild(thead);

      const tbody = document.createElement('tbody');
      tiles.forEach((e, i) => {
        const { maxAltDeg } = maxAltDuringWindow(
          e.ra!,
          e.dec!,
          loc.latDeg,
          loc.lonDeg,
          win.start,
          win.end,
          10,
        );
        const cells = [
          String(i + 1),
          formatAlt(maxAltDeg),
          formatPaDeg(e.paDeg ?? mosaic.paDeg),
          formatRA(e.ra!),
          formatDec(e.dec!),
        ];
        const tr = document.createElement('tr');
        markPiece(tr, { kind: 'line' });
        for (const c of cells) {
          const td = document.createElement('td');
          td.className = 'pr-4 text-secondary whitespace-nowrap';
          td.textContent = c;
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      scroll.appendChild(table);
      tip.appendChild(scroll);
    });
  }

  /** Inline-edit a plan name in place (swaps the header label for an input). */
  private startRenamePlan(plan: { id: string; name: string }, nameEl: HTMLElement): void {
    const input = document.createElement('input');
    input.type = 'text';
    input.value = plan.name;
    input.className =
      'flex-1 min-w-0 bg-[var(--bg-input)] border border-subtle text-bright text-sub font-medium px-2 py-1 rounded-sm focus:outline-none focus:border-focus';
    markPiece(input, { kind: 'field', key: 'targets.plan.rename' });
    input.addEventListener('click', (e) => e.stopPropagation());

    let done = false;
    const finish = async (save: boolean) => {
      if (done) return;
      done = true;
      const v = input.value.trim();
      if (save && v && v !== plan.name) {
        plan.name = v;
        nameEl.textContent = v;
        await this.plansStore.renamePlan(plan.id, v);
      }
      input.replaceWith(nameEl);
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        finish(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      }
    });
    input.addEventListener('blur', () => finish(true));

    nameEl.replaceWith(input);
    input.focus();
    input.select();
  }

  private buildPlansView(): HTMLElement {
    for (const unmount of this.planObservatoryPickers.splice(0)) unmount();
    const wrap = document.createElement('div');
    wrap.className = 'targets-plans flex flex-col gap-4 p-4';

    // Each plan carries its own observation night and gear setup (controls live
    // inside the plan section). The only control at the top picks the current or
    // the archived plans.
    const all = this.plansStore.plans;
    const archivedCount = all.filter((p) => p.archived).length;
    // Back to the current plans once the last archived one is unarchived or deleted.
    const showArchived = this.prefs.showArchivedPlans === true && archivedCount > 0;
    const plans = all.filter((p) => p.archived === showArchived);

    if (archivedCount > 0)
      wrap.appendChild(this.buildPlansScopeSwitch(showArchived, archivedCount));

    if (showArchived && plans.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'targets-empty';
      markPiece(empty, { kind: 'empty', key: 'targets.plan.noArchivedPlans' });
      empty.textContent = t('targets.plan.noArchivedPlans');
      wrap.appendChild(empty);
    } else if (plans.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'targets-empty flex flex-col items-center gap-3';
      markPiece(empty, { kind: 'empty', key: 'targets.plan.noPlans' });
      const msg = document.createElement('div');
      msg.textContent = t('targets.plan.noPlans');
      empty.appendChild(msg);
      const cta = document.createElement('button');
      cta.type = 'button';
      cta.className = 'btn-action inline-flex items-center gap-2';
      markPiece(cta, { kind: 'button', key: 'targets.findTargets' });
      cta.innerHTML = `<span class="w-4 h-4 inline-flex">${targetSvg}</span>`;
      cta.appendChild(document.createTextNode(t('targets.findTargets')));
      cta.addEventListener('click', () => this.uiStore.openTargetsOverlay(null));
      empty.appendChild(cta);
      wrap.appendChild(empty);
    } else {
      const accordion = document.createElement('div');
      accordion.className = 'targets-plan-accordion flex flex-col gap-2';
      for (const plan of plans) accordion.appendChild(this.buildPlanSection(plan));
      wrap.appendChild(accordion);
    }
    if (showArchived) return wrap;

    const newBtn = document.createElement('button');
    newBtn.type = 'button';
    newBtn.className = 'btn-action self-start';
    markPiece(newBtn, { kind: 'button', key: 'targets.plan.newPlan' });
    newBtn.textContent = '+ ' + t('targets.plan.newPlan');
    newBtn.addEventListener('click', async () => {
      await this.plansStore.createPlan(this.defaultPlanName());
      this.render();
    });
    wrap.appendChild(newBtn);

    return wrap;
  }

  /** Current / Archived choice above the plans list, as two filter chips (radio choices). */
  private buildPlansScopeSwitch(showArchived: boolean, archivedCount: number): HTMLElement {
    const group = document.createElement('div');
    group.className = 'flex items-center gap-2';
    group.setAttribute('role', 'radiogroup');
    const currentCount = this.plansStore.plans.length - archivedCount;
    const choices: [boolean, string][] = [
      [false, t('targets.plan.current', { n: currentCount })],
      [true, t('targets.plan.archived', { n: archivedCount })],
    ];
    for (const [archived, label] of choices) {
      const chip = document.createElement('label');
      chip.className = 'targets-type-chip';
      markPiece(chip, { kind: 'check-chip', value: archived ? 'archived' : 'current' });
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'plans-scope';
      input.className = 'sr-only';
      input.checked = archived === showArchived;
      input.addEventListener('change', () => {
        this.prefs.showArchivedPlans = archived;
        savePrefs(this.prefs);
        this.render();
      });
      chip.appendChild(input);
      chip.appendChild(document.createTextNode(label));
      group.appendChild(chip);
    }
    return group;
  }

  /** Archive or unarchive a plan; an archived plan's frames leave the sky map. */
  private setPlanArchived(plan: Plan, archived: boolean): void {
    this.plansStore.setPlanArchived(plan.id, archived);
    const sel = this.fovFramesStore.selection;
    if (archived && sel.kind === 'plan' && sel.planId === plan.id) {
      this.fovFramesStore.setSelection({ kind: 'free' });
    }
    this.render();
  }

  private buildPlanSection(plan: Plan): HTMLElement {
    const details = document.createElement('details');
    details.className =
      'targets-plan-section border border-solid border-[var(--border-accent)] rounded-md bg-card';
    markPiece(details, { kind: 'stored-row', record: plan.id });

    const summary = document.createElement('summary');
    summary.className = 'flex items-center gap-2 px-4 py-3 cursor-pointer select-none';
    markPiece(summary, { kind: 'section-header', record: plan.id });

    const nameWrap = document.createElement('span');
    nameWrap.className = 'flex-1 min-w-0 flex items-baseline gap-2';

    const nameEl = document.createElement('span');
    nameEl.className = 'min-w-0 text-bright text-sub font-medium truncate';
    nameEl.textContent = plan.name;

    const count = document.createElement('span');
    count.className = 'text-dim text-small shrink-0';
    markPiece(count, { kind: 'helper', key: 'targets.plan.itemCount' });
    const setCount = (n: number) => {
      count.textContent = `(${t('targets.plan.itemCount', { n })})`;
    };
    // A mosaic counts as one item (its tiles aren't listed individually).
    const itemCount = () => planItemCount(plan);
    setCount(itemCount());

    nameWrap.appendChild(nameEl);
    nameWrap.appendChild(count);
    const overdue = isPlanOverdue(plan);
    if (overdue) {
      const chip = document.createElement('span');
      chip.className = 'tag-chip status-warn shrink-0';
      markPiece(chip, { kind: 'badge', value: 'datePassed' });
      chip.textContent = t('targets.plan.datePassed');
      nameWrap.appendChild(chip);
    }

    // "Find targets" — summoned overlay, above the target list so it's reachable
    // without scrolling. Opened with this plan's id as context: picks made in the
    // overlay add straight into this plan.
    const findTargetsBtn = this.iconActionBtn(targetSvg, 'targets.findTargets');
    findTargetsBtn.classList.add('shrink-0');
    findTargetsBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.uiStore.openTargetsOverlay(plan.id);
    });

    const showOnMapBtn = this.iconActionBtn(mapPinSvg, 'targets.plan.showOnMap');
    showOnMapBtn.classList.add('shrink-0');
    showOnMapBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      // Select this plan in the FOV system, jump to the sky map, and open the
      // frame-manager popup on it.
      this.fovFramesStore.setSelection({ kind: 'plan', planId: plan.id });
      this.fovFramesStore.setFramesVisible(true);
      this.uiStore.switchView('skymap');
      this.fovFramesStore.requestPopupOpen();
    });

    const renameBtn = this.iconActionBtn(penSvg, 'targets.plan.rename');
    renameBtn.classList.add('shrink-0');
    renameBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.startRenamePlan(plan, nameEl);
    });
    const exportBtn = this.iconActionBtn(exportSvg, 'targets.plan.exportPdf');
    exportBtn.classList.add('shrink-0');
    const archiveBtn = plan.archived
      ? this.iconActionBtn(unarchiveSvg, 'targets.plan.unarchive')
      : this.iconActionBtn(archiveSvg, 'targets.plan.archive');
    archiveBtn.classList.add('shrink-0');
    archiveBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.setPlanArchived(plan, !plan.archived);
    });
    const deleteBtn = this.iconActionBtn(trashSvg, 'targets.plan.delete');
    deleteBtn.classList.add('shrink-0', 'btn-icon--danger');
    const more = this.buildPlanMore(details, [renameBtn, exportBtn, archiveBtn, deleteBtn]);

    summary.appendChild(nameWrap);
    // An archived plan is not offered for adding targets or framing on the map.
    if (!plan.archived) {
      summary.appendChild(findTargetsBtn);
      summary.appendChild(showOnMapBtn);
    }
    summary.appendChild(more);
    details.appendChild(summary);

    // Focus signal from the FOV popup's "open plan details": expand + scroll here.
    if (this.uiStore.pendingPlanFocusId === plan.id) {
      this.uiStore.pendingPlanFocusId = null;
      details.open = true;
      requestAnimationFrame(() => details.scrollIntoView({ block: 'start', behavior: 'smooth' }));
    }

    const body = document.createElement('div');
    body.className = 'targets-plan-body flex flex-col gap-3 px-4 pb-4';

    // ── Per-plan date + setup controls (each plan has its own night and gear) ──
    // Compact layout: each input hugs its label, with a wide gap between the two
    // groups for a clear separation (the shared form-row min-widths are dropped).
    const controls = document.createElement('div');
    controls.className = 'flex flex-wrap items-center gap-x-8 gap-y-2';

    const dateRow = document.createElement('div');
    dateRow.className = 'flex items-center gap-2';
    markPiece(dateRow, { kind: 'form-row', key: 'targets.date.label' });
    const dateLabel = document.createElement('label');
    dateLabel.className = 'text-base text-dim shrink-0';
    dateLabel.textContent = t('targets.date.label');
    const dateField = buildNightDateField(
      plan.nightOf ?? this.prefs.lastDateISO ?? todayISO(),
      (dateISO) => {
        plan.nightOf = dateISO;
        this.plansStore.updatePlanSettings(plan.id, dateISO, plan.setupId, plan.lat, plan.lon);
        // The "date passed" chip and line follow the new date.
        if (overdue !== isPlanOverdue(plan)) {
          this.uiStore.pendingPlanFocusId = plan.id;
          this.render();
          return;
        }
        renderTrajectories();
      },
    );
    dateRow.appendChild(dateLabel);
    dateRow.appendChild(dateField);
    controls.appendChild(dateRow);

    const setupRow = document.createElement('div');
    setupRow.className = 'flex items-center gap-2';
    markPiece(setupRow, { kind: 'form-row', key: 'targets.gear.setup' });
    const setupLabel = document.createElement('label');
    setupLabel.className = 'text-base text-dim shrink-0';
    setupLabel.textContent = t('targets.gear.setup');
    const setupSelect = document.createElement('select');
    setupSelect.className = 'targets-select !min-w-0 !flex-none w-auto';
    markPiece(setupSelect, { kind: 'select', key: 'targets.gear.setup' });
    setupSelect.disabled = true;
    let planSetups: GearSetupData[] = [];
    const setupControls = buildSetupControls({
      getSelectedSetup: () => planSetups.find((s) => s.id === setupSelect.value),
      onMutated: () => this.render(),
    });
    setupRow.appendChild(setupLabel);
    setupRow.appendChild(setupSelect);
    setupRow.appendChild(setupControls.addBtn);
    setupRow.appendChild(setupControls.editBtn);
    controls.appendChild(setupRow);

    // Per-plan observing location (falls back to the global location when unset),
    // using the same widget as the recommend form. The full widget is wide, so it
    // wraps onto its own line within the flex-wrap controls.
    const locRow = document.createElement('div');
    locRow.className = 'flex items-center gap-2';
    markPiece(locRow, { kind: 'form-row', key: 'observatory.label' });
    const locLabel = document.createElement('label');
    locLabel.className = 'text-base text-dim shrink-0';
    locLabel.textContent = t('observatory.label');
    locRow.appendChild(locLabel);
    const obsPicker = document.createElement('div');
    locRow.appendChild(obsPicker);
    this.planObservatoryPickers.push(
      mountObservatorySelect(obsPicker, {
        value: plan.observatoryId,
        showGoto: true,
        onChange: (o) => {
          void this.plansStore.setPlanObservatory(plan.id, o).then(() => {
            if (o) {
              plan.lat = o.lat;
              plan.lon = o.lon;
            }
            renderTrajectories();
          });
        },
      }),
    );
    controls.appendChild(locRow);

    // The night, the gear and the place, then the alerts and the start button, on one line when they fit.
    const bar = document.createElement('div');
    bar.className = 'flex flex-wrap items-center gap-x-8 gap-y-3';
    bar.appendChild(controls);
    body.appendChild(bar);

    // The night has passed: archive the plan, or move it to tonight (the date control
    // moves it to any other night, and clears this line too).
    if (overdue) {
      const warn = document.createElement('div');
      warn.className =
        'status-warn rounded-md px-4 py-2 flex flex-wrap items-center gap-x-4 gap-y-2';
      const text = document.createElement('span');
      text.className = 'flex-1 min-w-0 text-base';
      markPiece(text, { kind: 'helper', key: 'targets.plan.datePassedHint' });
      text.textContent = t('targets.plan.datePassedHint');
      const archiveNow = document.createElement('button');
      archiveNow.type = 'button';
      archiveNow.className = 'display-controls-btn';
      markPiece(archiveNow, { kind: 'button', key: 'targets.plan.archiveShort' });
      archiveNow.textContent = t('targets.plan.archiveShort');
      archiveNow.addEventListener('click', () => this.setPlanArchived(plan, true));
      const moveBtn = document.createElement('button');
      moveBtn.type = 'button';
      moveBtn.className = 'display-controls-btn';
      markPiece(moveBtn, { kind: 'button', key: 'targets.plan.moveToTonight' });
      moveBtn.textContent = t('targets.plan.moveToTonight');
      moveBtn.addEventListener('click', () => {
        plan.nightOf = tonightISO();
        this.plansStore.updatePlanSettings(plan.id, plan.nightOf, plan.setupId, plan.lat, plan.lon);
        this.uiStore.pendingPlanFocusId = plan.id;
        this.render();
      });
      warn.append(text, archiveNow, moveBtn);
      body.appendChild(warn);
    }

    // Region rebuilt whenever the plan's night or setup changes (keeps the
    // <details> open and the controls focused — only the trajectories refresh).
    const trajWrap = document.createElement('div');
    trajWrap.className = 'flex flex-col gap-3';
    body.appendChild(trajWrap);

    // Tonight's plan can be started; once started, its live card leads the plan and the night, setup and location are
    // locked (live-plan-panel.ts). The rows are found again each refresh: the trajectories rebuild them.
    const livePanel = buildLivePlanPanel(plan, controls, () => [
      ...trajWrap.querySelectorAll<HTMLElement>('[data-item-id]'),
    ]);
    bar.appendChild(livePanel.el);
    this.livePanels.push(livePanel);
    details.appendChild(body);

    // The effective setup id (plan's own, else the global recommend default).
    const effectiveSetupId = (): string | null => plan.setupId ?? this.prefs.setupId ?? null;

    // Latest computed targets/window — read by the PDF export button.
    let currentInfos: PlanTargetInfo[] = [];
    let currentWin: { start: Date; end: Date } | null = null;
    /** The targets whose details are open under their lane, kept when the list is drawn again. */
    const opened = new Set<string>();

    const renderTrajectories = (): void => {
      trajWrap.innerHTML = '';
      currentInfos = [];
      currentWin = null;
      const observer = getPlanObserverFor(plan, this.prefs);
      if (!observer) {
        trajWrap.innerHTML = `<div class="targets-empty" data-piece="empty" data-key="targets.location.notSet">${t('targets.location.notSet')}</div>`;
        return;
      }
      const hasStandalone = plan.entries.some((e) => !e.mosaicId);
      if (!hasStandalone && (plan.mosaics?.length ?? 0) === 0) {
        trajWrap.appendChild(this.buildPlanEmptyState(plan));
        return;
      }
      const win = nightWindow(observer.loc, observer.dateNight);
      const moon = buildMoonOverlay(observer.loc, win, this.prefs.showMoon !== false);
      // computePlanTargets returns a transit-ordered baseline; re-order by the
      // plan's chosen sort key (the exported PDF reads currentInfos, so both the
      // list and the PDF inherit this order).
      const sortKey = (plan.sortBy ?? 'transit') as PlanSortKey;
      const infos = sortPlanTargets(
        computePlanTargets(plan, observer.loc, win, this.prefs.showMoon !== false, {
          getDsoById: getDSOById,
          customLabel: customLocationLabel,
        }),
        sortKey,
        firstWindowFracByEntry([...plan.entries, ...plan.mosaics]),
      );
      currentInfos = infos;
      currentWin = win;

      // The plan as a timetable: a line per target, its altitude over the hours written once above them all. A press
      // on a line opens the target's details under it (its figures, the chart with the Moon, its windows).
      trajWrap.appendChild(
        this.buildTimetableHead(this.buildPlanSortBar(plan, renderTrajectories), win),
      );
      const list = document.createElement('div');
      list.className = 'flex flex-col';
      const addLine = (info: PlanTargetInfo, row: HTMLElement, item: PlanLineItem): void => {
        const line = this.buildTimetableLine(info, win, item, opened);
        const inside = document.createElement('div');
        inside.className = 'plan-line-details';
        inside.append(
          this.buildChartToggles(renderTrajectories),
          this.buildTimelineHeader(win, observer.loc, moon),
          row,
        );
        line.appendChild(inside);
        list.appendChild(line);
      };
      const fillers: Array<(p: GearPreset | null) => void> = [];
      for (const info of infos) {
        // A mosaic is an item of the plan's order like a target, drawn with its own row.
        const mosaic = info.mosaicId ? plan.mosaics.find((m) => m.id === info.mosaicId) : undefined;
        if (mosaic) {
          const { row, applyPreset } = this.buildPlanMosaicRow(
            plan,
            mosaic,
            info,
            win,
            observer.loc,
            moon,
            effectiveSetupId,
            () => {
              setCount(itemCount());
              renderTrajectories();
            },
          );
          fillers.push(applyPreset);
          addLine(info, row, {
            title: `${info.dso.displayName ?? info.dso.id} · ${t('targets.plan.mosaicLabel')}`,
            sub: `${plan.entries.filter((e) => e.mosaicId === mosaic.id).length} ${t('fovOverlay.mosaicPanels')}`,
            windows: () =>
              plan.mosaics.find((m) => m.id === mosaic.id)?.observationWindows ??
              mosaic.observationWindows ??
              [],
          });
          continue;
        }
        const entryName = info.dso.displayName ?? info.dso.catalogs[0] ?? info.dso.id;
        const { row, applyPreset } = this.buildPlanRow(
          plan.id,
          info,
          win,
          effectiveSetupId(),
          moon,
          async (rowEl) => {
            // Confirm removal from the plan, then delete with an undo toast
            // (shared with the FOV popup).
            if (!(await confirmPlanEntryDelete(entryName))) return;
            deleteFrameWithUndo(
              { kind: 'plan', planId: plan.id, entryId: info.entryId, name: entryName },
              {
                onRemoved: () => {
                  // In-place removal — must NOT collapse or rebuild the whole plan.
                  (rowEl.closest('[data-item-id]') ?? rowEl).remove();
                  plan.entries = plan.entries.filter((e) => e.id !== info.entryId);
                  currentInfos = currentInfos.filter((i) => i.entryId !== info.entryId);
                  setCount(itemCount());
                  if (!plan.entries.some((e) => !e.mosaicId) && (plan.mosaics?.length ?? 0) === 0) {
                    trajWrap.innerHTML = '';
                    trajWrap.appendChild(this.buildPlanEmptyState(plan));
                  }
                },
                // Restore re-creates the entry in the store (fresh objects), so re-render
                // the whole view, keeping this plan expanded.
                onRestored: () => {
                  this.uiStore.pendingPlanFocusId = plan.id;
                  this.render();
                },
              },
            );
          },
        );
        fillers.push(applyPreset);
        const { dso } = info;
        addLine(info, row, {
          title: entryName,
          sub: [
            dso.displayName ? dso.catalogs[0] || dso.id : '',
            dsoTypeLabel(dso.type),
            dso.constellation?.toUpperCase() ?? '',
          ]
            .filter(Boolean)
            .join(' · '),
          windows: () => plan.entries.find((e) => e.id === info.entryId)?.observationWindows ?? [],
        });
      }
      trajWrap.appendChild(list);
      livePanel.refresh();

      // Score / FOV-fit / integration time need a gear preset (resolved async).
      this.planPreset(effectiveSetupId()).then((preset) => {
        for (const f of fillers) f(preset);
      });
    };

    renderTrajectories();

    getGearSetups()
      .then((setups) => {
        planSetups = setups;
        if (setups.length === 0) {
          const opt = document.createElement('option');
          opt.value = '';
          opt.textContent = t('targets.gear.noSetup') ?? '—';
          setupSelect.appendChild(opt);
          setupControls.refresh();
          return;
        }
        setupSelect.disabled = false;
        for (const s of setups) {
          const opt = document.createElement('option');
          opt.value = s.id;
          opt.textContent = s.name;
          setupSelect.appendChild(opt);
        }
        const eff = effectiveSetupId();
        setupSelect.value = eff && setups.some((s) => s.id === eff) ? eff : setups[0].id;
        setupControls.refresh();
        // Route through the shared setup-switch flow (same as the sky-view FOV
        // popup) so changing the setup with existing mosaics opens the Apply/Drop
        // confirmation modal instead of silently breaking them. The modal's apply
        // path reloads the plans store (replacing `plan`), so re-render the whole
        // Targets view rather than just the trajectories.
        setupSelect.addEventListener('change', () => {
          requestSetupSwitch(plan, setupSelect.value || null, {
            onRevert: () => {
              setupSelect.value = plan.setupId ?? '';
            },
            onApplied: () => this.render(),
          });
        });
      })
      .catch(() => {});

    deleteBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const confirmed = await confirmPlanDelete(plan.name);
      if (!confirmed) return;
      await this.plansStore.deletePlan(plan.id);
      this.render();
    });

    exportBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!currentWin || currentInfos.length === 0) {
        showToast({ message: t('targets.plan.empty'), type: 'info', duration: 2000 });
        return;
      }
      const win = currentWin;
      const infos = currentInfos;
      const observer = getPlanObserverFor(plan, this.prefs);
      showToast({ message: t('settings.exportView.rendering'), type: 'info', duration: 2000 });
      try {
        const setupId = effectiveSetupId();
        const [fovSpecs, setup, preset] = await Promise.all([
          this.getSelectedFovSpecs(setupId),
          this.resolvePlanSetup(setupId),
          this.planPreset(setupId),
        ]);

        // Targets and mosaics follow the plan's chosen sort (inherited from currentInfos above).
        const targets = observer
          ? buildPlanPdfTargets(
              plan,
              {
                win,
                moon: buildMoonOverlay(observer.loc, win, this.prefs.showMoon !== false),
                infos,
              },
              preset ? fovDeg(preset) : null,
            )
          : [];

        const { renderPlanPdf } = await import('@myastrosky/render/plan-pdf');
        const blob = await renderPlanPdf(this.skyMap, {
          planName: plan.name,
          targets,
          showCardinal: this.prefs.showCardinal !== false,
          fovSpecs,
          header: {
            nightOf: plan.nightOf,
            latDeg: plan.lat ?? this.prefs.lat ?? null,
            lonDeg: plan.lon ?? this.prefs.lon ?? null,
          },
          setup,
        });
        const ts = new Date().toISOString().replace(/[:.]/g, '-');
        downloadBlob(blob, `myastrosky-plan-${ts}.pdf`);
        showToast({ message: t('settings.exportView.success'), type: 'info', duration: 2500 });
      } catch (err) {
        showErrorToast(err, 'settings.exportView.error', {
          category: 'plan_pdf_failed',
          context: { planId: plan.id },
        });
      }
    });

    return details;
  }

  /**
   * The plan's actions used less often: icons at the end of a folded plan, behind one ⋮ button with their words once
   * the plan is open.
   */
  private buildPlanMore(details: HTMLDetailsElement, actions: HTMLButtonElement[]): HTMLElement {
    const wrap = document.createElement('span');
    wrap.className = 'relative flex items-center gap-2 shrink-0';
    const toggle = this.iconActionBtn(moreSvg, 'mobile.plans.actions');
    const menu = document.createElement('span');
    markPiece(menu, { kind: 'popover', key: 'mobile.plans.actions' });
    for (const b of actions) {
      const word = document.createElement('span');
      word.className = 'plan-more-word';
      word.textContent = b.title;
      b.appendChild(word);
      menu.appendChild(b);
    }
    let shown = false;
    const show = (open: boolean) => {
      toggle.classList.toggle('!hidden', !details.open);
      toggle.setAttribute('aria-expanded', String(details.open && open));
      shown = open;
      if (!details.open) menu.className = 'flex items-center gap-2';
      else menu.className = open ? 'plan-more-menu sheet-pop' : 'hidden';
      if (details.open && open) document.addEventListener('mousedown', onPress);
      else document.removeEventListener('mousedown', onPress);
    };
    const onPress = (e: MouseEvent) => {
      if (!wrap.contains(e.target as Node)) show(false);
    };
    toggle.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      show(!shown);
    });
    menu.addEventListener('click', () => show(false));
    details.addEventListener('toggle', () => show(false));
    show(false);
    wrap.append(toggle, menu);
    return wrap;
  }

  /** The line over a plan's timetable: the sort, the hours of the night, and the name of the last column. */
  private buildTimetableHead(sort: HTMLElement, win: { start: Date; end: Date }): HTMLElement {
    const head = document.createElement('div');
    head.className = 'plan-line-grid py-2';
    const first = document.createElement('div');
    first.appendChild(sort);
    const hours = document.createElement('div');
    hours.className = 'plan-hours';
    for (const h of timetableHours(win, 2, 0.06)) {
      const el = document.createElement('span');
      el.style.left = `${h.x}%`;
      el.textContent = formatClock24(h.time);
      hours.appendChild(el);
    }
    const last = document.createElement('span');
    last.className = 'text-base text-label';
    markPiece(last, { kind: 'helper', key: 'targets.results.bestTime' });
    last.textContent = t('targets.results.bestTime');
    head.append(first, hours, last);
    return head;
  }

  /**
   * A target's line of a plan's timetable: its name, its lane and its highest altitude; its details go inside. The lane
   * is drawn again when its windows change in the details.
   */
  private buildTimetableLine(
    info: PlanTargetInfo,
    win: { start: Date; end: Date },
    item: PlanLineItem,
    opened: Set<string>,
  ): HTMLDetailsElement {
    const line = document.createElement('details');
    line.className = 'plan-line';
    line.dataset.itemId = info.entryId;
    line.open = opened.has(info.entryId);
    const head = document.createElement('summary');
    head.className = 'plan-line-grid plan-line-head';
    markPiece(head, { kind: 'stored-row', record: info.entryId });
    const name = document.createElement('div');
    name.className = 'min-w-0';
    const title = document.createElement('div');
    title.className = 'text-sub text-bright font-medium';
    title.textContent = item.title;
    const sub = document.createElement('div');
    sub.className = 'text-base text-dim truncate';
    sub.textContent = item.sub;
    name.append(title, sub);
    const lane = document.createElement('div');
    lane.className = 'plan-lane';
    const best = document.createElement('div');
    best.className = 'plan-line-best';
    const alt = document.createElement('div');
    alt.className = 'text-head text-bright font-medium';
    alt.textContent = formatAlt(info.maxAltDeg);
    const when = document.createElement('div');
    when.className = 'text-base text-dim';
    when.textContent = formatClock24(info.bestTimeUtc);
    best.append(alt, when);
    head.append(name, lane, best);
    line.appendChild(head);

    let drawn = '';
    const draw = () => {
      const windows = item.windows();
      const state = JSON.stringify(windows);
      if (state === drawn) return;
      drawn = state;
      const style = getComputedStyle(document.documentElement);
      const {
        line: curve,
        area,
        windows: bands,
      } = timetableLane(info.curve, win, windows, (w) =>
        toBandFill(
          resolveWindowColor(w, (v) => style.getPropertyValue(v), catalogFilterColor),
          0.6,
        ),
      );
      lane.replaceChildren(
        laneSvg(
          { d: area, class: 'plan-lane-area' },
          ...bands.map((b) => ({ d: b.path, class: 'plan-lane-window', fill: b.color })),
          { d: curve, class: 'plan-lane-line' },
        ),
        ...bands
          .filter((b) => b.label)
          .map((b) => {
            const label = document.createElement('span');
            label.className = 'plan-lane-label';
            label.style.left = `${b.labelX}%`;
            label.style.bottom = `${b.labelY}%`;
            label.textContent = b.label;
            return label;
          }),
      );
    };
    draw();
    line.addEventListener('toggle', (e) => {
      if (e.target !== line) return;
      if (line.open) opened.add(info.entryId);
      else opened.delete(info.entryId);
    });
    for (const type of ['click', 'change', 'input', 'pointerup'])
      line.addEventListener(type, () => requestAnimationFrame(draw));
    return line;
  }

  /** Width of the plan-row left column (DSO name/chips/details), kept in sync with the header spacer. */
  private static readonly PLAN_INFO_COL = 'w-52';
  /** Width of the chart's left axis-label gutter, kept in sync with the header spacer. */
  private static readonly PLAN_AXIS_GUTTER = 'w-7';
  /** Axis gutter width — wider when the moon icon needs a reserved strip left of the axis. */
  private static axisGutterWidth(moon: MoonOverlay | null): string {
    return moon ? 'w-8' : 'w-7';
  }

  /** Azimuth spacing of the graduations under a trajectory chart's time axis. */
  private static readonly AZ_STEP_DEG = 15;

  /** A labelled checkbox bound to a persisted Targets pref. */
  private buildPrefCheckbox(
    labelKey: string,
    checked: boolean,
    onChange: (value: boolean) => void,
    title?: string,
  ): HTMLElement {
    const wrap = document.createElement('label');
    wrap.className = 'flex items-center gap-1.5 text-base text-dim cursor-pointer w-fit';
    markPiece(wrap, { kind: 'check-row', key: labelKey });
    if (title) wrap.title = title;
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'gear-manage-checkbox';
    cb.checked = checked;
    cb.addEventListener('change', () => onChange(cb.checked));
    const txt = document.createElement('span');
    txt.textContent = t(labelKey);
    wrap.append(cb, txt);
    return wrap;
  }

  /**
   * Overlay toggles for the plan trajectory charts (both persisted in prefs):
   * the Moon's trajectory, and the cardinal-direction letters + azimuth
   * graduations on the time axis.
   */
  private buildChartToggles(rerender: () => void): HTMLElement {
    const row = document.createElement('div');
    row.className = 'flex flex-wrap items-center gap-x-8 gap-y-2';
    const persist = (key: 'showMoon' | 'showCardinal') => (value: boolean) => {
      this.prefs[key] = value;
      savePrefs(this.prefs);
      rerender();
    };
    row.append(
      this.buildPrefCheckbox(
        'targets.plan.showMoon',
        this.prefs.showMoon !== false,
        persist('showMoon'),
        t('targets.plan.moonLegend'),
      ),
      this.buildPrefCheckbox(
        'targets.plan.showCardinal',
        this.prefs.showCardinal !== false,
        persist('showCardinal'),
        t('targets.plan.cardinalLegend'),
      ),
    );
    return row;
  }

  /**
   * "Sort by" dropdown for a plan's objects list. Reuses the Targets-search
   * sort-bar styling and shared i18n labels; persists the choice per plan and
   * re-renders so the list (and the exported PDF, which reads the same order)
   * reflect it.
   */
  private buildPlanSortBar(plan: Plan, rerender: () => void): HTMLElement {
    const bar = document.createElement('div');
    // `!mb-0`: the shared .targets-sort-bar carries a bottom margin for the search
    // grid; here the wrapping controls row owns that spacing instead.
    bar.className = 'targets-sort-bar !mb-0';
    markPiece(bar, { kind: 'toolbar' });
    const label = document.createElement('span');
    label.className = 'targets-sort-label';
    label.textContent = t('targets.sort.label');
    const select = document.createElement('select');
    select.className = 'targets-sort-select';
    markPiece(select, { kind: 'select', key: 'targets.sort.label' });
    const opts: [PlanSortKey, () => string][] = [
      ['transit', () => t('targets.sort.transit')],
      ['altitude', () => t('targets.sort.altitude')],
      ['rating', () => t('targets.sort.rating')],
      ['magnitude', () => t('targets.sort.magnitude')],
      ['size', () => t('targets.sort.size')],
      ['name', () => t('targets.sort.name')],
      ['difficulty', () => t('targets.sort.difficulty')],
      ['window', () => t('targets.sort.window')],
    ];
    const current = (plan.sortBy ?? 'transit') as PlanSortKey;
    for (const [value, labelFn] of opts) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = labelFn();
      opt.selected = value === current;
      select.appendChild(opt);
    }
    select.addEventListener('change', () => {
      this.plansStore.setPlanSort(plan.id, select.value as PlanSortKey);
      rerender();
    });
    bar.append(label, select);
    return bar;
  }

  /** Moonrise/moonset crossings (alt = 0) within the night window, interpolated. */
  /**
   * Toolbar strip showing the night window (start/end) and, when the Moon rises
   * during that window, its rise time next to a phase icon matching the sky map's
   * Moon marker. Null before any search has run (no location/date to anchor on).
   */
  private buildNightInfoBar(): HTMLElement | null {
    if (!this.lastLocation || !this.lastDateNight) return null;
    const win = nightWindow(this.lastLocation, this.lastDateNight);

    const bar = document.createElement('div');
    bar.className = 'flex items-center gap-8 ml-8';
    bar.appendChild(this.inlineTimeStat('targets.plan.nightStart', win.start));
    bar.appendChild(this.inlineTimeStat('targets.plan.nightEnd', win.end));

    const riseEvent = moonEventsInWindow(this.lastLocation, win).find((e) => e.type === 'rise');
    if (riseEvent) {
      const { phaseIndex } = moonPhaseForWindow(win);
      const moonriseGroup = document.createElement('div');
      moonriseGroup.className = 'flex items-center gap-2';
      const icon = document.createElement('span');
      icon.className = 'block shrink-0';
      icon.innerHTML = moonPhaseIconSvg(phaseIndex);
      moonriseGroup.appendChild(icon);
      moonriseGroup.appendChild(this.inlineTimeStat('targets.plan.moonrise', riseEvent.time));
      bar.appendChild(moonriseGroup);
    }

    return bar;
  }

  /**
   * A caption-then-time pair on one line (e.g. "Night start 22:14"), used in the
   * search toolbar. Caption font size and caption-to-value gap match the
   * "Sort by"/its dropdown (.targets-sort-label / .targets-sort-bar gap-4).
   */
  private inlineTimeStat(captionKey: string, time: Date): HTMLElement {
    const box = document.createElement('div');
    markPiece(box, { kind: 'fact', key: captionKey });
    box.className = 'flex items-baseline gap-4';
    const cap = document.createElement('span');
    cap.className = 'text-base text-label';
    cap.textContent = t(captionKey);
    const tm = document.createElement('span');
    tm.className = 'text-sub text-bright font-medium';
    tm.textContent = formatTime(time);
    box.append(cap, tm);
    return box;
  }

  /** A caption-over-time stack (e.g. "Night start" / "22:14"), used in the header. */
  private timeStack(
    captionKey: string,
    time: Date,
    align: 'start' | 'center' | 'end',
  ): HTMLElement {
    const alignCls =
      align === 'end'
        ? 'items-end text-right'
        : align === 'center'
          ? 'items-center text-center'
          : 'items-start text-left';
    const box = document.createElement('div');
    box.className = `flex flex-col leading-tight ${alignCls}`;
    markPiece(box, { kind: 'fact', key: captionKey });
    const cap = document.createElement('span');
    cap.className = 'text-micro text-dim';
    cap.textContent = t(captionKey);
    const tm = document.createElement('span');
    tm.className = 'text-sub text-bright font-medium';
    tm.textContent = formatTime(time);
    box.append(cap, tm);
    return box;
  }

  /**
   * Keep the moon rise/set marker(s) on the same line as the night start/end
   * labels without overlapping them: after layout, clamp each marker's centre to
   * leave a margin from the start/end labels (and from each other). Re-runs on
   * resize / when the row becomes visible; self-disconnects once detached.
   */
  private spaceMoonMarkers(
    container: HTMLElement,
    startEl: HTMLElement,
    endEl: HTMLElement,
    markers: { el: HTMLElement; f: number }[],
  ): void {
    if (markers.length === 0) return;
    const MARGIN = 10; // px gap kept between labels
    const adjust = () => {
      const ca = container.getBoundingClientRect();
      if (ca.width <= 0) return; // still hidden/collapsed — wait for a resize
      const startRight = startEl.getBoundingClientRect().right - ca.left;
      const endLeft = endEl.getBoundingClientRect().left - ca.left;
      let prevRight = -Infinity;
      for (const m of markers) {
        const w = m.el.offsetWidth;
        let minC = startRight + MARGIN + w / 2;
        let maxC = endLeft - MARGIN - w / 2;
        if (minC > maxC) minC = maxC = (startRight + endLeft) / 2; // window too narrow
        let center = Math.min(Math.max(m.f * ca.width, minC), maxC);
        if (center - w / 2 < prevRight + MARGIN) center = prevRight + MARGIN + w / 2; // clear previous marker
        m.el.style.left = `${center.toFixed(1)}px`;
        prevRight = center + w / 2;
      }
    };
    const ro = new ResizeObserver(() => {
      if (!container.isConnected) {
        ro.disconnect();
        return;
      }
      adjust();
    });
    ro.observe(container);
  }

  /**
   * The night-start/night-end/moon-rise-set label row aligned to a
   * trajectory chart's x-axis: start (left), end (right), and moon markers
   * positioned at their horizon-crossing x, nudged via `spaceMoonMarkers` to
   * never overlap each other or the start/end labels. Returns the
   * flex-1 chart-area only — callers pair it with a gutter spacer matching
   * `axisGutterWidth(moon)` (and their own layout's other spacers) so it
   * lines up with the actual chart below. Shared by the plan-row timeline
   * header and the trajectory popup's timeline row.
   */
  private buildTimelineChartArea(
    win: { start: Date; end: Date },
    loc: ObserverLocation,
    moon: MoonOverlay | null,
  ): HTMLElement {
    const chartArea = document.createElement('div');
    chartArea.className = 'flex-1 min-w-0 relative h-8';

    const startEl = this.timeStack('targets.plan.nightStart', win.start, 'start');
    startEl.classList.add('absolute', 'bottom-0', 'left-0');
    const endEl = this.timeStack('targets.plan.nightEnd', win.end, 'end');
    endEl.classList.add('absolute', 'bottom-0', 'right-0');
    chartArea.append(startEl, endEl);

    // Moon marker(s) — only when the overlay is on (and the moon clears the horizon).
    if (moon) {
      const events = moonEventsInWindow(loc, win);
      // Same x-mapping as the chart (viewBox W=120 with a padX=2 left inset), so
      // a marker sits exactly above where the moon line meets the horizon.
      const W = 120,
        padX = 2;
      const span = win.end.getTime() - win.start.getTime() || 1;
      const xFrac = (d: Date) =>
        (padX + ((d.getTime() - win.start.getTime()) / span) * (W - padX)) / W;
      // Only when the moon actually rises/sets during the window — if it is up
      // (or down) the whole window there is no event time to show.
      const markers: { el: HTMLElement; f: number }[] = [];
      for (const ev of events.slice(0, 2)) {
        const f = Math.max(0, Math.min(1, xFrac(ev.time)));
        const captionKey = ev.type === 'rise' ? 'targets.plan.moonrise' : 'targets.plan.moonset';
        const marker = this.timeStack(captionKey, ev.time, 'center');
        marker.classList.add('absolute', 'bottom-0', 'whitespace-nowrap');
        marker.style.left = `${(f * 100).toFixed(1)}%`;
        marker.style.transform = 'translateX(-50%)';
        chartArea.appendChild(marker);
        markers.push({ el: marker, f });
      }
      // After layout, nudge each moon marker so it keeps a margin from the night
      // start/end labels (and from each other) instead of overlapping them.
      this.spaceMoonMarkers(chartArea, startEl, endEl, markers);
    }

    return chartArea;
  }

  private buildTimelineHeader(
    win: { start: Date; end: Date },
    loc: ObserverLocation,
    moon: MoonOverlay | null,
  ): HTMLElement {
    // Mirror the plan-row column layout so the night-start/end times sit exactly
    // over the start/end of the sparkline (the flex-1 chart column), accounting
    // for the axis-label gutter to the left of the plot.
    const header = document.createElement('div');
    header.className = 'flex items-end gap-3 pb-1';

    const infoSpacer = document.createElement('span');
    infoSpacer.className = `${TargetsView.PLAN_INFO_COL} shrink-0`;

    const gutterSpacer = document.createElement('span');
    gutterSpacer.className = `${TargetsView.axisGutterWidth(moon)} shrink-0`;

    const chartArea = this.buildTimelineChartArea(win, loc, moon);

    // Invisible clones of the row's trailing buttons (show-on-map + remove), to
    // reserve the same width so the start/end times line up with the chart ends.
    const navSpacer = document.createElement('span');
    navSpacer.className = 'btn-icon shrink-0 invisible';
    navSpacer.innerHTML = mapPinSvg;
    const removeSpacer = document.createElement('span');
    removeSpacer.className = 'btn-icon shrink-0 invisible';
    removeSpacer.innerHTML = trashSvg;

    header.appendChild(infoSpacer);
    header.appendChild(gutterSpacer);
    header.appendChild(chartArea);
    header.appendChild(navSpacer);
    header.appendChild(removeSpacer);
    return header;
  }

  /**
   * One plan mosaic, an item of the plan's order like a target (`info`, resolved at its centre): its name · Mosaïque,
   * the panels summary with an info icon opening per-panel details, computable metadata only (altitude, angle, Moon,
   * centre RA/Dec; no catalogue fields), the total integration, the trajectory chart with the mosaic's observation
   * windows (one set for the whole mosaic, as a target's), a show-on-map button zooming to
   * fit the whole mosaic and a delete button. `applyPreset` fills the panel and mosaic sizes and the total integration
   * (the single-object recipe × the tile count) once the plan's setup resolves. `onDeleted` runs once it is deleted.
   */
  private buildPlanMosaicRow(
    plan: Plan,
    mosaic: PlanMosaic,
    info: PlanTargetInfo,
    win: { start: Date; end: Date },
    loc: ObserverLocation,
    moon: MoonOverlay | null,
    effectiveSetupId: () => string | null,
    onDeleted: () => void,
  ): { row: HTMLElement; applyPreset: (preset: GearPreset | null) => void } {
    const tileCount = plan.entries.filter((e) => e.mosaicId === mosaic.id).length;
    const name = info.dso.displayName ?? info.dso.id;
    // The recipe needs a catalogue object; a mosaic on empty sky has none.
    const dso = mosaic.dsoId ? getDSOById(mosaic.dsoId) : undefined;
    const { maxAltDeg, bestTimeUtc: atDate, curve, moonSepDeg } = info;

    // Same layout as a standalone plan row (info · chart · actions), divided by the list's divide-y.
    const row = document.createElement('div');
    row.className = 'flex items-start gap-3 py-3 border-0 border-solid';
    markPiece(row, { kind: 'target-card', record: mosaic.id });

    // The target rows' column width, so the charts of the plan's list line up;
    // the panel summary wraps inside it.
    const left = document.createElement('div');
    left.className = `${TargetsView.PLAN_INFO_COL} shrink-0 flex flex-col gap-1`;
    const title = document.createElement('div');
    // A long name wraps inside the column rather than being cut: a mosaic's name is often longer than a catalogue id.
    title.className = 'plan-mosaic-title text-sub text-bright break-words max-w-full';
    title.textContent = `${name} · ${t('targets.plan.mosaicLabel')}`;
    title.title = title.textContent;

    // Computable metadata only — no rating/difficulty/magnitude (catalogue fields).
    // Two rows (like a standalone target) for breathing room: altitude/angle on
    // the first, the mosaic centre coordinates on the second.
    const meta = document.createElement('div');
    meta.className = 'target-card-meta target-card-meta--wrap';
    meta.appendChild(
      this.metaItem(
        t('targets.results.maxAlt'),
        formatAlt(maxAltDeg),
        t('targets.tooltips.maxAlt'),
        'targets.results.maxAlt',
      ),
    );
    meta.appendChild(
      this.metaItem(
        t('fovOverlay.angleLabel'),
        formatPaDeg(mosaic.paDeg),
        t('fovOverlay.angleHelp'),
        'fovOverlay.angleLabel',
      ),
    );
    const mosaicSep =
      moon && moonSepDeg != null ? this.moonSepMetaItem(moonSepDeg, moon.illum) : null;
    if (mosaicSep) meta.appendChild(mosaicSep);

    // RA/Dec are the mosaic centre — keep each value on one line so the
    // seconds never wrap below their label (nowrap, not a fixed width).
    const meta2 = document.createElement('div');
    meta2.className = 'target-card-meta target-card-meta--wrap';
    const raItem = this.metaItem('RA', formatRA(mosaic.centerRa), t('dso.raDec'), 'dso.raDec');
    const decItem = this.metaItem('Dec', formatDec(mosaic.centerDec), t('dso.raDec'), 'dso.raDec');
    raItem.querySelector('.target-meta-value')!.classList.add('whitespace-nowrap');
    decItem.querySelector('.target-meta-value')!.classList.add('whitespace-nowrap');
    meta2.appendChild(raItem);
    meta2.appendChild(decItem);

    // Mosaic geometry summary: panels × panel size → resulting mosaic size
    // (filled once the gear preset resolves, as panel size depends on gear).
    // Sits directly under the name, with an info icon opening per-panel details.
    const summaryRow = document.createElement('div');
    summaryRow.className = 'flex items-center gap-2';
    const sub = document.createElement('div');
    sub.className = 'min-w-0 text-body text-secondary';
    markPiece(sub, { kind: 'helper', key: 'fovOverlay.mosaicPanels' });
    sub.textContent = `${tileCount} ${t('fovOverlay.mosaicPanels')}`;
    const infoIcon = document.createElement('span');
    infoIcon.className = 'hints-info-icon shrink-0';
    infoIcon.textContent = 'ℹ';
    infoIcon.title = t('targets.plan.panelDetails');
    markPiece(infoIcon, { kind: 'icon-button', key: 'targets.plan.panelDetails' });
    infoIcon.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.showMosaicPanelDetails(infoIcon, plan, mosaic, loc, win);
    });
    summaryRow.append(sub, infoIcon);

    // Total integration, styled exactly like a standalone target row.
    const totalEl = document.createElement('div');
    totalEl.className = 'target-integration-total';
    markPiece(totalEl, { kind: 'fact', key: 'targets.results.integrationTotal' });
    totalEl.textContent = `${t('targets.results.integrationTotal')}: —`;

    left.appendChild(title);
    left.appendChild(summaryRow);
    left.appendChild(meta);
    left.appendChild(meta2);
    left.appendChild(totalEl);

    const chartWrap = this.buildPlanChart(curve, win, atDate, moon);
    const chartBox = chartWrap.querySelector<HTMLElement>('.plan-chart-box');
    // The chart with the mosaic's observation windows beneath it, as on a standalone target row.
    const chartCol = document.createElement('div');
    chartCol.className = 'flex-1 min-w-0 flex flex-col';
    chartCol.appendChild(chartWrap);
    if (chartBox) {
      const windowUi = this.buildObservationWindowUi(
        {
          initial: mosaic.observationWindows ?? [],
          save: (w) => this.plansStore.setMosaicObservationWindows(plan.id, mosaic.id, w),
        },
        chartBox,
        win,
      );
      chartCol.appendChild(windowUi.toolbar);
    }

    // Show-on-map: zoom to fit the whole mosaic (its envelope is the frame
    // used for the zoom calculation).
    const navBtn = this.iconActionBtn(mapPinSvg, 'targets.plan.showOnMap');
    navBtn.classList.add('shrink-0');
    navBtn.addEventListener('click', () => {
      void this.navigateToMosaic(plan.id, mosaic, effectiveSetupId());
    });

    const del = this.iconActionBtn(trashSvg, 'fovOverlay.deleteMosaic');
    del.classList.add('shrink-0', 'btn-icon--danger');
    del.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!(await confirmPlanEntryDelete(name))) return;
      await this.plansStore.deleteMosaic(plan.id, mosaic.id);
      plan.mosaics = plan.mosaics.filter((m) => m.id !== mosaic.id);
      plan.entries = plan.entries.filter((en) => en.mosaicId !== mosaic.id);
      onDeleted();
    });
    row.appendChild(left);
    row.appendChild(chartCol);
    row.appendChild(navBtn);
    row.appendChild(del);

    const applyPreset = (preset: GearPreset | null): void => {
      if (!preset) return;
      const { wDeg, hDeg } = fovDeg(preset);
      const env = outlineFromGrid(mosaic.cols, mosaic.rows, wDeg, hDeg, mosaic.overlapPct);
      // "N panels × <panel size> → <mosaic size>": panel count times the
      // single-frame FOV, yielding the overall mosaic footprint.
      sub.textContent = `${tileCount} ${t('fovOverlay.mosaicPanels')} × ${formatFov(wDeg, hDeg)} → ${formatFov(env.wDeg, env.hDeg)}`;
      if (dso) {
        const recipe = recommendRecipe(dso, preset);
        totalEl.textContent = `${t('targets.results.integrationTotal')}: ${formatHours(recipe.totalHours * tileCount)}`;
      }
    };
    return { row, applyPreset };
  }

  /**
   * One plan target: a left column mirroring the recommend-target card (name,
   * type/constellation chips, and a collapsible meta section), the altitude
   * trajectory chart, a show-on-map button and a remove button. `applyPreset`
   * fills the gear-dependent fields (score, FOV-fit, integration time) once the
   * plan's setup resolves. `onDelete` is invoked when the remove button is
   * clicked (the caller owns the undo flow).
   */
  private buildPlanRow(
    planId: string,
    info: PlanTargetInfo,
    win: { start: Date; end: Date },
    effectiveSetupId: string | null,
    moon: MoonOverlay | null,
    onDelete: (rowEl: HTMLElement) => void,
  ): { row: HTMLElement; applyPreset: (preset: GearPreset | null) => void } {
    const { dso } = info;
    // border-0 zeroes every side (no preflight sets border-style/width), and
    // border-solid lets the list's divide-y add a 1px top divider on non-first
    // rows — without medium-width borders leaking onto the other sides.
    const row = document.createElement('div');
    row.className = 'flex items-start gap-3 py-3 border-0 border-solid';
    markPiece(row, { kind: 'target-card', record: dso.id });

    // ── Left column: name, chips, rating, meta (all shown), + collapsible filters ──
    const left = document.createElement('div');
    left.className = `${TargetsView.PLAN_INFO_COL} shrink-0 flex flex-col gap-1`;

    const titleEl = document.createElement('div');
    titleEl.className = 'target-card-title';
    if (dso.displayName) {
      titleEl.appendChild(
        Object.assign(document.createElement('span'), { textContent: dso.displayName }),
      );
      const idSpan = document.createElement('span');
      idSpan.className = 'target-card-catalog-id';
      idSpan.textContent = ' ' + (dso.catalogs[0] || dso.id);
      titleEl.appendChild(idSpan);
    } else {
      titleEl.textContent = dso.catalogs[0] || dso.id;
    }
    titleEl.title = dso.catalogs.join(' · ');
    left.appendChild(titleEl);

    const chips = document.createElement('div');
    chips.className = 'target-card-chips';
    const typeEl = document.createElement('div');
    typeEl.className = 'target-card-type';
    markPiece(typeEl, { kind: 'badge', value: 'type' });
    typeEl.textContent = dsoTypeLabel(dso.type);
    chips.appendChild(typeEl);
    if (dso.constellation) {
      const constEl = document.createElement('div');
      constEl.className = 'target-card-const';
      markPiece(constEl, { kind: 'badge', value: 'constellation' });
      constEl.textContent = dso.constellation.toUpperCase();
      const constInfo = getConstellationInfos().find((c) => c.id === dso.constellation);
      if (constInfo) constEl.title = constInfo.name;
      chips.appendChild(constEl);
    }
    left.appendChild(chips);

    // Star rating below the chips, like the recommend card.
    if (dso.rating !== null) {
      const ratingEl = document.createElement('div');
      ratingEl.className = 'target-card-rating';
      markPiece(ratingEl, { kind: 'rating' });
      ratingEl.title = t('targets.tooltips.rating');
      ratingEl.textContent = '★'.repeat(dso.rating) + '☆'.repeat(5 - dso.rating);
      left.appendChild(ratingEl);
    }

    // Meta — always shown (no collapsible).
    const meta = document.createElement('div');
    meta.className = 'target-card-meta target-card-meta--wrap';
    meta.appendChild(
      this.metaItem(
        t('targets.results.maxAlt'),
        formatAlt(info.maxAltDeg),
        t('targets.tooltips.maxAlt'),
        'targets.results.maxAlt',
      ),
    );
    if (dso.mag !== null)
      meta.appendChild(
        this.metaItem(
          'Mag',
          dso.mag.toFixed(1),
          t('targets.tooltips.mag'),
          'targets.sort.magnitude',
        ),
      );
    if (dso.majAxis)
      meta.appendChild(
        this.metaItem(
          t('targets.results.size'),
          formatArcmin(dso.majAxis),
          t('targets.tooltips.size'),
          'targets.results.size',
        ),
      );
    const moonSep = moon ? this.moonSepMetaItem(info.moonSepDeg, moon.illum) : null;
    if (moonSep) meta.appendChild(moonSep);
    left.appendChild(meta);

    const meta2 = document.createElement('div');
    meta2.className = 'target-card-meta target-card-meta--wrap';
    if (dso.difficulty !== null) {
      const diffEl = this.metaItem(
        t('targets.sort.difficulty'),
        '◆'.repeat(dso.difficulty) + '◇'.repeat(5 - dso.difficulty),
        t('targets.tooltips.difficulty'),
        'targets.sort.difficulty',
      );
      diffEl.querySelector('.target-meta-value')!.className =
        'target-meta-value target-card-difficulty';
      meta2.appendChild(diffEl);
    }
    const scoreItem = this.metaItem(
      t('targets.results.score'),
      '—',
      t('targets.tooltips.score'),
      'targets.results.score',
    );
    const fovItem = this.metaItem(
      t('targets.results.fov'),
      '—',
      t('targets.tooltips.fov'),
      'targets.results.fov',
    );
    meta2.appendChild(scoreItem);
    // FOV fit is meaningless for a point-like star.
    if (dso.type !== 'MS') meta2.appendChild(fovItem);
    // Live framing angle (updated when the frame is rotated on the map).
    const entryPa =
      this.plansStore.plans.find((p) => p.id === planId)?.entries.find((e) => e.id === info.entryId)
        ?.paDeg ?? null;
    const paItem = this.metaItem(
      t('fovOverlay.angleLabel'),
      entryPa != null ? formatPaDeg(entryPa) : '—',
      t('fovOverlay.angleHelp'),
      'fovOverlay.angleLabel',
    );
    meta2.appendChild(paItem);
    this.paSpans.set(info.entryId, paItem.querySelector('.target-meta-value')!);
    left.appendChild(meta2);

    const totalEl = document.createElement('div');
    totalEl.className = 'target-integration-total';
    markPiece(totalEl, { kind: 'fact', key: 'targets.results.integrationTotal' });
    totalEl.textContent = `${t('targets.results.integrationTotal')}: —`;
    left.appendChild(totalEl);

    // Collapsible: suggested filters (populated once the gear preset resolves).
    const filtersDetails = document.createElement('details');
    filtersDetails.className = 'target-details';
    const filtersSummary = document.createElement('summary');
    markPiece(filtersSummary, { kind: 'fold', key: 'targets.results.filtersTitle' });
    filtersSummary.textContent = t('targets.results.filtersTitle');
    filtersDetails.appendChild(filtersSummary);
    const filterList = document.createElement('div');
    filterList.className = 'target-filter-list';
    filtersDetails.appendChild(filterList);
    left.appendChild(filtersDetails);

    // ── Trajectory chart + observation windows ──
    const chartWrap = this.buildPlanChart(info.curve, win, info.bestTimeUtc, moon);
    const chartBox = chartWrap.querySelector<HTMLElement>('.plan-chart-box');

    // Column wrapping the chart so the observation-window toolbar sits beneath it.
    const chartCol = document.createElement('div');
    chartCol.className = 'flex-1 min-w-0 flex flex-col';
    chartCol.appendChild(chartWrap);
    if (chartBox) {
      const entry = this.plansStore.plans
        .find((p) => p.id === planId)
        ?.entries.find((e) => e.id === info.entryId);
      const windowUi = this.buildObservationWindowUi(
        {
          initial: entry?.observationWindows ?? [],
          save: (w) => this.plansStore.setEntryObservationWindows(planId, info.entryId, w),
        },
        chartBox,
        win,
      );
      chartCol.appendChild(windowUi.toolbar);
    }

    // Show-on-map: same behaviour as the recommend card (free frame on target).
    const navBtn = this.iconActionBtn(mapPinSvg, 'targets.plan.showOnMap');
    navBtn.classList.add('shrink-0');
    navBtn.addEventListener('click', () => {
      this.onNavigate(dso.ra, dso.dec, effectiveSetupId);
    });

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn-icon btn-icon--danger shrink-0';
    removeBtn.title = t('targets.plan.remove');
    markPiece(removeBtn, { kind: 'icon-button', key: 'targets.plan.remove' });
    removeBtn.innerHTML = trashSvg;
    removeBtn.addEventListener('click', () => {
      onDelete(row);
    });

    row.appendChild(left);
    row.appendChild(chartCol);
    row.appendChild(navBtn);
    row.appendChild(removeBtn);

    const applyPreset = (preset: GearPreset | null): void => {
      if (!preset) return;
      const { scorePct, fovFitPct, recipe } = scorePlanEntry(
        dso,
        preset,
        info.maxAltDeg,
        this.prefs,
      );
      scoreItem.querySelector('.target-meta-value')!.textContent = `${scorePct}%`;
      fovItem.querySelector('.target-meta-value')!.textContent = `${fovFitPct}%`;
      totalEl.textContent = `${t('targets.results.integrationTotal')}: ${formatHours(recipe.totalHours)}`;
      filterList.innerHTML = '';
      for (const f of recipe.filters) {
        const fr = document.createElement('div');
        fr.className = 'target-filter-row';
        markPiece(fr, { kind: 'line' });
        const badge = createFilterBadge(f.name);
        const detail = document.createElement('span');
        detail.className = 'target-filter-detail';
        detail.textContent = `${f.count} × ${f.subSeconds}s = ${formatHours(f.hours)}`;
        fr.appendChild(badge);
        fr.appendChild(detail);
        filterList.appendChild(fr);
      }
    };

    return { row, applyPreset };
  }

  /** Chain-link icon (like the width/height "link" constraint in photo editors),
   * used for the observation-window "snap dragging to whole frames" toggle. */
  private static readonly LINK_ICON_SVG =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 12h6"/><path d="M10 7H7a5 5 0 0 0 0 10h3"/><path d="M14 7h3a5 5 0 0 1 0 10h-3"/></svg>';

  /** Whether the one-time document handlers that close open time menus are wired. */
  private timeMenusWired = false;

  /** Close every open time-picker menu in the document (except `except`). */
  private closeAllTimeMenus(except?: HTMLElement): void {
    document.querySelectorAll<HTMLElement>('.targets-time-menu.open').forEach((el) => {
      if (el !== except) el.classList.remove('open');
    });
  }

  /**
   * Reusable time picker: a styled button that opens a menu of valid HH:MM
   * options. Not a native `<input type="time">` — its scroll-wheel picker
   * ignores `step` and renders a wrapped night range unreliably. Shared by the
   * targets-search observation window and the per-object observation windows, so
   * the two never drift apart. `setValue` updates the shown time without firing
   * `onSelect` (e.g. while a window is dragged on the chart).
   */
  private buildTimeDropdown(opts: {
    value: string;
    options: string[];
    /** The translation key of its label. */
    labelKey: string;
    includeClear?: boolean;
    clearLabel?: string;
    onSelect: (value: string) => void;
  }): { el: HTMLElement; setValue: (v: string) => void } {
    if (!this.timeMenusWired) {
      this.timeMenusWired = true;
      document.addEventListener('click', () => this.closeAllTimeMenus());
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') this.closeAllTimeMenus();
      });
    }

    const group = document.createElement('div');
    group.className = 'targets-time-field';

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'targets-time-input';
    toggle.setAttribute('aria-label', t(opts.labelKey));
    markPiece(toggle, { kind: 'button', key: opts.labelKey });
    toggle.textContent = opts.value || '--:--';

    const menu = document.createElement('div');
    menu.className = 'targets-time-menu';
    markPiece(menu, { kind: 'popover', key: opts.labelKey });

    const selectValue = (value: string): void => {
      toggle.textContent = value || '--:--';
      menu.classList.remove('open');
      opts.onSelect(value);
    };

    if (opts.includeClear) {
      const clearItem = document.createElement('button');
      clearItem.type = 'button';
      clearItem.className = 'targets-time-menu-item targets-time-menu-clear';
      clearItem.textContent = opts.clearLabel ?? '';
      markPiece(clearItem, { kind: 'option', value: 'none' });
      clearItem.addEventListener('click', () => selectValue(''));
      menu.appendChild(clearItem);
    }

    for (const time of opts.options) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'targets-time-menu-item';
      item.textContent = time;
      markPiece(item, { kind: 'option', value: time });
      item.addEventListener('click', () => selectValue(time));
      menu.appendChild(item);
    }

    toggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !menu.classList.contains('open');
      this.closeAllTimeMenus();
      if (willOpen) menu.classList.add('open');
    });

    group.appendChild(toggle);
    group.appendChild(menu);
    return {
      el: group,
      setValue: (v: string) => {
        toggle.textContent = v || '--:--';
      },
    };
  }

  /**
   * Interactive observation-window layer for a plan row (a standalone target or a mosaic). Renders
   * draggable shaded bands over the trajectory (inside `chartBox`) and a toolbar
   * beneath it — an "add" button plus one editor row per window: colour swatch,
   * filter picker, editable start/end clock times, read-only duration, editable
   * single-frame duration, a snap-to-frame toggle, and a remove button. Window
   * edges are stored as fractions of the night window; `source.save` persists each edit
   * (the plans store debounces it), to the entry's or the mosaic's windows.
   */
  private buildObservationWindowUi(
    source: { initial: readonly ObservationWindow[]; save: (windows: ObservationWindow[]) => void },
    chartBox: HTMLElement,
    win: { start: Date; end: Date },
  ): { toolbar: HTMLElement } {
    // Geometry must match buildAltChart's SVG viewBox (W×H, padX/padY insets).
    const W = 120,
      H = 53,
      padX = 2,
      padY = 7;
    const nightSpanMs = win.end.getTime() - win.start.getTime() || 1;
    const fracToPct = (f: number) => ((padX + f * (W - padX)) / W) * 100;
    const readVar = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v);

    // Working copy (source of truth is the store cache, snapshotted on build).
    const windows: ObservationWindow[] = source.initial.map((w) => ({ ...w }));

    const knownFilterMap = new Map<string, string>();
    for (const name of OBS_WINDOW_FILTERS) knownFilterMap.set(name.toLowerCase(), name);

    const persist = () => source.save(windows.map((w) => ({ ...w })));

    // Snap step as a fraction of the night, or 0 when the window has no frame
    // duration / snap is off (→ free drag).
    const stepFrac = (w: ObservationWindow): number => snapStepFrac(w, nightSpanMs);

    const layer = document.createElement('div');
    layer.className = 'obs-window-layer';
    layer.style.top = `${(padY / H) * 100}%`;
    layer.style.bottom = `${(padY / H) * 100}%`;
    chartBox.appendChild(layer);

    // Layout: the "+ window" button on the left, at the top level with the first
    // row; the editor rows form a grid to its right so every field lines up in a
    // column across rows (each row is `display:contents`, its cells flow into the
    // shared grid columns).
    const toolbar = document.createElement('div');
    toolbar.className = 'obs-window-toolbar mt-2 flex items-start gap-2';
    const rowsCol = document.createElement('div');
    rowsCol.className = 'obs-window-rows';

    const timeOptions = windowTimeOptions(win, 15);
    const bandEls = new Map<string, HTMLElement>();
    // Per-window row field refs, so a drag / time edit updates its counterparts.
    const rowRefs = new Map<
      string,
      {
        setStart: (v: string) => void;
        setEnd: (v: string) => void;
        dur: HTMLElement;
        refreshFrames: () => void;
      }
    >();

    const positionBand = (band: HTMLElement, w: ObservationWindow): void => {
      band.style.left = `${fracToPct(w.startFrac)}%`;
      band.style.width = `${fracToPct(w.endFrac) - fracToPct(w.startFrac)}%`;
    };
    const paintBand = (w: ObservationWindow): void => {
      const band = bandEls.get(w.id);
      if (band)
        band.style.background = toBandFill(resolveWindowColor(w, readVar, catalogFilterColor));
    };
    // Push the window's current fracs into its row's time pickers + duration + frame count.
    const syncRow = (w: ObservationWindow): void => {
      const refs = rowRefs.get(w.id);
      if (!refs) return;
      refs.setStart(fracToClock(w.startFrac, win));
      refs.setEnd(fracToClock(w.endFrac, win));
      refs.dur.textContent = formatWindowDuration(windowDurationMs(w, nightSpanMs));
      refs.refreshFrames();
    };

    // Pointer-drag on a band edge ('l'/'r') or the whole band ('move').
    const wireDrag = (el: HTMLElement, w: ObservationWindow, mode: 'l' | 'r' | 'move'): void => {
      el.addEventListener('pointerdown', (ev: PointerEvent) => {
        ev.preventDefault();
        ev.stopPropagation();
        const rect = chartBox.getBoundingClientRect();
        if (rect.width === 0) return;
        // px → time-fraction: the box spans W svg units, of which (W-padX) is plot.
        const fracPerPx = W / ((W - padX) * rect.width);
        const startX = ev.clientX;
        const s0 = w.startFrac;
        const e0 = w.endFrac;
        const width = e0 - s0;
        const band = bandEls.get(w.id);
        el.setPointerCapture(ev.pointerId);
        const onMove = (m: PointerEvent) => {
          let dFrac = (m.clientX - startX) * fracPerPx;
          const step = stepFrac(w);
          if (step > 0) dFrac = Math.round(dFrac / step) * step; // snap to whole frames
          if (mode === 'l') {
            w.startFrac = Math.max(0, Math.min(e0 - MIN_WINDOW_FRAC, s0 + dFrac));
          } else if (mode === 'r') {
            w.endFrac = Math.min(1, Math.max(s0 + MIN_WINDOW_FRAC, e0 + dFrac));
          } else {
            const ns = Math.max(0, Math.min(1 - width, s0 + dFrac));
            w.startFrac = ns;
            w.endFrac = ns + width;
          }
          if (band) positionBand(band, w);
          syncRow(w);
        };
        const onUp = (u: PointerEvent) => {
          el.releasePointerCapture(u.pointerId);
          el.removeEventListener('pointermove', onMove);
          el.removeEventListener('pointerup', onUp);
          persist();
        };
        el.addEventListener('pointermove', onMove);
        el.addEventListener('pointerup', onUp);
      });
    };

    const renderBands = (): void => {
      layer.innerHTML = '';
      bandEls.clear();
      for (const w of windows) {
        const band = document.createElement('div');
        band.className = 'obs-window-band';
        band.title = w.filter ? w.filter : t('targets.plan.obsWindowTitle');
        bandEls.set(w.id, band);
        positionBand(band, w);
        band.style.background = toBandFill(resolveWindowColor(w, readVar, catalogFilterColor));
        const lh = document.createElement('div');
        lh.className = 'obs-window-handle obs-window-handle-l';
        const rh = document.createElement('div');
        rh.className = 'obs-window-handle obs-window-handle-r';
        band.append(lh, rh);
        wireDrag(band, w, 'move');
        wireDrag(lh, w, 'l');
        wireDrag(rh, w, 'r');
        layer.appendChild(band);
      }
    };

    // A small labelled time picker (reuses the shared targets-search widget).
    const timeGroup = (
      labelKey: string,
      value: string,
      onPick: (f: number) => void,
    ): { el: HTMLElement; setValue: (v: string) => void } => {
      const group = document.createElement('div');
      group.className = 'obs-window-time-group flex items-center gap-1 shrink-0';
      markPiece(group, { kind: 'form-row', key: labelKey });
      const lbl = document.createElement('span');
      lbl.className = 'obs-window-time-label text-micro text-dim';
      lbl.textContent = t(labelKey);
      const dd = this.buildTimeDropdown({
        value,
        options: timeOptions,
        labelKey,
        onSelect: (v) => {
          const f = clockToFrac(v, win);
          if (f != null) onPick(f);
        },
      });
      group.append(lbl, dd.el);
      return { el: group, setValue: dd.setValue };
    };

    const renderRows = (): void => {
      rowsCol.innerHTML = '';
      rowRefs.clear();
      for (const w of windows) {
        // `contents` so the row's cells flow directly into the shared grid columns.
        const rowEl = document.createElement('div');
        rowEl.className = 'obs-window-row contents';

        const colorInput = document.createElement('input');
        colorInput.type = 'color';
        colorInput.className = 'obs-window-color';
        colorInput.title = t('targets.plan.obsWindowColor');
        markPiece(colorInput, { kind: 'field', key: 'targets.plan.obsWindowColor' });
        colorInput.value = cssColorToHex(resolveWindowColor(w, readVar, catalogFilterColor));
        colorInput.addEventListener('input', () => {
          w.color = colorInput.value;
          paintBand(w);
          persist();
        });

        const field = buildIntegrationFilterField({
          initialValue: w.filter ?? '',
          knownFilterMap,
          placeholder: t('targets.plan.obsWindowFilter'),
          tooltip: t('targets.plan.obsWindowFilter'),
          onSelect: (value: string) => {
            const v = value.trim();
            w.filter = v ? v : null;
            // If the colour still derives from the filter, follow the new filter.
            if (!w.color) {
              paintBand(w);
              colorInput.value = cssColorToHex(resolveWindowColor(w, readVar, catalogFilterColor));
            }
            persist();
          },
        });
        field.el.classList.add('obs-window-filter');
        markPiece(field.el, { kind: 'field', key: 'targets.plan.obsWindowFilter' });

        // Editable start / end clock times (shared time-picker widget), then the
        // read-only duration kept next to the times.
        const startG = timeGroup(
          'targets.plan.obsWindowFrom',
          fracToClock(w.startFrac, win),
          (f) => {
            w.startFrac = Math.min(f, w.endFrac - MIN_WINDOW_FRAC);
            const band = bandEls.get(w.id);
            if (band) positionBand(band, w);
            syncRow(w);
            persist();
          },
        );
        const endG = timeGroup('targets.plan.obsWindowTo', fracToClock(w.endFrac, win), (f) => {
          w.endFrac = Math.max(f, w.startFrac + MIN_WINDOW_FRAC);
          const band = bandEls.get(w.id);
          if (band) positionBand(band, w);
          syncRow(w);
          persist();
        });

        const dur = document.createElement('span');
        dur.className =
          'obs-window-duration text-micro text-dim justify-self-end whitespace-nowrap';
        dur.title = t('targets.plan.obsWindowDuration');
        markPiece(dur, { kind: 'helper', key: 'targets.plan.obsWindowDuration' });
        dur.textContent = formatWindowDuration(windowDurationMs(w, nightSpanMs));

        // Frames read like the photo metadata: "N × [sub] s". Each part is its own
        // grid cell so the sub input (and the × and s) line up in columns across
        // rows. N is derived from duration ÷ sub; the N and × cells are blank
        // until a sub duration is entered.
        const framesN = document.createElement('span');
        framesN.className = 'text-micro text-dim justify-self-end whitespace-nowrap';
        const oper = document.createElement('span');
        oper.className = 'integration-operator justify-self-center';
        const subInput = document.createElement('input');
        subInput.type = 'number';
        subInput.min = '1';
        subInput.className = 'tag-input integration-input obs-window-frame';
        subInput.title = t('targets.plan.obsWindowFrame');
        markPiece(subInput, { kind: 'field', key: 'targets.plan.obsWindowFrame' });
        subInput.value = w.frameSeconds != null ? String(w.frameSeconds) : '';
        const unit = document.createElement('span');
        unit.className = 'integration-unit';
        unit.textContent = t('targets.plan.obsWindowFrameUnit');
        const refreshFrames = (): void => {
          const has = w.frameSeconds != null && w.frameSeconds > 0;
          const n = framesInWindow(w, nightSpanMs);
          framesN.textContent = has && n != null ? String(n) : '';
          oper.textContent = has ? '×' : '';
        };
        subInput.addEventListener('change', () => {
          w.frameSeconds = parseFrameSeconds(subInput.value);
          if (!w.frameSeconds) subInput.value = '';
          refreshFrames();
          persist();
        });
        refreshFrames();

        rowRefs.set(w.id, {
          setStart: startG.setValue,
          setEnd: endG.setValue,
          dur,
          refreshFrames,
        });

        // Link/constraint toggle: when on, dragging snaps to whole single-frame steps.
        const linkBtn = document.createElement('button');
        linkBtn.type = 'button';
        const setLinkClass = (): void => {
          linkBtn.className = `${w.snap ? 'btn-icon--active' : 'btn-icon'} obs-window-iconbtn obs-window-link`;
          linkBtn.setAttribute('aria-pressed', String(!!w.snap));
        };
        setLinkClass();
        linkBtn.title = t('targets.plan.obsWindowSnap');
        markPiece(linkBtn, { kind: 'icon-button', key: 'targets.plan.obsWindowSnap' });
        linkBtn.innerHTML = TargetsView.LINK_ICON_SVG;
        linkBtn.addEventListener('click', () => {
          w.snap = !w.snap;
          setLinkClass();
          persist();
        });

        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'btn-icon btn-icon--danger obs-window-iconbtn';
        rm.title = t('targets.plan.obsWindowRemove');
        markPiece(rm, { kind: 'icon-button', key: 'targets.plan.obsWindowRemove' });
        rm.innerHTML = trashSvg;
        rm.addEventListener('click', () => {
          const idx = windows.findIndex((x) => x.id === w.id);
          if (idx >= 0) windows.splice(idx, 1);
          renderBands();
          renderRows();
          persist();
        });

        // Order must match the grid columns in the `obs-window-rows` shortcut.
        rowEl.append(
          colorInput,
          field.el,
          startG.el,
          endG.el,
          dur,
          framesN,
          oper,
          subInput,
          unit,
          linkBtn,
          rm,
        );
        rowsCol.appendChild(rowEl);
      }
    };

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn-icon obs-window-add';
    markPiece(addBtn, { kind: 'icon-button', key: 'targets.plan.obsWindowAdd' });
    addBtn.textContent = t('targets.plan.obsWindowAdd');
    addBtn.addEventListener('click', () => {
      windows.push(newObservationWindow());
      renderBands();
      renderRows();
      persist();
    });
    toolbar.append(addBtn, rowsCol);

    renderBands();
    renderRows();

    return { toolbar };
  }

  /**
   * Trajectory chart wrapper for a plan row: the SVG plot plus the gutter
   * graduations and the HTML overlay labels (max/min altitude, transit). Shared
   * by standalone-target rows and mosaic rows (the SVG is non-uniformly scaled,
   * so all text lives in HTML overlays positioned by the chart's fractions).
   */
  private buildPlanChart(
    curve: AltSample[],
    win: { start: Date; end: Date },
    bestTimeUtc: Date,
    moon: MoonOverlay | null,
    heightPx = 180,
  ): HTMLElement {
    // Layout: [axis-label gutter] [plot]. The graduations live in the gutter,
    // to the left of the axis, so they never overlap the trajectory.
    const chart = this.buildAltChart(curve, win, bestTimeUtc, moon, heightPx);
    const chartWrap = document.createElement('div');
    chartWrap.className = 'flex-1 min-w-0 flex';
    markPiece(chartWrap, { kind: 'chart' });

    const gutter = document.createElement('div');
    // When the moon is shown the gutter widens and the graduations shift left to
    // clear the moon-phase icon, which is pinned just left of the axis.
    gutter.className = `relative ${TargetsView.axisGutterWidth(moon)} shrink-0`;
    const tickRight = moon ? 'right-3' : 'right-1';
    // Left vertical-axis graduations (20/40/60/80°), centered on their gridlines.
    for (const tick of chart.ticks) {
      const tickLab = document.createElement('span');
      tickLab.className = `absolute ${tickRight} text-micro text-dim leading-none -translate-y-1/2 pointer-events-none`;
      tickLab.style.top = `${(tick.frac * 100).toFixed(1)}%`;
      tickLab.textContent = tick.label;
      gutter.appendChild(tickLab);
    }

    const chartBox = document.createElement('div');
    chartBox.className = 'relative flex-1 min-w-0 plan-chart-box';
    chartBox.appendChild(chart.svg);
    // Moon-phase icon pinned just left of the axis (fixed x), at the moon's
    // altitude where its trajectory meets the left edge. Anchored to the axis
    // line itself — inset by padX inside the SVG (padX=2, W=120 → 1.667%) — with
    // its right edge ~2px to its left, so the gap to the axis is consistent.
    if (moon && chart.moonIconYFrac !== null) {
      const icon = document.createElement('span');
      icon.className = 'absolute block pointer-events-none';
      icon.style.left = '1.667%';
      icon.style.top = `${(chart.moonIconYFrac * 100).toFixed(1)}%`;
      icon.style.transform = 'translate(calc(-100% - 2px), -50%)';
      icon.title = t('targets.plan.moonLegend');
      icon.innerHTML = moonPhaseIconSvg(moon.phaseIndex);
      chartBox.appendChild(icon);
    }

    chartWrap.appendChild(gutter);
    chartWrap.appendChild(chartBox);

    if (chart.hiFrac !== null) {
      // Max-altitude label sits just above its reference line.
      const maxLab = document.createElement('span');
      maxLab.className = 'absolute right-1 text-micro text-dim leading-none pointer-events-none';
      maxLab.style.top = `${(chart.hiFrac * 100).toFixed(1)}%`;
      maxLab.style.transform = 'translateY(calc(-100% - 2px))';
      maxLab.textContent = formatAlt(chart.hi);
      chartBox.appendChild(maxLab);
    }
    if (chart.loFrac !== null && chart.loFrac !== chart.hiFrac) {
      // Min-altitude label sits just below its reference line.
      const minLab = document.createElement('span');
      minLab.className = 'absolute right-1 text-micro text-dim leading-none pointer-events-none';
      minLab.style.top = `${(chart.loFrac * 100).toFixed(1)}%`;
      minLab.style.transform = 'translateY(2px)';
      minLab.textContent = formatAlt(chart.lo);
      chartBox.appendChild(minLab);
    }
    // Cardinal-direction letters, hanging from the 0° line at the top of the band
    // below it — red, like the N/E/S/W labels on the sky map. The transit hour
    // (below) is pinned to the bottom of that same band, so the two never collide.
    for (const c of chart.cardinals) {
      const letter = document.createElement('span');
      letter.className =
        'absolute text-micro leading-none font-bold text-[var(--cardinal-point)] px-0.5 bg-card whitespace-nowrap pointer-events-none';
      letter.style.left = `${(c.frac * 100).toFixed(1)}%`;
      letter.style.top = '86.8%'; // (H - padY) / H — the 0° gridline
      letter.style.transform = 'translate(-50%, 1px)';
      letter.textContent = c.letter;
      chartBox.appendChild(letter);
    }

    if (chart.transitFrac !== null) {
      // HTML overlays (the SVG is non-uniformly scaled, which would distort text):
      // "Transit" above the line and the transit hour below it.
      const transitX = `${(chart.transitFrac * 100).toFixed(1)}%`;
      // Always centred over the transit line — including when it sits on the
      // start/end axis.
      const transitShift = 'translateX(-50%)';
      const tl = document.createElement('span');
      tl.className =
        'absolute top-0 text-micro text-dim leading-none px-0.5 bg-card whitespace-nowrap pointer-events-none';
      tl.style.left = transitX;
      tl.style.transform = transitShift;
      tl.textContent = t('targets.plan.transit');
      chartBox.appendChild(tl);

      const th = document.createElement('span');
      th.className =
        'absolute bottom-0 text-micro text-dim leading-none px-0.5 bg-card whitespace-nowrap pointer-events-none';
      th.style.left = transitX;
      th.style.transform = transitShift;
      th.textContent = formatTime(bestTimeUtc);
      chartBox.appendChild(th);
    }

    return chartWrap;
  }

  /**
   * Altitude-trajectory chart across the night window. The vertical axis is
   * fixed at 0–90° so all objects share the same scale. Two dashed reference
   * lines mark the object's actual min and max altitude for the night, and a
   * dashed vertical line marks the transit. Below the 0° line, azimuth
   * graduations mark where the object faces each 15° of azimuth (the cardinal
   * ones are returned so the letters can be drawn as HTML). Returns the object's
   * altitude extremes and the height/width fractions used to place HTML overlay
   * labels (the SVG itself is non-uniformly scaled, so text is drawn in HTML).
   */
  private buildAltChart(
    curve: AltSample[],
    win: { start: Date; end: Date },
    transitTime: Date,
    moon: MoonOverlay | null,
    heightPx = 180,
  ): {
    svg: SVGSVGElement;
    lo: number;
    hi: number;
    hiFrac: number | null;
    loFrac: number | null;
    transitFrac: number | null;
    moonIconYFrac: number | null;
    ticks: { label: string; frac: number }[];
    cardinals: { frac: number; letter: string }[];
  } {
    const NS = 'http://www.w3.org/2000/svg';
    const W = 120,
      H = 53,
      padY = 7,
      padX = 2;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('class', 'block w-full');
    svg.style.height = `${heightPx}px`;
    if (curve.length === 0)
      return {
        svg,
        lo: 0,
        hi: 0,
        hiFrac: null,
        loFrac: null,
        transitFrac: null,
        moonIconYFrac: null,
        ticks: [],
        cardinals: [],
      };

    const span = win.end.getTime() - win.start.getTime() || 1;
    // Fixed 0–90° Y scale so all objects are comparable (the phone's chart shares it). The plot is inset by padX so
    // the left axis (and a transit line at the window start) sits fully inside the viewBox instead of being clipped.
    const scale = altChartScale(win, { left: padX, right: W, top: padY, bottom: H - padY });
    const { xAt, yAt } = scale;

    // Left-axis graduations: faint gridlines at 0/20/40/60/80° (labels drawn in HTML).
    for (const { y } of scale.ticks) {
      const g = document.createElementNS(NS, 'line');
      g.setAttribute('x1', String(padX));
      g.setAttribute('x2', String(W));
      g.setAttribute('y1', String(y));
      g.setAttribute('y2', String(y));
      g.setAttribute('class', 'stroke-[var(--border-input)]');
      g.setAttribute('stroke-width', '0.5');
      g.setAttribute('vector-effect', 'non-scaling-stroke');
      svg.appendChild(g);
    }
    const ticks = scale.ticks.map(({ deg, y }) => ({ label: formatAlt(deg), frac: y / H }));

    // Left vertical axis — always present, so every chart has a consistent frame.
    const axis = document.createElementNS(NS, 'line');
    axis.setAttribute('x1', String(padX));
    axis.setAttribute('x2', String(padX));
    axis.setAttribute('y1', String(padY));
    axis.setAttribute('y2', String(H - padY));
    axis.setAttribute('class', 'stroke-[var(--border-input)]');
    axis.setAttribute('stroke-width', '1');
    axis.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.appendChild(axis);

    // Object's actual altitude extremes (for reference lines and labels).
    const alts = curve.map((s) => s.altDeg);
    const objLo = Math.max(0, Math.min(...alts));
    const objHi = Math.max(...alts);

    const mkRefLine = (y: number) => {
      const l = document.createElementNS(NS, 'line');
      l.setAttribute('x1', String(padX));
      l.setAttribute('x2', String(W));
      l.setAttribute('y1', String(y));
      l.setAttribute('y2', String(y));
      l.setAttribute('class', 'stroke-[var(--text-dim)]');
      l.setAttribute('stroke-width', '1');
      l.setAttribute('stroke-dasharray', '3 3');
      l.setAttribute('vector-effect', 'non-scaling-stroke');
      return l;
    };
    svg.appendChild(mkRefLine(yAt(objHi)));
    svg.appendChild(mkRefLine(yAt(objLo)));

    // Moon trajectory — drawn before the object curve so the accent object line
    // stays visually dominant. Thin, dashed, muted. Returns the y-fraction of the
    // moon's altitude at the window start so the phase icon can be pinned to the
    // left axis (a fixed spot), instead of wandering with the culmination point.
    let moonIconYFrac: number | null = null;
    if (moon && moon.curve.length > 0) {
      const mPts = moon.curve.map((s) => `${xAt(s.time).toFixed(1)},${yAt(s.altDeg).toFixed(1)}`);
      const mLine = document.createElementNS(NS, 'polyline');
      mLine.setAttribute('points', mPts.join(' '));
      mLine.setAttribute('class', 'fill-none stroke-[var(--moon-curve)]');
      mLine.setAttribute('stroke-width', '1');
      mLine.setAttribute('stroke-dasharray', '2 2');
      mLine.setAttribute('stroke-linejoin', 'round');
      mLine.setAttribute('stroke-linecap', 'round');
      mLine.setAttribute('vector-effect', 'non-scaling-stroke');
      svg.appendChild(mLine);
      moonIconYFrac = yAt(moon.curve[0].altDeg) / H; // altitude at the left edge
    }

    const pts = curve.map((s) => `${xAt(s.time).toFixed(1)},${yAt(s.altDeg).toFixed(1)}`);

    // Light fill under the trajectory, down to the object's min-altitude line.
    const yMinLine = yAt(objLo);
    const area = document.createElementNS(NS, 'path');
    area.setAttribute(
      'd',
      `M${pts[0].split(',')[0]},${yMinLine} L${pts.join(' L')} L${W},${yMinLine} Z`,
    );
    area.setAttribute('class', 'fill-[var(--accent-fill-sm)] stroke-none');
    svg.appendChild(area);

    // The trajectory curve itself.
    const line = document.createElementNS(NS, 'polyline');
    line.setAttribute('points', pts.join(' '));
    line.setAttribute('class', 'fill-none stroke-[var(--accent-border)]');
    line.setAttribute('stroke-width', '1.5');
    line.setAttribute('stroke-linejoin', 'round');
    line.setAttribute('stroke-linecap', 'round');
    line.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.appendChild(line);

    // Transit vertical dashed line (the "Transit" label is rendered in HTML).
    let transitFrac: number | null = null;
    const tFrac = (transitTime.getTime() - win.start.getTime()) / span;
    if (tFrac >= 0 && tFrac <= 1) {
      const tx = xAt(transitTime);
      // Fraction of the SVG width (accounts for the padX inset) so the HTML
      // overlay labels line up with the drawn line.
      transitFrac = tx / W;
      const vLine = document.createElementNS(NS, 'line');
      vLine.setAttribute('x1', tx.toFixed(1));
      vLine.setAttribute('x2', tx.toFixed(1));
      vLine.setAttribute('y1', String(padY));
      vLine.setAttribute('y2', String(H - padY));
      vLine.setAttribute('class', 'stroke-[var(--text-dim)]');
      vLine.setAttribute('stroke-width', '1');
      vLine.setAttribute('stroke-dasharray', '2 2');
      vLine.setAttribute('vector-effect', 'non-scaling-stroke');
      svg.appendChild(vLine);
    }

    // Azimuth graduations below the 0° line: a tick every 15° of azimuth (longer
    // at the intercardinals), and the four cardinals returned for HTML letters —
    // enough to read which way the scope points at any time of the night.
    // Crossings while the object is under the horizon are skipped.
    const cardinals: { frac: number; letter: string }[] = [];
    if (this.prefs.showCardinal !== false) {
      const crossings = thinCrossingsByX(
        azimuthCrossings(curve, TargetsView.AZ_STEP_DEG, 0),
        (c) => xAt(c.time),
        1, // viewBox units ≈ 0.83 % of the chart width
      );
      // Tick lengths are fixed in *pixels*, converted to viewBox units, so they
      // look the same in the 180 px plan rows and the 340 px popup chart.
      const tickU = (px: number) => (px * H) / heightPx;
      const y0 = H - padY;
      const segs = { minor: [] as string[], major: [] as string[] };
      for (const c of crossings) {
        const x = xAt(c.time).toFixed(1);
        if (isCardinalAz(c.azDeg)) {
          cardinals.push({ frac: xAt(c.time) / W, letter: cardinalLetter(c.azDeg) });
          continue; // the letter is the marker; a tick under it would collide
        }
        const bucket = c.azDeg % 45 === 0 ? segs.major : segs.minor;
        bucket.push(`M${x},${y0}v${tickU(c.azDeg % 45 === 0 ? 7 : 4).toFixed(2)}`);
      }
      // One path per tick class keeps the node count at 2 per chart.
      for (const d of [segs.minor, segs.major]) {
        if (d.length === 0) continue;
        const path = document.createElementNS(NS, 'path');
        path.setAttribute('d', d.join(''));
        path.setAttribute('class', 'stroke-[var(--text-dim)] fill-none');
        path.setAttribute('stroke-width', '1');
        path.setAttribute('vector-effect', 'non-scaling-stroke');
        svg.appendChild(path);
      }
    }

    return {
      svg,
      lo: objLo,
      hi: objHi,
      hiFrac: yAt(objHi) / H,
      loFrac: yAt(objLo) / H,
      transitFrac,
      moonIconYFrac,
      ticks,
      cardinals,
    };
  }

  /** FOV frame spec for a given gear setup (for the plan PDF). */
  private async getSelectedFovSpecs(setupId: string | null) {
    if (!setupId) return [];
    try {
      const setups = await getGearSetups();
      const setup = setups.find((s) => s.id === setupId);
      if (!setup) return [];
      return await buildFovFrameSpecs([{ ...setup, enabled: true }]);
    } catch (err) {
      reportUnknownRendererError('plan_fov_specs_failed', err, { setupId });
      return [];
    }
  }

  /** Imperative "add to plan" popover anchored to a button. */
  private openPlanPicker(
    anchorEl: HTMLElement,
    dsoId: string,
    // When set (a multiple star, not a catalogued DSO), rows add a custom-location entry
    // at these coords instead of a DSO-anchored one — add-only, no membership toggle.
    customCoords?: { ra: number; dec: number },
  ): void {
    this.closePlanPicker();

    const picker = document.createElement('div');
    picker.className =
      'plan-picker fixed z-tooltip bg-panel border border-subtle rounded-md shadow-lg py-2 min-w-[220px] max-h-[60vh] overflow-auto';

    const title = document.createElement('div');
    title.className = 'px-3 pb-1 text-micro uppercase text-label';
    title.textContent = t('targets.plan.pickerTitle');
    markPiece(picker, { kind: 'popover', key: 'targets.plan.pickerTitle' });
    picker.appendChild(title);

    const list = document.createElement('div');
    picker.appendChild(list);

    const renderList = () => {
      list.innerHTML = '';
      for (const plan of this.plansStore.activePlans) {
        const rowBtn = document.createElement('button');
        rowBtn.type = 'button';
        rowBtn.className =
          'flex items-center gap-2 w-full text-left px-3 py-2 bg-transparent border-0 cursor-pointer text-primary hover:bg-[var(--accent-fill-sm)]';
        markPiece(rowBtn, { kind: 'option', record: plan.id });
        const check = document.createElement('span');
        check.className = 'w-4 shrink-0 text-bright';
        check.textContent = !customCoords && this.plansStore.isInPlan(dsoId, plan.id) ? '✓' : '';
        const label = document.createElement('span');
        label.className = 'flex-1 truncate';
        label.textContent = plan.name;
        rowBtn.appendChild(check);
        rowBtn.appendChild(label);
        rowBtn.addEventListener('click', async () => {
          if (customCoords) {
            await this.plansStore.addCustomEntry(plan.id, customCoords.ra, customCoords.dec);
            this.closePlanPicker();
          } else {
            await this.plansStore.toggleEntry(plan.id, dsoId);
            renderList();
            this.refreshAllPlanButtons();
          }
        });
        list.appendChild(rowBtn);
      }
    };
    renderList();
    // The cache can be out of date (plans created, renamed or deleted from another
    // window or device), so re-read the plans each time the picker opens.
    void this.plansStore.load().then(() => {
      if (this.planPickerEl === picker) renderList();
    });

    const sep = document.createElement('div');
    sep.className = 'border-t border-subtle my-1';
    picker.appendChild(sep);

    const newRow = document.createElement('button');
    newRow.type = 'button';
    newRow.className =
      'flex items-center gap-2 w-full text-left px-3 py-2 bg-transparent border-0 cursor-pointer text-primary hover:bg-[var(--accent-fill-sm)]';
    newRow.textContent = '+ ' + t('targets.plan.newPlan');
    markPiece(newRow, { kind: 'option', key: 'targets.plan.newPlan' });
    newRow.addEventListener('click', async () => {
      const id = await this.plansStore.createPlan(this.defaultPlanName());
      if (id) {
        if (customCoords)
          await this.plansStore.addCustomEntry(id, customCoords.ra, customCoords.dec);
        else await this.plansStore.addEntry(id, dsoId);
      }
      if (customCoords) this.closePlanPicker();
      else renderList();
      this.refreshAllPlanButtons();
    });
    picker.appendChild(newRow);

    document.body.appendChild(picker);
    this.planPickerEl = picker;
    // Pin the picker to the button (native CSS anchoring where available, JS
    // scroll-tracking fallback otherwise). Right-aligned to the button edge.
    this.planPickerCleanup = attachAnchoredPanel(picker, anchorEl, {
      alignRight: true,
      onAnchorOutOfView: () => this.closePlanPicker(),
    });

    // Close on outside click / Escape (deferred so this click doesn't immediately close it).
    setTimeout(() => {
      this.planPickerOutside = (ev: MouseEvent) => {
        if (
          this.planPickerEl &&
          !this.planPickerEl.contains(ev.target as Node) &&
          ev.target !== anchorEl
        ) {
          this.closePlanPicker();
        }
      };
      this.planPickerEsc = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') this.closePlanPicker();
      };
      document.addEventListener('click', this.planPickerOutside);
      document.addEventListener('keydown', this.planPickerEsc);
    }, 0);
  }

  private closePlanPicker(): void {
    if (this.planPickerEl) {
      this.planPickerEl.remove();
      this.planPickerEl = null;
    }
    if (this.planPickerOutside) {
      document.removeEventListener('click', this.planPickerOutside);
      this.planPickerOutside = null;
    }
    if (this.planPickerEsc) {
      document.removeEventListener('keydown', this.planPickerEsc);
      this.planPickerEsc = null;
    }
    if (this.planPickerCleanup) {
      this.planPickerCleanup();
      this.planPickerCleanup = null;
    }
  }

  /** Refresh every result card's plan-list button highlight. */
  private refreshAllPlanButtons(): void {
    this.recommendRoot
      ?.querySelectorAll<HTMLButtonElement>('.target-card [data-plan-dso]')
      .forEach((btn) => {
        this.refreshPlanBtnState(btn, btn.getAttribute('data-plan-dso')!);
      });
  }
}
