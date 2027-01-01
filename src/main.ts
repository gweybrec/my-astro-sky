import { userMessage } from '@myastrosky/core/platform/error-report';
import './platform-init';
import { loadCatalog } from './star-catalog';
import { loadDSOCatalog } from './dso-catalog';
import { SkyMap } from '@myastrosky/render/sky-map';
import { PhotoOverlay } from './photo-overlay';
import { Gallery } from './gallery';
import { TargetsView } from './targets-view';
import {
  getPhotos,
  getGearSetups,
  getLatestVersion,
  repairPhotoSizes,
  makeMissingPhotoMediums,
  makeMissingSharedSkyMediums,
} from './api';
import { followDesktopStoredSolves } from './follow-stored-solves';
import { startOpenWith } from './open-with';
import { isUpdateAvailable, DISMISSED_UPDATE_KEY } from '@myastrosky/core/version-check';
import { buildFovFrameSpecs } from './fov-overlay';
import { getHemisphere } from '@myastrosky/core/projection';
import { computeFovTargetScale } from '@myastrosky/core/gear-presets';
import { getFilters } from '@myastrosky/core/gear-catalog';
import { setupUI } from './ui';
import { mountVueApp, openVueModal } from './modal-host';
import { pinia } from './pinia-instance';
import { useCanvasStore } from './stores/canvas';
import { useUiStore } from './stores/ui';
import { usePhotosStore } from './stores/photos';
import { watch } from 'vue';
import { useFovFramesStore } from '@myastrosky/app-state/stores/fov-frames';
import { createTargetPreview } from './target-preview';
import { usePoiCategoriesStore } from '@myastrosky/app-state/stores/poi-categories';
import { useSharedSkiesStore } from '@myastrosky/app-state/stores/shared-skies';
import { showErrorToast } from './toast';
import { getLang, t } from './i18n';
import { markPiece } from './piece';
import { reportRendererError, reportUnknownRendererError } from './error-reporter';
import { openDSOEditModal } from './dso-editor';
import { watchDialogs } from './dialog-a11y';
import { loadTheme, applyTheme } from './theme';
import { THEME_CHANGED_EVENT } from '@myastrosky/core/theme';
import { configureBatchKeep, createIndexedDbBatchStore, restoreBatch } from './batch-keep';
import '@myastrosky/core/buttons.css';
import 'virtual:uno.css';
import './styles/fonts.css';
import './styles/tokens.css';
import './style.css';
import './styles/canvas.css';

applyTheme(loadTheme());

window.addEventListener('error', (event) => {
  reportRendererError({
    category: 'renderer_uncaught_error',
    message: event.message || 'Uncaught renderer error',
    stack: event.error?.stack,
    context: {
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
    },
  });
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  reportUnknownRendererError('renderer_unhandled_rejection', reason);
});

