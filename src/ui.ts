import { openVueModal } from './modal-host';
import { pinia } from './pinia-instance';
import { useDisplayStore } from '@myastrosky/app-state/stores/display';
import { useSettingsStore } from '@myastrosky/app-state/stores/settings';
import { useUiStore } from './stores/ui';
import { usePhotosStore } from './stores/photos';
import { useSkyTimeStore } from '@myastrosky/app-state/stores/sky-time';
import { useHorizonStore } from './stores/horizon';
import { altitudeAtDeg, transitTonight } from '@myastrosky/core/sky-geometry';
import { formatClock24 } from '@myastrosky/core/targets/format';
import { formatAlt } from '@myastrosky/core/format-utils';
import { starDisplayName, formatMultiplicity } from './star-catalog';
import {
  loadSettings,
  saveSettings,
  normalizeRotationDeg,
} from '@myastrosky/core/display-settings';
import { loadSkyTimeSettings } from '@myastrosky/core/sky-time-settings';
import mountainSvg from './icons/mountain.svg?raw';
import type {
  Star,
  DSO,
  ViewMode,
  Photo,
  PlateSolveResult,
  PhotoCorrespondence,
  PhotoIntegration,
  ConstellationStyle,
  PointOfInterest,
} from '@myastrosky/core/types';
import { isIAUStyle } from '@myastrosky/core/types';
import { SkyMap } from '@myastrosky/render/sky-map';
import type { ViewChangeCallback } from '@myastrosky/core/sky-map-types';
import { PhotoOverlay } from './photo-overlay';
import { Gallery } from './gallery';
import { getDSOTypeName, searchUnified, searchDSOs } from '@myastrosky/core/search';
import {
  uploadPhoto,
  submitPlateSolve,
  pollPlateSolve,
  solveWCS,
  updatePhotoMetadata,
  updatePhotoOrder,
  getPhotos,
} from './api';
import type { ServerSettings, SolverAvailability } from './api';
import { getSolverAvailability } from './api';
import { DSO_CATALOGS_ALL, findDSOsInImage, isOtherCatalogDso } from './dso-catalog';
import { computeAffineTransform } from '@myastrosky/core/affine';
import { setHemisphere } from '@myastrosky/core/projection';
import { showToast } from './toast';
import { t, getLang, setLang } from './i18n';
import { showMetadataEditor } from './metadata-editor';
import { stripExtension } from './file-utils';
import { openDSOEditModal } from './dso-editor';
import { buildPhotoQueryMatches, smartSortPhotos } from '@myastrosky/core/photo-search';
import { filterDrawOrderPhotos } from '@myastrosky/core/photo-draw-order';
import { confirmPhotoDelete } from './photo-delete-confirm';

function formatRA(raDeg: number): string {
  const raH = raDeg / 15;
  const h = Math.floor(raH);
  const m = Math.floor((raH - h) * 60);
  const s = ((raH - h) * 60 - m) * 60;
  return `${h}h ${m.toString().padStart(2, '0')}m ${s.toFixed(1).padStart(4, '0')}s`;
}

function formatDec(decDeg: number): string {
  const sign = decDeg >= 0 ? '+' : '−';
  const abs = Math.abs(decDeg);
  const d = Math.floor(abs);
  const m = Math.floor((abs - d) * 60);
  const s = ((abs - d) * 60 - m) * 60;
  return `${sign}${d}° ${m.toString().padStart(2, '0')}' ${s.toFixed(0).padStart(2, '0')}"`;
}

function formatSize(majAxis: number | null, minAxis: number | null): string {
  if (majAxis === null) return '–';
  const maj = majAxis >= 1 ? `${majAxis.toFixed(1)}'` : `${(majAxis * 60).toFixed(0)}"`;
  if (minAxis === null || Math.abs(majAxis - minAxis) < 0.1) return maj;
  const min = minAxis >= 1 ? `${minAxis.toFixed(1)}'` : `${(minAxis * 60).toFixed(0)}"`;
  return `${maj} × ${min}`;
}

function formatRating(rating: number | null): string {
  if (rating === null) return '';
  return '★'.repeat(rating) + '☆'.repeat(5 - rating);
}

function formatDifficulty(difficulty: number | null): string {
  if (difficulty === null) return '';
  return '◆'.repeat(difficulty) + '◇'.repeat(5 - difficulty);
}