async function init() {
  // Set document language and title
  document.documentElement.lang = getLang();
  document.title = t('app.title');
  // Every window, as it opens: a dialog named by its title, its ✕ named.
  watchDialogs();

  // Set loading text and button text from translations
  const loadingOverlay = document.getElementById('loading-overlay');
  const loadingText = loadingOverlay?.querySelector('.loading-text');
  if (loadingText) loadingText.textContent = t('app.loading');

  const togglePanel = document.getElementById('toggle-panel');
  if (togglePanel) {
    togglePanel.title = t('display.togglePanel');
    markPiece(togglePanel, { kind: 'icon-button', key: 'display.togglePanel' });
  }

  // Load star and DSO catalogs in parallel
  try {
    await Promise.all([loadCatalog(), loadDSOCatalog()]);
  } catch (err: any) {
    const { code, ref } = reportUnknownRendererError('catalog_load_failure', err);
    // Show error in loading overlay instead of spinner (as text: the message is never markup).
    if (loadingOverlay) {
      const box = document.createElement('div');
      box.className = 'loading-error';
      box.textContent = userMessage(err, 'app.catalogError');
      const refLine = document.createElement('div');
      refLine.className = 'text-small text-dim';
      refLine.textContent = `${t('errors.reference')} ${code} · ${ref}`;
      box.appendChild(refLine);
      loadingOverlay.replaceChildren(box);
    }
    return;
  }

  // Warm the filter catalog in the background: filter badges resolve their colour
  // synchronously and fall back to the generic token colours until it lands, so
  // this must not block (or fail) the boot sequence.
  void getFilters().catch((err) => reportUnknownRendererError('filter_catalog_load_failed', err));

  // Remove loading overlay
  if (loadingOverlay) {
    loadingOverlay.classList.add('fade-out');
    loadingOverlay.addEventListener('transitionend', () => loadingOverlay.remove());
  }

  // Init sky map
  const canvas = document.getElementById('sky-canvas') as HTMLCanvasElement;
  const skyMap = new SkyMap(canvas);
  const overlayCanvas = document.getElementById('overlay-canvas') as HTMLCanvasElement;
  skyMap.setOverlayCanvas(overlayCanvas);
  window.addEventListener(THEME_CHANGED_EVENT, () => skyMap.render());

  // Init photo overlay
  const overlayDiv = document.getElementById('photo-layer') as HTMLDivElement;
  const overlay = new PhotoOverlay(overlayDiv, () => skyMap.getView(), skyMap);
  // Supernova (and other positioned POI) pins, pulled by the sky map every frame.
  skyMap.setPoiPinSource(() => overlay.getPoiPins());

  // Init gallery
  const gallery = new Gallery();

  const uiStore = useUiStore(pinia);

  const canvasStore = useCanvasStore(pinia);

  // Init targets view
  const fovStore = useFovFramesStore(pinia);
  // "Afficher sur la carte" of a target puts a preview frame on it, removed once the target leaves the screen: another
  // view, the targets panel opened over the map, or another target shown.
  const targetPreview = createTargetPreview(fovStore);
  watch(
    () => [uiStore.currentViewMode, uiStore.targetsOverlayOpen] as const,
    ([mode, overlayOpen]) => {
      if (mode !== 'skymap' || overlayOpen) targetPreview.end();
    },
  );
  const targetsView = new TargetsView(skyMap, async (ra, dec, setupId) => {
    if (setupId) {
      try {
        const setups = await getGearSetups();
        const targetSetup = setups.find((s) => s.id === setupId);
        if (targetSetup) {
          const specs = await buildFovFrameSpecs([{ ...targetSetup, enabled: true }]);
          if (specs.length > 0) {
            const spec = specs[0];
            const view = skyMap.getView();
            const targetScale = computeFovTargetScale(
              spec.wDeg,
              spec.hDeg,
              dec,
              getHemisphere(),
              Math.min(view.width, view.height),
            );
            // Open the target as a free frame pinned to the sky, a preview: switches the
            // FOV system to free mode (the rest of the sky reflects it), shows the frame,
            // and opens the frame-manager popup.
            targetPreview.show(setupId, ra, dec);
            uiStore.switchView('skymap');
            skyMap.navigateTo(ra, dec, targetScale);
            fovStore.requestPopupOpen();
            return;
          }
        }
      } catch {
        /* fall through */
      }
    }

    // Without a setup's frame: the target shown before leaves the screen.
    targetPreview.end();
    uiStore.switchView('skymap');
    skyMap.navigateTo(ra, dec, Math.max(skyMap.getView().scale, 800));
  });
  targetsView.onEditDSO = (dso) => {
    openDSOEditModal(dso, () => {
      skyMap.render();
    });
  };

  // Update photo transforms and outlines when map view changes. While the view moves a photo with a medium copy loads
  // no full picture (the copy stands in); once it has stopped for 100 ms the photos are placed again and may load it.
  // One timer per gesture, put off while the view keeps moving.
  const PHOTOS_FROZEN_MS = 100;
  let interactionTimer: ReturnType<typeof setTimeout> | null = null;
  let lastMove = 0;
  const unfreezeWhenStill = () => {
    const wait = lastMove + PHOTOS_FROZEN_MS - performance.now();
    if (wait > 0) {
      interactionTimer = setTimeout(unfreezeWhenStill, wait);
      return;
    }
    interactionTimer = null;
    overlayDiv.classList.remove('photos-frozen');
    overlay.updateTransforms();
  };
  skyMap.setOnViewChange((reason) => {
    // The freeze is an interaction optimisation, so it only applies to real view moves.
    // A 'skyClock' tick (local-sky mode advancing the simulated clock) fires twice a
    // second under an idle cursor — freezing on those would blink the photos forever.
    if (reason !== 'skyClock') {
      lastMove = performance.now();
      if (!interactionTimer) {
        overlayDiv.classList.add('photos-frozen');
        interactionTimer = setTimeout(unfreezeWhenStill, PHOTOS_FROZEN_MS);
      }
    }
    overlay.updateTransforms(interactionTimer !== null);
    skyMap.setPhotoOutlines(overlay.getPhotoCanvasOutlines(skyMap.getView()));
  });

  // Resize handler
  window.addEventListener('resize', () => skyMap.resize());

  // Register gallery and targetsView in canvas store so uiStore.switchView can use them
  useCanvasStore(pinia).init(skyMap, overlay, gallery, targetsView);

  // Sync photos store from overlay whenever photos change
  const photosStore = usePhotosStore(pinia);
  overlay.addOnPhotosChanged(() => photosStore.syncFromOverlay());

  // Setup view tab labels
  document.getElementById('tab-skymap')!.textContent = t('app.viewModeSkymap') || 'Sky Map';
  document.getElementById('tab-gallery')!.textContent = t('app.viewModeGallery') || 'Gallery';
  document.getElementById('tab-plans')!.textContent = t('targets.viewMode') || 'Plans';

  for (const [id, key] of [
    ['tab-skymap', 'app.viewModeSkymap'],
    ['tab-gallery', 'app.viewModeGallery'],
    ['tab-plans', 'targets.viewMode'],
  ])
    markPiece(document.getElementById(id)!, { kind: 'tab', key });

  document
    .getElementById('tab-skymap')!
    .addEventListener('click', () => uiStore.switchView('skymap'));
  document
    .getElementById('tab-gallery')!
    .addEventListener('click', () => uiStore.switchView('gallery'));
  document
    .getElementById('tab-plans')!
    .addEventListener('click', () => uiStore.switchView('plans'));

  // Allow other modules to switch to skymap programmatically
  window.addEventListener('switchToSkymap', () => uiStore.switchView('skymap'));

  // Setup UI (panel, buttons, tooltips)
  setupUI(skyMap, overlay, gallery);

  // Mount Vue app after setupUI so modal callbacks are wired.
  mountVueApp(skyMap, overlay);

  // Load user-managed POI categories (shared by editors and filters). Push them into
  // the overlay + gallery so POI chips and filters resolve names/colours, and re-push
  // whenever the categories change (create/edit/delete).
  const poiCategoriesStore = usePoiCategoriesStore(pinia);
  const pushPoiCategories = () => {
    overlay.setPoiCategories(poiCategoriesStore.categories);
    gallery.setPoiCategories(poiCategoriesStore.categories);
  };
  poiCategoriesStore.$subscribe(pushPoiCategories);
  poiCategoriesStore.load().then(pushPoiCategories);

  // The visited skies shown, if any: their photos go to the map and the gallery beside (or instead of) the user's
  // own, and follow the skies ticked and a visit opened, updated or deleted.
  const sharedSkies = useSharedSkiesStore(pinia);
  watch(
    () => [sharedSkies.visitPhotos, sharedSkies.ownShown] as const,
    () => {
      overlay.setOwnPhotosShown(sharedSkies.ownShown);
      overlay.setVisitPhotos(sharedSkies.visitPhotos, sharedSkies.visitPoiCategories);
      overlay.updateTransforms();
      gallery.setVisit({
        photos: sharedSkies.visitPhotos,
        ownShown: sharedSkies.ownShown,
        poiCategories: sharedSkies.visitPoiCategories,
      });
      skyMap.setPhotoOutlines(overlay.getPhotoCanvasOutlines(skyMap.getView()));
      skyMap.render();
    },
  );
  void sharedSkies.load();

  // Load existing photos from backend
  try {
    const [photos, setups] = await Promise.all([
      getPhotos(),
      getGearSetups().catch(() => [] as Awaited<ReturnType<typeof getGearSetups>>),
    ]);
    gallery.setGearSetups(setups);
    overlay.loadPhotos(photos);
    gallery.loadPhotos(photos);
    // Ensure outlines are drawn on initial load (onViewChange hasn't fired yet)
    skyMap.setPhotoOutlines(overlay.getPhotoCanvasOutlines(skyMap.getView()));
    skyMap.render();
    void followDesktopStoredSolves(photos, overlay, skyMap, gallery);
  } catch (err) {
    showErrorToast(err, 'app.photosLoadError', { category: 'photos_load_failed' });
  }
}

/**
 * The photos of "Ajouter des photos" not saved when the app was left (kept in the browser's database): the window opens
 * again with them, before any other window, so that one opened later (the update notice) comes back to it.
 */
async function reopenAddPhotos() {
  if (typeof indexedDB === 'undefined') return;
  configureBatchKeep(createIndexedDbBatchStore(indexedDB));
  const kept = await restoreBatch();
  if (kept.length === 0) return;
  useUiStore(pinia).pendingBatchRestored = kept;
  openVueModal('batchUpload');
}

/**
 * Compare the running build's version against the latest GitHub release and,
 * when a newer version exists and has not already been dismissed, open the
 * update-available modal. Fails silently — a version check must never disrupt
 * startup or annoy offline users.
 */
async function checkForUpdate() {
  try {
    const latest = await getLatestVersion();
    if (!latest?.version) return;
    if (!isUpdateAvailable(__APP_VERSION__, latest.version)) return;

    let dismissed: string | null = null;
    try {
      dismissed = localStorage.getItem(DISMISSED_UPDATE_KEY);
    } catch {
      /* ignore */
    }
    if (dismissed === latest.version) return;

    const uiStore = useUiStore(pinia);
    uiStore.pendingUpdate = { latest: latest.version, url: latest.url };
    openVueModal('update');
  } catch (err) {
    reportUnknownRendererError('update_check_failure', err);
  }
}