export { positionPopup } from './popup-utils';
import { positionPopup } from './popup-utils';
import { initObservatories } from './observatory-ui';

export let triggerSelectDSOForPhotoChip: (dsoId: string) => void = () => {};
export let triggerBatchModal: (files: File[]) => void = () => {};
/** Opens "Ajouter des photos" with stored photos (a gallery photo "À résoudre"), to place them. */
export let triggerBatchModalWithPhotos: (photos: Photo[]) => void = () => {};
export let triggerAsteroidModal: (
  photo: Photo,
  onIdentified: (photo: Photo, pois: PointOfInterest[]) => void,
) => void = () => {};
export let triggerSupernovaModal: (
  photo: Photo,
  onIdentified: (photo: Photo, pois: PointOfInterest[]) => void,
) => void = () => {};
export let triggerCometModal: (
  photo: Photo,
  onIdentified: (photo: Photo, pois: PointOfInterest[]) => void,
) => void = () => {};
export let triggerPoiAddModal: (
  photo: Photo,
  onIdentified: (photo: Photo, pois: PointOfInterest[]) => void,
) => void = () => {};
export let setDSOHighlight: (id: string | null) => void = () => {};
let _selectDSOInSearch: (dsoId: string) => void = () => {};
export function setSelectDSOInSearchHandler(fn: (dsoId: string) => void) {
  _selectDSOInSearch = fn;
}
/** Selects a DSO as a click on it does: the map goes to it and its information panel opens. */
export function selectDSOInSearch(dsoId: string) {
  _selectDSOInSearch(dsoId);
}
let _selectStarInSearch: (star: Star) => void = () => {};
/** The search panel's way to show a star as when it is chosen in the search (a click on it on the map). */
export function setSelectStarInSearchHandler(fn: (star: Star) => void) {
  _selectStarInSearch = fn;
}
let _clearDSOSelection: () => void = () => {};
export function setClearDSOSelectionHandler(fn: () => void) {
  _clearDSOSelection = fn;
}
let _focusSearchInput: () => void = () => {};
export function setFocusSearchInputHandler(fn: () => void) {
  _focusSearchInput = fn;
}
export function focusSearchInput() {
  _focusSearchInput();
}