/**
 * Last at start-up: the photos stored without a size take the size of their picture, then the large photos without a
 * medium-sized copy get one; each time any changed, the sky map and the gallery are given the photos again. A failure
 * is only reported.
 */
async function repairStoredPhotos() {
  try {
    if ((await repairPhotoSizes()) > 0) await reloadPhotos();
  } catch (err) {
    reportUnknownRendererError('photo_size_repair_failure', err);
  }
  try {
    if ((await makeMissingPhotoMediums()) > 0) await reloadPhotos();
  } catch (err) {
    reportUnknownRendererError('photo_medium_failure', err);
  }
  try {
    // The same for the visited skies: the sky shown is read again when a copy was made.
    if ((await makeMissingSharedSkyMediums()) > 0)
      await useSharedSkiesStore(pinia).loadVisitPhotos();
  } catch (err) {
    reportUnknownRendererError('shared_sky_medium_failure', err);
  }
}

/** Gives the sky map and the gallery the stored photos again. */
async function reloadPhotos() {
  const photos = await getPhotos();
  const { overlay, gallery, skyMap } = useCanvasStore(pinia);
  overlay?.loadPhotos(photos);
  // loadPhotos skips the photos already on the map: give those their new data (a medium copy, a repaired size) and
  // place them again, so they show the picture that now suits them.
  overlay?.updatePhotosData(photos);
  overlay?.updateTransforms();
  gallery?.loadPhotos(photos);
  if (overlay && skyMap) {
    skyMap.setPhotoOutlines(overlay.getPhotoCanvasOutlines(skyMap.getView()));
    skyMap.render();
  }
  usePhotosStore(pinia).syncFromOverlay();
}

init()
  .then(() => reopenAddPhotos())
  // After "Ajouter des photos" reopened: files opened with "Open with MyAstroSky" join it.
  .then(() => startOpenWith(window.electronAPI))
  .then(() => checkForUpdate())
  .then(() => repairStoredPhotos())
  .catch((err) => {
    reportUnknownRendererError('app_init_failure', err);
  });