export function setupUI(skyMap: SkyMap, overlay: PhotoOverlay, gallery: Gallery) {
  const panel = document.getElementById('side-panel')!;
  const appRoot = document.getElementById('app');

  const settings = loadSettings();
  // The selected DSO's ring is drawn by the map on its overlay canvas, above the photos.
  const setHighlightedDSOState = (dsoId: string | null) => {
    skyMap.setHighlightedDSO(dsoId);
  };

  // Refresh photo outlines and gallery when photos change
  overlay.addOnPhotosChanged(() => {
    skyMap.setPhotoOutlines(overlay.getPhotoCanvasOutlines(skyMap.getView()));
    skyMap.render();
    gallery.loadPhotos(overlay.getPlacedPhotos().map((p) => p.photo));
  });

  // Clicking a photo on the sky map selects it in the photos panel; a visited sky's photo too (its card offers no
  // change of the photo itself).
  const shownPhotoNamed = (name: string) =>
    overlay.getShownPhotos().find((p) => p.photo.originalName === name);
  skyMap.setOnPhotoClick((photoName) => {
    const placed = shownPhotoNamed(photoName);
    if (placed) usePhotosStore(pinia).selectPhoto(placed.photo.id);
  });

  // Clicking a DSO on the sky map triggers the same search-display flow as the search box
  skyMap.setOnDSOClick((dso) => {
    _selectDSOInSearch(dso.id);
  });
  // ...and so does clicking a star: its panel, as when it is chosen in the search.
  skyMap.setOnStarTap((star) => {
    _selectStarInSearch(star);
  });

  // Right-clicking the sky map clears the active DSO/star selection
  skyMap.setOnClearSelection(() => {
    _clearDSOSelection();
  });
  // ...and lets go of the selected photo when it lands outside that photo.
  skyMap.setPhotoSelection({
    selectedName: () => {
      const id = usePhotosStore(pinia).selectedPhotoId;
      if (!id) return null;
      return overlay.getShownPhotos().find((p) => p.photo.id === id)?.photo.originalName ?? null;
    },
    clear: () => usePhotosStore(pinia).selectPhoto(null),
  });

  // "Afficher sur la carte" of a gallery photo: the map goes to the photo, selected as a click on it does. The object or
  // star selected before is let go: its panel would show something off screen.
  gallery.onNavigateToMap = (photo) => {
    _clearDSOSelection();
    usePhotosStore(pinia).selectPhoto(photo.id);
    window.dispatchEvent(new CustomEvent('switchToSkymap', {}));
    setTimeout(() => {
      const view = skyMap.getView();
      const fit = overlay.getPhotoCenterAndScale(photo.id, view.width, view.height);
      if (fit) skyMap.navigateTo(fit.ra, fit.dec, fit.scale);
    }, 80);
  };

  // Delete photo from gallery
  gallery.onDeletePhoto = (photo) => {
    overlay.hidePhoto(photo.id);
    showToast({
      message: t('photos.deleted', { name: photo.originalName }),
      type: 'undo',
      duration: 5000,
      actionLabel: t('photos.undo'),
      onAction: () => {
        overlay.unhidePhoto(photo.id);
      },
      onExpire: () => {
        overlay.removePhoto(photo.id);
      },
    });
  };

  // A photo turned in the gallery: the map shows its new picture where the old one was
  gallery.onPhotoTurned = (turned) => {
    overlay.replacePhoto(turned);
    usePhotosStore(pinia).syncFromOverlay();
  };

  // A gallery photo "À résoudre": "Ajouter des photos" opens with it, over the map (placing by hand works there).
  gallery.onPlacePhoto = (photo) => {
    useUiStore(pinia).switchView('skymap');
    triggerBatchModalWithPhotos([photo]);
  };

  // Sync metadata edits from gallery back to overlay and photos panel
  gallery.onPhotoMetadataUpdated = (updated) => {
    overlay.updatePhotoData(updated);
    usePhotosStore(pinia).syncFromOverlay();
  };

  // Wire callbacks for Vue photo panel
  triggerSelectDSOForPhotoChip = (dsoId) => {
    _selectDSOInSearch(dsoId);
  };
  triggerBatchModal = (files) => {
    useUiStore(pinia).pendingBatchFiles = files;
    openVueModal('batchUpload');
  };
  triggerBatchModalWithPhotos = (photos) => {
    useUiStore(pinia).pendingBatchPhotos = photos;
    openVueModal('batchUpload');
  };
  triggerAsteroidModal = (photo, onIdentified) => {
    const store = useUiStore(pinia);
    store.pendingAsteroidPhoto = photo;
    store.pendingAsteroidOnIdentified = onIdentified;
    openVueModal('asteroidIdentify');
  };
  triggerSupernovaModal = (photo, onIdentified) => {
    const store = useUiStore(pinia);
    store.pendingSupernovaPhoto = photo;
    store.pendingSupernovaOnIdentified = onIdentified;
    openVueModal('supernovaIdentify');
  };
  triggerCometModal = (photo, onIdentified) => {
    const store = useUiStore(pinia);
    store.pendingCometPhoto = photo;
    store.pendingCometOnIdentified = onIdentified;
    openVueModal('cometIdentify');
  };
  triggerPoiAddModal = (photo, onIdentified) => {
    const store = useUiStore(pinia);
    store.pendingPoiAddPhoto = photo;
    store.pendingPoiAddOnIdentified = onIdentified;
    openVueModal('poiAdd');
  };
  setDSOHighlight = setHighlightedDSOState;

  // Load server settings early so solver dropdowns know which options are available
  useSettingsStore(pinia).load();

  // ─── Star tooltip ───────────────────────────────────────────────────────────
  skyMap.setOnStarHover((star: Star | null, x: number, y: number) => {
    const ui = useUiStore(pinia);
    const ds = useDisplayStore(pinia);
    if (!star || !ds.showStarTooltips || ui.isSkyTooltipSuppressed(x, y)) {
      ui.setSkyTooltip(null, x, y);
      return;
    }
    const st = useSkyTimeStore(pinia);
    const showAltitude = st.mode === 'date' && st.lat !== null && st.lon !== null;
    const altStr = showAltitude
      ? formatAlt(altitudeAtDeg(star.ra, star.dec, st.lat!, st.lon!, st.simDate))
      : null;
    const transit = showAltitude
      ? transitTonight(star.ra, star.dec, st.lat!, st.lon!, st.simDate)
      : null;
    let html: string;
    if (ds.simplifiedDSOTooltips) {
      const multiLine = star.multiplicity
        ? `<div class="tooltip-mag">${formatMultiplicity(star.multiplicity)}</div>`
        : '';
      const altitudeLine = altStr
        ? `<div class="tooltip-mag">${t('dso.altitude')} ${altStr}</div>`
        : '';
      html = `<div class="dso-info-name">${starDisplayName(star)}</div><div class="tooltip-mag">${t('stars.magnitude')} ${star.mag.toFixed(2)}</div>${multiLine}${altitudeLine}`;
    } else {
      const rows: string[] = [];
      const desigParts: string[] = [];
      if (star.flam && star.constellation) desigParts.push(`${star.flam} ${star.constellation}`);
      if (star.bayer && star.constellation) desigParts.push(`${star.bayer} ${star.constellation}`);
      if (star.desig && !star.flam) desigParts.push(star.desig);
      if (desigParts.length)
        rows.push(`<tr><td>${t('stars.designation')}</td><td>${desigParts.join(' · ')}</td></tr>`);
      rows.push(`<tr><td>HIP</td><td>${star.hip}</td></tr>`);
      rows.push(`<tr><td>${t('stars.magnitude')}</td><td>${star.mag.toFixed(2)}</td></tr>`);
      if (star.multiplicity)
        rows.push(
          `<tr><td>${t('stars.multiplicity')}</td><td>${formatMultiplicity(star.multiplicity)}</td></tr>`,
        );
      if (star.constellation)
        rows.push(`<tr><td>${t('stars.constellation')}</td><td>${star.constellation}</td></tr>`);
      rows.push(
        `<tr><td>${t('dso.raDec')}</td><td>${formatRA(star.ra)} / ${formatDec(star.dec)}</td></tr>`,
      );
      if (altStr) rows.push(`<tr><td>${t('dso.altitude')}</td><td>${altStr}</td></tr>`);
      if (transit)
        rows.push(
          `<tr><td>${t('targets.results.bestTime')}</td><td>${formatClock24(transit)}</td></tr>`,
        );
      html = `<div class="dso-info-name">${starDisplayName(star)}</div><table class="dso-info-table">${rows.join('')}</table>`;
    }
    // Only full-mode tooltips carry the star (and thus the Add Frame / Add Mosaic
    // buttons); simplified tooltips stay minimal.
    ui.setSkyTooltip(html, x, y, null, ds.simplifiedDSOTooltips ? null : star);
  });

  // ─── DSO tooltip ────────────────────────────────────────────────────────────
  skyMap.setOnDSOHover((dso: DSO | null, x: number, y: number) => {
    const ui = useUiStore(pinia);
    const ds = useDisplayStore(pinia);
    if (!dso || !ds.showDSOTooltips || ui.isSkyTooltipSuppressed(x, y)) {
      ui.setSkyTooltip(null, x, y);
      return;
    }
    const st = useSkyTimeStore(pinia);
    const showAltitude = st.mode === 'date' && st.lat !== null && st.lon !== null;
    const altStr = showAltitude
      ? formatAlt(altitudeAtDeg(dso.ra, dso.dec, st.lat!, st.lon!, st.simDate))
      : null;
    const transit = showAltitude
      ? transitTonight(dso.ra, dso.dec, st.lat!, st.lon!, st.simDate)
      : null;
    let html: string;
    if (ds.simplifiedDSOTooltips) {
      const mainName = dso.displayName || dso.id;
      const magStr = dso.mag !== null ? dso.mag.toFixed(1) : '–';
      const altitudeLine = altStr
        ? `<div class="tooltip-mag">${t('dso.altitude')} ${altStr}</div>`
        : '';
      html = `<div class="dso-info-name">${mainName}</div><div class="tooltip-mag">${t('stars.magnitude')} ${magStr}</div>${altitudeLine}`;
    } else {
      const typeName = getDSOTypeName(dso.type);
      const magStr = dso.mag !== null ? dso.mag.toFixed(1) : '–';
      const sizeStr = formatSize(dso.majAxis, dso.minAxis);
      const isOther = isOtherCatalogDso(dso);
      const bestId = dso.catalogs[0] ?? dso.id;
      const stripWs = (s: string) => s.replace(/\s+/g, '');
      const headerStr = dso.displayName
        ? isOther || stripWs(dso.displayName).includes(stripWs(bestId))
          ? dso.displayName
          : `${dso.displayName} – ${bestId}`
        : bestId;
      const nameStr = `<div class="dso-info-name">${headerStr}</div>`;
      const sizeRow =
        sizeStr !== '–' ? `<tr><td>${t('dso.size')}</td><td>${sizeStr}</td></tr>` : '';
      const raDec = `${formatRA(dso.ra)} / ${formatDec(dso.dec)}`;
      const altitudeRow = altStr ? `<tr><td>${t('dso.altitude')}</td><td>${altStr}</td></tr>` : '';
      const transitRow = transit
        ? `<tr><td>${t('targets.results.bestTime')}</td><td>${formatClock24(transit)}</td></tr>`
        : '';
      const ratingRow =
        dso.rating !== null
          ? `<tr><td>${t('targets.ratingFilter')}</td><td>${formatRating(dso.rating)}</td></tr>`
          : '';
      const difficultyRow =
        dso.difficulty !== null
          ? `<tr><td>${t('targets.sort.difficulty')}</td><td>${formatDifficulty(dso.difficulty)}</td></tr>`
          : '';
      const crossRefs = dso.catalogs.slice(1);
      const crossRefRow =
        crossRefs.length > 0
          ? `<tr><td>${t('dso.alsoKnownAs')}</td><td>${crossRefs.join('<br>')}</td></tr>`
          : '';
      const emissionLinesRow = dso.emissionLines
        ? `<tr><td>${t('dso.emissionLines')}</td><td>${dso.emissionLines}</td></tr>`
        : '';
      html = `${nameStr}<table class="dso-info-table"><tr><td>${t('dso.type')}</td><td>${typeName}</td></tr><tr><td>${t('stars.magnitude')}</td><td>${magStr}</td></tr>${sizeRow}<tr><td>${t('dso.raDec')}</td><td>${raDec}</td></tr>${altitudeRow}${transitRow}${ratingRow}${difficultyRow}${emissionLinesRow}${crossRefRow}</table>`;
    }
    // Only full-mode tooltips carry the DSO (and thus the interactive action buttons);
    // simplified tooltips stay minimal.
    ui.setSkyTooltip(html, x, y, ds.simplifiedDSOTooltips ? null : dso);
  });

  // Named terrain summit → plain tooltip with the peak name, height, and the
  // altitude angle at which it sits on the skyline.
  skyMap.setOnSummitHover((summit, x: number, y: number) => {
    const ui = useUiStore(pinia);
    if (!summit || ui.isSkyTooltipSuppressed(x, y)) {
      ui.setSkyTooltip(null, x, y);
      return;
    }
    // Prefix the name with the mountain glyph so a summit tooltip is instantly
    // distinguishable from a star/DSO tooltip while sweeping the cursor around.
    const icon = mountainSvg.replace(
      '<svg ',
      '<svg width="14" height="14" style="vertical-align:-2px;margin-right:5px" ',
    );
    const html =
      `<div class="dso-info-name">${icon}${summit.name}</div>` +
      `<table class="dso-info-table">` +
      `<tr><td>${t('summit.elevation')}</td><td>${summit.elevationM.toLocaleString()} ${t('summit.metersUnit')}</td></tr>` +
      `<tr><td>${t('summit.distance')}</td><td>${summit.distanceKm} km</td></tr>` +
      `</table>`;
    ui.setSkyTooltip(html, x, y);
  });

  // Panel toggle → use store
  const uiStore = useUiStore(pinia);
  uiStore.panelCollapsed = panel.classList.contains('collapsed');
  document.getElementById('toggle-panel')!.addEventListener('click', () => {
    uiStore.setPanelCollapsed(!uiStore.panelCollapsed);
  });

  // ─── Apply initial settings to SkyMap and PhotoOverlay ───────────────────
  setHemisphere(settings.hemisphere);
  skyMap.setHemisphere(settings.hemisphere, settings.borderLatDeg);
  skyMap.setRotationDeg(settings.mapRotationDeg);
  overlay.setBorderParams(settings.hemisphere, settings.borderLatDeg);

  skyMap.setShowStars(settings.showStars);
  skyMap.setShowMilkyWay(settings.showMilkyWay);
  skyMap.setShowConstellationLines(settings.showConstellationLines);
  skyMap.setShowConstellationNames(
    isIAUStyle(settings.constellationStyle) ? settings.showConstellationNames : false,
  );
  if (settings.constellationStyle !== 'western') {
    skyMap.setConstellationStyle(settings.constellationStyle);
  }
  skyMap.setShowStarLabels(settings.showStarLabels);
  skyMap.setShowDSOLabels(settings.showDSOLabels);
  skyMap.setShowGrid(settings.showGrid);
  overlay.setShowPhotos(settings.showPhotos);
  overlay.setShowPois(settings.showPois);
  overlay.setVisiblePois(settings.visiblePois || {});
  overlay.setVisibleLabels(settings.visibleLabels || {});
  skyMap.setShowPhotoOutlines(settings.showPhotoOutlines);
  skyMap.setSkyOpacity(settings.skyOpacity);
  skyMap.setBackgroundOpacity(settings.backgroundOpacity);
  skyMap.setShowDSOs(settings.showDSOs);
  skyMap.setVisibleDSOTypes(new Set(settings.dsoTypes));
  skyMap.setVisibleDSOCatalogs(new Set(settings.dsoCatalogs));
  skyMap.setMaxStarCount(settings.maxStarCount);
  skyMap.setMaxDSOCount(settings.maxDSOCount);
  // Auto-density: the DSO budget is the live performance lever; reflect each tuned value
  // back into the display store so the (disabled) DSO slider tracks it.
  skyMap.setOnAutoDensityChange((dso) => {
    useDisplayStore(pinia).applyAutoDensity(dso);
  });
  skyMap.setAutoStarDensity(settings.autoStarDensity);
  skyMap.setAutoDSODensity(settings.autoDSODensity);
  skyMap.setMotionLOD(settings.reduceDetailWhileMoving);
  overlay.setDefaultOpacity(1.0);

  // ─── Apply initial sky-time settings (date mode / Moon / horizon location) ──────
  const skyTimeSettings = loadSkyTimeSettings();
  skyMap.setSkyTimeMode(skyTimeSettings.mode);
  // simDate comes from the store, not the raw snapshot: booting into date mode resets the
  // session's first activation to "now" (see activateDateMode), so the persisted ISO is
  // already stale by the time we get here and would show the sky for the wrong instant.
  skyMap.setSimDate(useSkyTimeStore(pinia).simDate);
  skyMap.setObserverLocation(skyTimeSettings.lat, skyTimeSettings.lon);
  skyMap.setShowMoon(skyTimeSettings.showMoon);
  skyMap.setShowSun(skyTimeSettings.showSun);
  skyMap.setShowPlanets(skyTimeSettings.showPlanets);
  skyMap.setShowAzimuthGrid(skyTimeSettings.showAzimuthGrid);
  skyMap.setShowCardinalPoints(skyTimeSettings.showCardinalPoints);
  skyMap.setShowTrajectory(skyTimeSettings.showTrajectory);
  // The persisted switch is kept outside date mode; the store's localSkyMode is whether it applies now.
  skyMap.setLocalSkyMode(useSkyTimeStore(pinia).localSkyMode);
  // Restore the persisted terrain (mountain) horizon profile onto the map.
  useHorizonStore(pinia).applyToCanvas();
  // Observatories: the single location of earlier versions becomes one (once); the map is seen from its own.
  void initObservatories();

  // ─── Hook into view change (dismiss tooltip, persist rotation, sync store) ──────────────
  const origOnViewChange = (skyMap as any)['onViewChange'] as ViewChangeCallback | null;
  skyMap.setOnViewChange((reason) => {
    origOnViewChange?.(reason);
    // The tooltip is anchored to a fixed screen position; once the sky pans/zooms it
    // is stale, so dismiss it as soon as the view starts moving. A 'skyClock' change is
    // not a view move — in local-sky mode the simulated clock re-derives the zenith
    // projection every tick, and dismissing on that would kill the tooltip once a
    // second under a perfectly still cursor. Drift there is handled by resolveHover()'s
    // grace on the next mousemove instead.
    const uiForTooltip = useUiStore(pinia);
    if (reason !== 'skyClock' && uiForTooltip.skyTooltipHtml) uiForTooltip.hideSkyTooltipNow();
    const currentRotation = normalizeRotationDeg(skyMap.getView().rotationDeg);
    if (currentRotation !== settings.mapRotationDeg) {
      settings.mapRotationDeg = currentRotation;
      saveSettings(settings);
    }
    useDisplayStore(pinia).onMapViewChanged(currentRotation);
  });

  // ─── Initialise section visibility for current view mode ─────────────────
  uiStore.switchView(uiStore.currentViewMode);
}
