import { userMessage } from '@myastrosky/core/platform/error-report';
import type {
  PhotoCorrespondence,
  Star,
  ViewState,
  ManualPlacement,
  PhotoIntegration,
  PointOfInterest,
} from '@myastrosky/core/types';
import { project, unproject } from '@myastrosky/core/projection';
import { reportUnknownRendererError } from './error-reporter';

import {
  buildSyntheticCorrespondences,
  currentPlacement,
  photoSkyModel,
  withAngleOnSky,
  formatZoomPercent,
} from '@myastrosky/core/photo-placement';
import {
  deletePhotoAPI,
  searchStarsAPI,
  searchStarsByPosition,
  updatePhotoManualPlacement,
  photoFileUrl,
  type AstrometrySubmissionPage,
} from './api';
import {
  SUBMISSIONS_PAGE_SIZE,
  isSubmissionsRateLimited,
  loadSubmissionPage,
} from '@myastrosky/app-state/astrometry-submissions';
import { searchUnified } from '@myastrosky/core/search';

/** A (possibly relative) address as an `<img>`'s `src` reports it. */
const absoluteUrl = (url: string): string => new URL(url, document.baseURI).href;
import { showToast, showErrorToast } from './toast';
import { findDSOsInImage } from './dso-catalog';

import type { SkyMap } from '@myastrosky/render/sky-map';
import { PhotoLayer, applyManualTransform, type PlacedPhoto } from '@myastrosky/render/photo-layer';
export type { PlacedPhoto };
import type { ViewChangeCallback } from '@myastrosky/core/sky-map-types';
import { t } from './i18n';
import { stripExtension } from './file-utils';
import {
  MIN_IDENTIFIED_POINTS,
  raDecFromSexagesimal,
  starDisplayLabel,
} from '@myastrosky/core/star-identify';

import trashSvg from './icons/trash.svg?raw';
import { createImageZoomPan } from './image-zoom';
import { markPiece } from './piece';
import { logDebug } from '@myastrosky/core/platform/log';

/** Result of the manual star-identification sub-modal (see openManualIdentifyModal). */
export type ManualIdentifyResult =
  | { action: 'validate'; correspondences: PhotoCorrespondence[] }
  | ({ action: 'manual-placement' } & ManualPlacementResult)
  | { action: 'cancel' };

/** A photo dragged into place on the map (see openManualPlacement), not saved yet. */
export interface ManualPlacementResult {
  correspondences: PhotoCorrespondence[];
  placement: ManualPlacement;
  /** The catalogue objects the placed photo covers. */
  dsoIds: string[];
}

const MARKER_COLORS = ['#ff4444', '#44cc44', '#4488ff'];
const DEFAULT_INTEGRATION_FILTERS = ['L', 'R', 'G', 'B', 'Ha', 'OIII', 'SII', 'RGB'];

function normalizeIntegrationFilterKey(value: string): string {
  return value.trim().toLowerCase();
}

function sanitizeIntegrationRows(rows: PhotoIntegration[]): PhotoIntegration[] {
  return rows.map((row) => ({
    frames:
      Number.isInteger(Number(row.frames)) && Number(row.frames) >= 0 ? Number(row.frames) : 0,
    seconds:
      Number.isInteger(Number(row.seconds)) && Number(row.seconds) >= 0 ? Number(row.seconds) : 0,
    filter: row.filter.trim(),
  }));
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

let _currentTooltipAnchor: HTMLElement | null = null;

function _dismissTooltip(anchorElement: HTMLElement): boolean {
  const existing = document.querySelector('.hints-info-tooltip');
  if (!existing) return false;
  existing.remove();
  const wasSame = _currentTooltipAnchor === anchorElement;
  _currentTooltipAnchor = null;
  return wasSame; // true = same icon clicked again (toggle → don't reopen)
}

/**
 * Show hints information tooltip near the info icon
 */
function showHintsInfoTooltip(anchorElement: HTMLElement) {
  if (_dismissTooltip(anchorElement)) return; // toggle off

  const tooltip = document.createElement('div');
  tooltip.className = 'hints-info-tooltip';

  // Close button
  const closeBtn = document.createElement('button');
  closeBtn.className = 'hints-info-close';
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', () => tooltip.remove());
  tooltip.appendChild(closeBtn);

  // Title
  const title = document.createElement('h3');
  title.textContent = t('modal.hintsInfoTitle') || 'Automatic Solving - Help';
  tooltip.appendChild(title);

  // Intro
  const intro = document.createElement('p');
  intro.textContent =
    t('modal.hintsInfoIntro') ||
    'Automatic solving identifies stars in your photo to place it on the sky map.';
  tooltip.appendChild(intro);

  // Options section
  const optionsTitle = document.createElement('h4');
  optionsTitle.textContent = t('modal.hintsInfoOptions') || 'Available options';
  tooltip.appendChild(optionsTitle);

  const optionsList = document.createElement('ul');

  const solveFieldItem = document.createElement('li');
  solveFieldItem.innerHTML =
    t('modal.hintsInfoSolveField') ||
    '<strong>solve-field (local)</strong>: Local astrometry.net solver, accurate and private. Requires index files installation (~2.4GB). Takes 10-30 seconds.';
  optionsList.appendChild(solveFieldItem);

  const astapItem = document.createElement('li');
  astapItem.innerHTML =
    t('modal.hintsInfoASTAP') ||
    '<strong>ASTAP (local)</strong>: Fast (~3-5 seconds) but requires local installation. Works best with position hints.';
  optionsList.appendChild(astapItem);

  const onlineItem = document.createElement('li');
  onlineItem.innerHTML =
    t('modal.hintsInfoOnline') ||
    '<strong>Online (astrometry.net)</strong>: Cloud service, accurate but may take 30-60 seconds. Works for most images.';
  optionsList.appendChild(onlineItem);

  const wcsItem = document.createElement('li');
  wcsItem.innerHTML =
    t('modal.hintsInfoWCS') ||
    '<strong>Metadata (WCS)</strong>: Reads coordinates already present in FITS/TIFF files (instant).';
  optionsList.appendChild(wcsItem);

  tooltip.appendChild(optionsList);

  // Recommendations section
  const recoTitle = document.createElement('h4');
  recoTitle.textContent = t('modal.hintsInfoRecommendations') || 'Recommendations';
  tooltip.appendChild(recoTitle);

  const recoList = document.createElement('ul');

  const hintsItem = document.createElement('li');
  hintsItem.textContent =
    t('modal.hintsInfoUseHints') ||
    'For images with few bright stars (galaxies, nebulae), enter the target object name in the field above.';
  recoList.appendChild(hintsItem);

  const fovHintItem = document.createElement('li');
  fovHintItem.textContent =
    'If you know your image field of view (FOV), entering it significantly improves ASTAP solving reliability.';
  recoList.appendChild(fovHintItem);

  const minStarsItem = document.createElement('li');
  minStarsItem.textContent =
    t('modal.hintsInfoMinStars') ||
    'ASTAP requires ~100-300 detectable stars in the image (magnitude up to 16).';
  recoList.appendChild(minStarsItem);

  const fovItem = document.createElement('li');
  fovItem.textContent =
    t('modal.hintsInfoFOV') || 'Works best for fields 0.5° to 10° (most amateur photos).';
  recoList.appendChild(fovItem);

  tooltip.appendChild(recoList);

  // Troubleshooting section
  const troubleTitle = document.createElement('h4');
  troubleTitle.textContent = t('modal.hintsInfoTroubleshooting') || 'If solving fails';
  tooltip.appendChild(troubleTitle);

  const troubleList = document.createElement('ul');

  const tryHintsItem = document.createElement('li');
  tryHintsItem.textContent =
    t('modal.hintsInfoTryHints') || 'Try adding a position hint (object name).';
  troubleList.appendChild(tryHintsItem);

  const tryOnlineItem = document.createElement('li');
  tryOnlineItem.textContent = t('modal.hintsInfoTryOnline') || 'Use online solving if ASTAP fails.';
  troubleList.appendChild(tryOnlineItem);

  const manualItem = document.createElement('li');
  manualItem.textContent =
    t('modal.hintsInfoManual') || 'As a last resort, use manual star identification.';
  troubleList.appendChild(manualItem);

  tooltip.appendChild(troubleList);

  // Position near the icon
  _currentTooltipAnchor = anchorElement;
  document.body.appendChild(tooltip);

  const rect = anchorElement.getBoundingClientRect();
  const tooltipRect = tooltip.getBoundingClientRect();

  // Position to the right of the icon if space, otherwise to the left
  let left = rect.right + 10;
  if (left + tooltipRect.width > window.innerWidth - 20) {
    left = rect.left - tooltipRect.width - 10;
  }

  let top = rect.top;
  if (top + tooltipRect.height > window.innerHeight - 20) {
    top = window.innerHeight - tooltipRect.height - 20;
  }

  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;

  // Close on click outside
  const closeOnClickOutside = (e: MouseEvent) => {
    if (!tooltip.contains(e.target as Node) && !anchorElement.contains(e.target as Node)) {
      tooltip.remove();
      document.removeEventListener('click', closeOnClickOutside);
    }
  };
  setTimeout(() => {
    document.addEventListener('click', closeOnClickOutside);
  }, 100);
}

function showMetaInfoTooltip(anchorElement: HTMLElement) {
  if (_dismissTooltip(anchorElement)) return;

  const tooltip = document.createElement('div');
  tooltip.className = 'hints-info-tooltip';

  const closeBtn = document.createElement('button');
  closeBtn.className = 'hints-info-close';
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', () => tooltip.remove());
  tooltip.appendChild(closeBtn);

  const title = document.createElement('h3');
  title.textContent = t('modal.metaInfoTitle');
  tooltip.appendChild(title);

  const intro = document.createElement('p');
  intro.textContent = t('modal.metaInfoAuto');
  tooltip.appendChild(intro);

  const fieldsList = document.createElement('ul');
  for (const key of ['metaInfoDsos', 'metaInfoLabels', 'metaInfoNotes'] as const) {
    const item = document.createElement('li');
    item.innerHTML = t(`modal.${key}`);
    fieldsList.appendChild(item);
  }
  tooltip.appendChild(fieldsList);

  const editNote = document.createElement('p');
  editNote.className = 'photo-form-hint';
  editNote.textContent = t('modal.metaInfoEdit');
  tooltip.appendChild(editNote);

  _currentTooltipAnchor = anchorElement;
  document.body.appendChild(tooltip);

  const rect = anchorElement.getBoundingClientRect();
  const tooltipRect = tooltip.getBoundingClientRect();
  let left = rect.right + 10;
  if (left + tooltipRect.width > window.innerWidth - 20) left = rect.left - tooltipRect.width - 10;
  let top = rect.top;
  if (top + tooltipRect.height > window.innerHeight - 20)
    top = window.innerHeight - tooltipRect.height - 20;
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;

  const closeOnClickOutside = (e: MouseEvent) => {
    if (!tooltip.contains(e.target as Node) && !anchorElement.contains(e.target as Node)) {
      tooltip.remove();
      document.removeEventListener('click', closeOnClickOutside);
    }
  };
  setTimeout(() => {
    document.addEventListener('click', closeOnClickOutside);
  }, 100);
}

export class PhotoOverlay extends PhotoLayer {
  declare protected skyMap: SkyMap | null;

  constructor(container: HTMLDivElement, getView: () => ViewState, skyMap?: SkyMap) {
    super(container, getView, {
      skyMap,
      photoUrl: photoFileUrl,
      onPlacementError: (photo) =>
        showToast({
          message: t('photos.placementError', { name: photo.originalName }),
          type: 'error',
          duration: 5000,
        }),
      onDimensionMismatch: (photo, expected, actual) =>
        reportUnknownRendererError(
          'photo_dimension_mismatch',
          new Error(`Expected ${expected} but got ${actual}`),
          { photoId: photo.id, expected, actual },
        ),
    });
  }

  async removePhoto(photoId: string) {
    try {
      await deletePhotoAPI(photoId);
    } catch (err: any) {
      showErrorToast(err, 'serverErrors.INTERNAL_ERROR', {
        category: 'photo_delete_failed',
        message: t('photos.deleteError', {
          message: userMessage(err, 'serverErrors.INTERNAL_ERROR'),
        }),
      });
      return;
    }
    const idx = this.placedPhotos.findIndex((p) => p.photo.id === photoId);
    if (idx >= 0) {
      this.placedPhotos[idx].imgEl.remove();
      this.placedPhotos.splice(idx, 1);
    }
    this.fireOnPhotosChanged();
  }

  async showSubmissionSelectionDialog(options?: {
    allowUpload?: boolean;
  }): Promise<{ action: 'upload' | 'reuse' | 'cancel'; jobId?: number }> {
    return new Promise((resolve) => {
      const allowUpload = options?.allowUpload ?? true;
      const pageSize = SUBMISSIONS_PAGE_SIZE;
      let currentPage = 0;
      /** The page on screen; null until one is loaded. */
      let shown: AstrometrySubmissionPage | null = null;

      // Create modal backdrop
      const backdrop = document.createElement('div');
      backdrop.className = 'modal-backdrop';

      // Create modal
      const modal = document.createElement('div');
      modal.className = 'registration-modal submission-selection-modal';
      markPiece(modal, { kind: 'dialog', key: 'modal.reuseOrUpload' });

      // Header
      const header = document.createElement('div');
      header.className = 'modal-header';

      const titleContainer = document.createElement('div');
      titleContainer.className = 'modal-title-group';

      const title = document.createElement('h2');
      title.textContent = t('modal.reuseOrUpload');
      titleContainer.appendChild(title);

      const subtitle = document.createElement('div');
      subtitle.className = 'modal-subtitle';
      subtitle.textContent = t('modal.submissionList');
      markPiece(subtitle, { kind: 'helper', key: 'modal.submissionList' });
      titleContainer.appendChild(subtitle);

      header.appendChild(titleContainer);

      const closeBtn = document.createElement('button');
      closeBtn.className = 'modal-close';
      closeBtn.textContent = '×';
      markPiece(closeBtn, { kind: 'close-button' });
      closeBtn.onclick = () => {
        document.body.removeChild(backdrop);
        resolve({ action: 'cancel' });
      };
      header.appendChild(closeBtn);

      modal.appendChild(header);

      // Content container (scrollable)
      const content = document.createElement('div');
      content.className = 'modal-scroll';

      // Loading indicator
      const loading = document.createElement('div');
      loading.className = 'modal-loading-placeholder';
      loading.innerHTML =
        '<div class="auto-solve-spinner"></div><div style="margin-top: 12px;">' +
        t('modal.loadingSubmissions') +
        '</div>';
      content.appendChild(loading);

      modal.appendChild(content);

      // Footer with pagination and buttons
      const footer = document.createElement('div');
      footer.className = 'astrometry-modal-footer';

      // Pagination controls
      const paginationContainer = document.createElement('div');
      paginationContainer.className = 'pagination-bar hidden';

      const pageInfo = document.createElement('div');
      pageInfo.className = 'pagination-info';
      markPiece(pageInfo, { kind: 'helper', key: 'modal.submissionPage' });
      paginationContainer.appendChild(pageInfo);

      const pageButtons = document.createElement('div');
      pageButtons.className = 'pagination-btn-group';

      const prevBtn = document.createElement('button');
      prevBtn.className = 'btn-cancel';
      prevBtn.textContent = t('modal.prevPage');
      markPiece(prevBtn, { kind: 'button', key: 'modal.prevPage' });
      prevBtn.disabled = true;
      pageButtons.appendChild(prevBtn);

      const nextBtn = document.createElement('button');
      nextBtn.className = 'btn-cancel';
      nextBtn.textContent = t('modal.nextPage');
      markPiece(nextBtn, { kind: 'button', key: 'modal.nextPage' });
      nextBtn.disabled = true;
      pageButtons.appendChild(nextBtn);

      const refreshBtn = document.createElement('button');
      refreshBtn.className = 'btn-cancel';
      refreshBtn.textContent = t('modal.refreshSubmissions');
      refreshBtn.title = t('modal.refreshSubmissions');
      markPiece(refreshBtn, { kind: 'button', key: 'modal.refreshSubmissions' });
      pageButtons.appendChild(refreshBtn);

      paginationContainer.appendChild(pageButtons);
      footer.appendChild(paginationContainer);

      // Action buttons
      const buttonsContainer = document.createElement('div');
      buttonsContainer.className = 'modal-action-row';

      if (allowUpload) {
        const uploadButton = document.createElement('button');
        uploadButton.className = 'btn-action';
        uploadButton.textContent = t('modal.uploadThisImage');
        markPiece(uploadButton, { kind: 'button', key: 'modal.uploadThisImage' });
        uploadButton.onclick = () => {
          document.body.removeChild(backdrop);
          resolve({ action: 'upload' });
        };
        buttonsContainer.appendChild(uploadButton);
      }

      footer.appendChild(buttonsContainer);
      modal.appendChild(footer);

      backdrop.appendChild(modal);
      document.body.appendChild(backdrop);

      function renderPage(page: AstrometrySubmissionPage) {
        const totalPages = Math.ceil(page.total / pageSize);

        content.innerHTML = '';

        if (page.total === 0) {
          const noSubmissions = document.createElement('div');
          noSubmissions.className = 'modal-loading-placeholder';
          noSubmissions.textContent = t('modal.noSubmissions');
          content.appendChild(noSubmissions);
          paginationContainer.classList.add('hidden');
          return;
        }

        // Show pagination
        paginationContainer.classList.remove('hidden');
        pageInfo.textContent =
          t('modal.submissionPage', { current: currentPage + 1, total: totalPages }) +
          ' — ' +
          t('modal.submissionCount', { count: page.total });

        // Render submissions
        const list = document.createElement('div');
        list.className = 'submission-list';

        for (const sub of page.submissions) {
          if (!sub.jobId) continue;
          const jobId = sub.jobId;

          const item = document.createElement('button');
          item.className = 'submission-item';
          markPiece(item, { kind: 'pick-row', record: String(jobId) });

          const itemInfo = document.createElement('div');
          itemInfo.className = 'submission-item-info';

          const itemTitle = document.createElement('div');
          itemTitle.className = 'submission-item-title';
          itemTitle.textContent = sub.filename || `Job #${jobId}`;
          itemInfo.appendChild(itemTitle);

          const itemSubtitle = document.createElement('div');
          itemSubtitle.className = 'submission-item-subtitle';
          const dimsText =
            typeof sub.width === 'number' && typeof sub.height === 'number'
              ? ` - ${sub.width}x${sub.height}px`
              : '';
          itemSubtitle.textContent = `Job #${jobId}${dimsText}`;
          itemInfo.appendChild(itemSubtitle);

          item.appendChild(itemInfo);

          const statusBadge = document.createElement('div');
          statusBadge.className = 'submission-status-badge';
          if (sub.status === 'success') {
            statusBadge.classList.add('submission-status-badge--success');
            statusBadge.textContent = t('modal.submissionSolved');
          } else {
            statusBadge.classList.add('submission-status-badge--pending');
            statusBadge.textContent =
              sub.status === 'failure' ? t('modal.submissionFailed') : t('modal.submissionRunning');
          }
          item.appendChild(statusBadge);

          item.onclick = () => {
            document.body.removeChild(backdrop);
            resolve({ action: 'reuse', jobId });
          };
          list.appendChild(item);
        }

        content.appendChild(list);
      }

      function updateButtons(busy: boolean) {
        const totalPages = shown ? Math.ceil(shown.total / pageSize) : 0;
        prevBtn.disabled = busy || currentPage === 0;
        nextBtn.disabled = busy || currentPage >= totalPages - 1;
        refreshBtn.disabled = busy;
      }

      function showLoading() {
        content.innerHTML = '';
        content.appendChild(loading);
      }

      function showLoadError(message: string) {
        content.innerHTML = '';
        const error = document.createElement('div');
        error.className = 'modal-loading-error';
        error.innerHTML = '<div style="font-size: 24px; margin-bottom: 8px;">⚠</div>';
        const text = document.createElement('div');
        text.textContent = message;
        error.appendChild(text);
        content.appendChild(error);
        // Refresh stays at hand to try again.
        pageInfo.textContent = '';
        paginationContainer.classList.remove('hidden');
      }

      /** Shows page `pageIndex`, loading it when needed; a page that cannot be loaded leaves the one on screen. */
      async function goToPage(pageIndex: number, forceRefresh = false) {
        const previousPage = currentPage;
        updateButtons(true);
        if (!shown) showLoading();
        try {
          const { page, rateLimited } = await loadSubmissionPage(
            pageIndex * pageSize,
            forceRefresh,
          );
          currentPage = pageIndex;
          shown = page;
          renderPage(page);
          if (rateLimited) {
            showToast({
              message: t('modal.submissionsRateLimitedCached'),
              type: 'warning',
              duration: 6000,
            });
          }
        } catch (err) {
          const message = (err as Error).message || t('errors.listSubmissionsFailed');
          if (isSubmissionsRateLimited(err)) {
            showToast({ message, type: 'warning', duration: 6000 });
          } else {
            reportUnknownRendererError('astrometry_list_submissions', err);
          }
          if (shown) {
            currentPage = previousPage;
            renderPage(shown);
          } else {
            showLoadError(message);
          }
        } finally {
          updateButtons(false);
        }
      }

      prevBtn.onclick = () => {
        if (currentPage > 0) void goToPage(currentPage - 1);
      };
      nextBtn.onclick = () => {
        void goToPage(currentPage + 1);
      };
      refreshBtn.onclick = () => {
        void goToPage(0, true);
      };

      void goToPage(0);
    });
  }

  /**
   * Open the manual star-identification sub-modal for a single file.
   *
   * Shows the photo preview and lets the user click up to 3 points and identify
   * each via star search / RA-Dec entry / map pick, plus a hint-driven
   * "suggest stars" helper and a free-drag "place on map" hand-off. There are
   * no plate-solving buttons and no metadata editor — those live in the batch card.
   *
   * Resolves with:
   *  - `{ action: 'validate', correspondences }` when the user clicks Validate
   *    (enabled once all 3 points are identified, see MIN_IDENTIFIED_POINTS),
   *  - `{ action: 'manual-placement', correspondences, placement, dsoIds }` once the
   *    photo is dragged into place on the map and validated (not saved yet), or
   *  - `{ action: 'cancel' }` otherwise.
   */
  openManualIdentifyModal(
    file: File,
    opts?: {
      initialMeta?: {
        originalName?: string;
        dsoIds: string[];
        labels: string[];
        pointsOfInterest?: PointOfInterest[];
        integrations?: PhotoIntegration[];
        observationDate?: string | null;
        notes: string;
      };
      /** A dialog backdrop behind this one (the batch dialog), hidden while the user works on the map. */
      hostBackdrop?: HTMLElement | null;
      /** Star identification only: "Placer à la main" is a method of its own where the dialog is opened from. */
      starsOnly?: boolean;
    },
  ): Promise<ManualIdentifyResult> {
    return new Promise<ManualIdentifyResult>((resolve) => {
      const skyMap = this.skyMap;

      // State
      const points: (PhotoCorrespondence | null)[] = [null, null, null];
      let activeIndex = 0;
      let naturalWidth = 0;
      let naturalHeight = 0;
      let settled = false;

      // Create modal backdrop
      const backdrop = document.createElement('div');
      backdrop.className = 'modal-backdrop';

      const modal = document.createElement('div');
      modal.className = 'modal';
      markPiece(modal, { kind: 'dialog', key: 'modal.manualIdentifyTitle' });

      // Header
      const header = document.createElement('div');
      header.className = 'modal-header';
      header.innerHTML = `
        <h2>${t('modal.manualIdentifyTitle', { name: stripExtension(file.name) })}</h2>
        <button class="modal-close" data-piece="close-button">&times;</button>
      `;
      modal.appendChild(header);

      let zoom: ReturnType<typeof createImageZoomPan> | null = null;

      function finish(result: ManualIdentifyResult) {
        if (settled) return;
        settled = true;
        zoom?.destroy();
        document.removeEventListener('click', onDocClick);
        backdrop.remove();
        resolve(result);
      }

      function closeModal() {
        finish({ action: 'cancel' });
      }

      header.querySelector('.modal-close')!.addEventListener('click', closeModal);

      // Body
      const body = document.createElement('div');
      body.className = 'modal-body';

      // Left: photo
      const photoSide = document.createElement('div');
      photoSide.className = 'modal-photo-side';

      const photoWrapper = document.createElement('div');
      photoWrapper.className = 'modal-photo-wrapper';

      const photoContainer = document.createElement('div');
      photoContainer.className = 'modal-photo-container';

      const photoImg = document.createElement('img');
      photoImg.className = 'modal-photo';
      photoContainer.appendChild(photoImg);
      photoWrapper.appendChild(photoContainer);
      photoSide.appendChild(photoWrapper);

      // Right: form
      const formSide = document.createElement('div');
      formSide.className = 'modal-form-side';

      // Instructions
      const manualInstructions = document.createElement('p');
      manualInstructions.className = 'modal-instructions';
      manualInstructions.textContent = t('modal.manualInstructions');
      formSide.appendChild(manualInstructions);

      // Direct map placement button (free-drag, no star matching)
      const manualBtn = document.createElement('button');
      manualBtn.type = 'button';
      manualBtn.className = 'btn-cancel w-full';
      manualBtn.textContent = t('modal.manualButton');
      manualBtn.title = t('modal.manualTooltip');
      markPiece(manualBtn, { kind: 'button', key: 'modal.manualButton' });
      if (!opts?.starsOnly) formSide.appendChild(manualBtn);

      manualBtn.addEventListener('click', () => {
        // Free-drag placement on the map: this dialog steps aside meanwhile. Validating
        // hands the placement back to the caller (which saves it with its metadata);
        // cancelling comes back here.
        backdrop.style.display = 'none';
        void this.openManualPlacement(file, opts?.hostBackdrop).then((placed) => {
          if (placed) finish({ action: 'manual-placement', ...placed });
          else backdrop.style.display = '';
        });
      });

      // Divider between map placement and star identification
      const divider = document.createElement('div');
      divider.className = 'modal-panel-divider';
      if (!opts?.starsOnly) formSide.appendChild(divider);

      // --- Hint + "suggest stars" helper ---
      const hintsSection = document.createElement('div');
      hintsSection.className = 'solve-hints-section';
      markPiece(hintsSection, { kind: 'form-row', key: 'modal.hintsOptional' });

      const hintsHeaderRow = document.createElement('div');
      hintsHeaderRow.className = 'hints-header-row';

      const hintsBulb = document.createElement('span');
      hintsBulb.className = 'hints-bulb-icon';
      hintsBulb.textContent = '💡';
      hintsHeaderRow.appendChild(hintsBulb);

      const hintsLabelText = document.createElement('span');
      hintsLabelText.className = 'hints-label-text';
      hintsLabelText.textContent = t('modal.hintsOptional');
      hintsHeaderRow.appendChild(hintsLabelText);

      const hintsClearBtn = document.createElement('button');
      hintsClearBtn.type = 'button';
      hintsClearBtn.className = 'hints-clear-btn';
      hintsClearBtn.textContent = '×';
      hintsClearBtn.title = t('modal.hintsClear');
      markPiece(hintsClearBtn, { kind: 'icon-button', key: 'modal.hintsClear' });
      hintsHeaderRow.appendChild(hintsClearBtn);

      hintsSection.appendChild(hintsHeaderRow);

      const hintsInput = document.createElement('input');
      hintsInput.type = 'text';
      hintsInput.className = 'star-search-input w-full text-base';
      hintsInput.placeholder = t('modal.hintsPlaceholder');
      markPiece(hintsInput, { kind: 'field', key: 'modal.hintsPlaceholder' });
      hintsSection.appendChild(hintsInput);

      const hintsDropdown = document.createElement('div');
      hintsDropdown.className = 'search-results-dropdown';
      hintsDropdown.style.display = 'none';
      hintsSection.appendChild(hintsDropdown);

      formSide.appendChild(hintsSection);

      // Store selected hint coordinates and target name
      let hintCoords: { ra: number; dec: number } | null = null;
      let hintTargetName = '';

      // Hints search handler
      let hintsTimeout: any;
      hintsInput.addEventListener('input', () => {
        clearTimeout(hintsTimeout);
        const query = hintsInput.value.trim();
        if (query.length < 2) {
          hintsDropdown.style.display = 'none';
          return;
        }
        hintsTimeout = setTimeout(async () => {
          try {
            const results = await searchUnified(query, 5);
            if (results.length === 0) {
              hintsDropdown.style.display = 'none';
              hintCoords = null;
              return;
            }
            hintsDropdown.innerHTML = '';
            hintsDropdown.style.display = 'block';
            results.forEach((result: any) => {
              const item = document.createElement('div');
              item.className = 'result-item';
              item.style.cursor = 'pointer';
              markPiece(item, { kind: 'option', value: result.label });
              const label = document.createElement('div');
              label.textContent = result.label;
              item.appendChild(label);
              const coords = document.createElement('div');
              coords.className = 'star-coords';
              coords.textContent = `RA: ${result.ra.toFixed(2)}° Dec: ${result.dec.toFixed(2)}°`;
              item.appendChild(coords);
              item.addEventListener('click', () => {
                hintCoords = { ra: result.ra, dec: result.dec };
                hintTargetName = result.label;
                hintsInput.value = result.label;
                hintsDropdown.style.display = 'none';
                hintsSection.classList.add('has-hint');
                suggestBtn.disabled = false;
                suggestBtn.title = '';
                suggestList.innerHTML = '';
                suggestList.classList.add('hidden');
              });
              hintsDropdown.appendChild(item);
            });
          } catch (err) {
            reportUnknownRendererError('hints_search_error', err);
          }
        }, 500);
      });

      hintsInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && hintsDropdown.style.display === 'block') {
          e.preventDefault();
          const firstItem = hintsDropdown.querySelector('div');
          if (firstItem) firstItem.click();
        }
      });

      hintsClearBtn.addEventListener('click', () => {
        hintCoords = null;
        hintTargetName = '';
        hintsInput.value = '';
        hintsSection.classList.remove('has-hint');
        suggestBtn.disabled = true;
        suggestList.innerHTML = '';
        suggestList.classList.add('hidden');
      });

      const onDocClick = (e: MouseEvent) => {
        if (!hintsSection.contains(e.target as Node)) {
          hintsDropdown.style.display = 'none';
        }
      };
      document.addEventListener('click', onDocClick);

      // Suggest stars section
      const suggestSection = document.createElement('div');
      suggestSection.className = 'suggest-stars-section';

      const suggestControls = document.createElement('div');
      suggestControls.className = 'suggest-controls';

      const suggestBtn = document.createElement('button');
      suggestBtn.type = 'button';
      suggestBtn.className = 'btn-action btn--compact flex-1';
      suggestBtn.textContent = t('lightSolve.suggestButton');
      suggestBtn.disabled = true;
      suggestBtn.title = t('lightSolve.requiresHint');
      markPiece(suggestBtn, { kind: 'button', key: 'lightSolve.suggestButton' });
      suggestControls.appendChild(suggestBtn);

      const radiusLabel = document.createElement('span');
      radiusLabel.className = 'suggest-radius-label';
      radiusLabel.textContent = t('lightSolve.suggestWithin');
      suggestControls.appendChild(radiusLabel);

      const radiusInput = document.createElement('input');
      radiusInput.type = 'number';
      radiusInput.value = '2';
      radiusInput.min = '0.1';
      radiusInput.max = '10';
      radiusInput.step = '0.5';
      radiusInput.className = 'suggest-radius-input';
      markPiece(radiusInput, { kind: 'field', key: 'lightSolve.suggestWithin' });
      suggestControls.appendChild(radiusInput);

      const radiusUnit = document.createElement('span');
      radiusUnit.className = 'suggest-radius-unit';
      radiusUnit.textContent = '°';
      suggestControls.appendChild(radiusUnit);

      suggestSection.appendChild(suggestControls);

      const suggestList = document.createElement('div');
      suggestList.className = 'suggest-stars-list suggest-list hidden';
      suggestSection.appendChild(suggestList);

      formSide.appendChild(suggestSection);

      suggestBtn.addEventListener('click', async () => {
        if (!hintCoords) return;
        try {
          suggestBtn.disabled = true;
          suggestBtn.textContent = t('lightSolve.searching');
          suggestList.innerHTML = '';
          suggestList.classList.add('hidden');

          const searchRadius = parseFloat(radiusInput.value) || 2.0;
          const nearbyStars = await searchStarsByPosition({
            ra: hintCoords.ra,
            dec: hintCoords.dec,
            radius: searchRadius,
            magLimit: 10,
            limit: 20,
          });

          suggestBtn.textContent = t('lightSolve.suggestButton');
          suggestBtn.disabled = false;

          if (nearbyStars.length === 0) {
            suggestList.innerHTML = `<div class="suggest-list-header">${t('lightSolve.noStarsNearby', { radius: searchRadius.toFixed(1) })}</div>`;
            suggestList.classList.remove('hidden');
            return;
          }

          const starsWithDistance = nearbyStars.map((star) => {
            const dRa = (star.ra - hintCoords!.ra) * Math.cos((star.dec * Math.PI) / 180);
            const dDec = star.dec - hintCoords!.dec;
            const distance = Math.sqrt(dRa * dRa + dDec * dDec);
            return { star, distance };
          });
          starsWithDistance.sort((a, b) => a.distance - b.distance);

          const listHeader = document.createElement('div');
          listHeader.className = 'suggest-list-header';
          listHeader.textContent = t('lightSolve.foundNearby', {
            count: nearbyStars.length,
            target: hintTargetName,
            radius: searchRadius.toFixed(1),
          });
          suggestList.appendChild(listHeader);

          starsWithDistance.slice(0, 10).forEach(({ star, distance }) => {
            const starItem = document.createElement('div');
            starItem.className = 'suggest-list-item';
            markPiece(starItem, { kind: 'option', value: star.name || `HIP ${star.hip}` });
            starItem.innerHTML = `
              <div class="suggest-item-name">${star.name || `HIP ${star.hip}`}</div>
              <div class="suggest-item-meta">
                ${t('lightSolve.suggestStarMeta', { mag: star.mag.toFixed(1), distance: distance.toFixed(2) })}
              </div>
            `;
            starItem.addEventListener('click', () => {
              const activeIdx = points.findIndex((p) => p === null);
              if (activeIdx === -1) return;
              showToast({
                message: t('lightSolve.lookForStar', {
                  name: star.name || `HIP ${star.hip}`,
                  mag: star.mag.toFixed(1),
                }),
                type: 'info',
                duration: 5000,
              });
            });
            suggestList.appendChild(starItem);
          });

          suggestList.classList.remove('hidden');
        } catch (err: any) {
          suggestBtn.textContent = t('lightSolve.suggestButton');
          suggestBtn.disabled = false;
          showErrorToast(err, 'lightSolve.searchFailed', { category: 'suggest_stars_error' });
        }
      });

      // --- 3 point entries ---
      const pointEntries: HTMLDivElement[] = [];
      const searchInputs: HTMLInputElement[] = [];
      const dropdowns: HTMLDivElement[] = [];
      const statusLabels: HTMLSpanElement[] = [];
      const pickBtns: HTMLButtonElement[] = [];

      for (let i = 0; i < 3; i++) {
        const entry = document.createElement('div');
        entry.className = 'point-entry';
        entry.dataset.index = String(i);
        markPiece(entry, {
          kind: 'form-row',
          key: ['modal.pointOne', 'modal.pointTwo', 'modal.pointThree'][i],
        });

        const markerDot = document.createElement('span');
        markerDot.className = 'marker-dot';
        markerDot.style.backgroundColor = MARKER_COLORS[i];
        markerDot.textContent = String(i + 1);

        const info = document.createElement('div');
        info.className = 'point-info';

        const status = document.createElement('span');
        status.className = 'point-status';
        status.textContent = i === 0 ? t('modal.clickPhoto') : t('modal.waiting');
        statusLabels.push(status);

        const searchWrapper = document.createElement('div');
        searchWrapper.className = 'search-wrapper';
        searchWrapper.style.display = 'none';

        // --- Star search row ---
        const searchRow = document.createElement('div');
        searchRow.className = 'search-row';

        const searchInput = document.createElement('input');
        searchInput.type = 'text';
        searchInput.placeholder = t('modal.searchStar');
        searchInput.className = 'star-search-input';
        markPiece(searchInput, { kind: 'field', key: 'modal.searchStar' });
        searchInputs.push(searchInput);

        searchRow.appendChild(searchInput);

        // "Map" pick button (only if skyMap available)
        if (skyMap) {
          const pickBtn = document.createElement('button');
          pickBtn.type = 'button';
          pickBtn.className = 'btn-cancel btn--compact';
          pickBtn.title = t('modal.mapPickTooltip');
          pickBtn.textContent = t('modal.mapPick');
          markPiece(pickBtn, { kind: 'button', key: 'modal.mapPick' });
          pickBtns.push(pickBtn);
          searchRow.appendChild(pickBtn);

          pickBtn.addEventListener('click', () => {
            const hostBackdrop = opts?.hostBackdrop;
            backdrop.style.display = 'none';
            if (hostBackdrop) hostBackdrop.style.display = 'none';

            // Small window over the map, like manual placement's: what to do, and Cancel
            // to come back to this dialog.
            const pickBar = document.createElement('div');
            pickBar.className = 'manual-toolbar star-pick-toolbar';
            markPiece(pickBar, { kind: 'toolbar' });
            const pickLabel = document.createElement('span');
            pickLabel.className = 'manual-toolbar-label';
            pickLabel.textContent = t('modal.mapPickInstruction', { n: i + 1 });
            const pickButtons = document.createElement('div');
            pickButtons.className = 'manual-toolbar-buttons';
            const pickCancel = document.createElement('button');
            pickCancel.type = 'button';
            pickCancel.className = 'btn-cancel';
            pickCancel.textContent = t('modal.cancel');
            markPiece(pickCancel, { kind: 'button', key: 'modal.cancel' });
            pickButtons.appendChild(pickCancel);
            pickBar.append(pickLabel, pickButtons);
            document.body.appendChild(pickBar);

            // The three ways out (star picked, Cancel, Escape) end the same way.
            const endPick = () => {
              skyMap.exitPickingMode();
              pickBar.remove();
              window.removeEventListener('keydown', escHandler);
              backdrop.style.display = '';
              if (hostBackdrop) hostBackdrop.style.display = '';
            };
            const escHandler = (e: KeyboardEvent) => {
              if (e.key === 'Escape') endPick();
            };
            pickCancel.addEventListener('click', endPick);
            window.addEventListener('keydown', escHandler);
            // A click on a drawn star takes that star; anywhere else, the exact sky
            // position (for a star the catalogue lacks, placed from a known photo).
            skyMap.enterPickingMode(
              (star: Star) => {
                endPick();
                selectStar(i, star, starDisplayLabel(star));
              },
              (ra, dec) => {
                endPick();
                selectRaDec(i, ra, dec);
              },
            );
          });
        }

        // RA/Dec mode toggle button
        const raDecToggle = document.createElement('button');
        raDecToggle.type = 'button';
        raDecToggle.className = 'btn-cancel btn--compact';
        raDecToggle.title = t('modal.raDecTooltip');
        raDecToggle.textContent = t('modal.raDecMode');
        markPiece(raDecToggle, { kind: 'button', key: 'modal.raDecMode' });
        searchRow.appendChild(raDecToggle);

        // --- RA/Dec input row (hidden by default) ---
        const raDecRow = document.createElement('div');
        raDecRow.className = 'search-row radec-row';
        raDecRow.style.display = 'none';
        raDecRow.style.flexDirection = 'column';
        raDecRow.style.gap = '8px';

        const raContainer = document.createElement('div');
        raContainer.style.display = 'flex';
        raContainer.style.flexDirection = 'column';
        raContainer.style.gap = '4px';

        const raLabel = document.createElement('label');
        raLabel.textContent = t('modal.raLabel');
        raLabel.style.fontSize = '0.9em';
        raLabel.style.opacity = '0.8';
        raContainer.appendChild(raLabel);

        const raInputs = document.createElement('div');
        raInputs.style.display = 'flex';
        raInputs.style.gap = '4px';

        const raHours = document.createElement('input');
        raHours.type = 'number';
        raHours.placeholder = t('modal.raHours');
        raHours.className = 'radec-input-small';
        raHours.min = '0';
        raHours.max = '23';
        raHours.step = '1';

        const raMinutes = document.createElement('input');
        raMinutes.type = 'number';
        raMinutes.placeholder = t('modal.raMinutes');
        raMinutes.className = 'radec-input-small';
        raMinutes.min = '0';
        raMinutes.max = '59';
        raMinutes.step = '1';

        const raSeconds = document.createElement('input');
        raSeconds.type = 'number';
        raSeconds.placeholder = t('modal.raSeconds');
        raSeconds.className = 'radec-input-small';
        raSeconds.min = '0';
        raSeconds.max = '59';
        raSeconds.step = '0.01';

        markPiece(raHours, { kind: 'field', key: 'modal.raHours' });
        markPiece(raMinutes, { kind: 'field', key: 'modal.raMinutes' });
        markPiece(raSeconds, { kind: 'field', key: 'modal.raSeconds' });
        raInputs.appendChild(raHours);
        raInputs.appendChild(raMinutes);
        raInputs.appendChild(raSeconds);
        raContainer.appendChild(raInputs);

        const decContainer = document.createElement('div');
        decContainer.style.display = 'flex';
        decContainer.style.flexDirection = 'column';
        decContainer.style.gap = '4px';

        const decLabel = document.createElement('label');
        decLabel.textContent = t('modal.decLabel');
        decLabel.style.fontSize = '0.9em';
        decLabel.style.opacity = '0.8';
        decContainer.appendChild(decLabel);

        const decInputs = document.createElement('div');
        decInputs.style.display = 'flex';
        decInputs.style.gap = '4px';

        const decDegrees = document.createElement('input');
        decDegrees.type = 'number';
        decDegrees.placeholder = t('modal.decDegrees');
        decDegrees.className = 'radec-input-small';
        decDegrees.min = '-89';
        decDegrees.max = '89';
        decDegrees.step = '1';

        const decMinutes = document.createElement('input');
        decMinutes.type = 'number';
        decMinutes.placeholder = t('modal.decMinutes');
        decMinutes.className = 'radec-input-small';
        decMinutes.min = '0';
        decMinutes.max = '59';
        decMinutes.step = '1';

        const decSeconds = document.createElement('input');
        decSeconds.type = 'number';
        decSeconds.placeholder = t('modal.decSeconds');
        decSeconds.className = 'radec-input-small';
        decSeconds.min = '0';
        decSeconds.max = '59';
        decSeconds.step = '0.01';

        markPiece(decDegrees, { kind: 'field', key: 'modal.decDegrees' });
        markPiece(decMinutes, { kind: 'field', key: 'modal.decMinutes' });
        markPiece(decSeconds, { kind: 'field', key: 'modal.decSeconds' });
        decInputs.appendChild(decDegrees);
        decInputs.appendChild(decMinutes);
        decInputs.appendChild(decSeconds);
        decContainer.appendChild(decInputs);

        const buttonsContainer = document.createElement('div');
        buttonsContainer.style.display = 'flex';
        buttonsContainer.style.gap = '8px';
        buttonsContainer.style.marginTop = '4px';

        const raDecOk = document.createElement('button');
        raDecOk.type = 'button';
        raDecOk.className = 'btn-cancel btn--compact';
        raDecOk.textContent = 'OK';
        markPiece(raDecOk, { kind: 'button', value: 'OK' });

        const starToggle = document.createElement('button');
        starToggle.type = 'button';
        starToggle.className = 'btn-cancel btn--compact';
        starToggle.title = t('modal.starModeTooltip');
        starToggle.textContent = t('modal.starMode');
        markPiece(starToggle, { kind: 'button', key: 'modal.starMode' });

        buttonsContainer.appendChild(raDecOk);
        buttonsContainer.appendChild(starToggle);

        raDecRow.appendChild(raContainer);
        raDecRow.appendChild(decContainer);
        raDecRow.appendChild(buttonsContainer);

        raDecToggle.addEventListener('click', () => {
          searchRow.style.display = 'none';
          raDecRow.style.display = 'flex';
          raHours.focus();
        });
        starToggle.addEventListener('click', () => {
          raDecRow.style.display = 'none';
          searchRow.style.display = '';
          searchInput.focus();
        });

        raDecOk.addEventListener('click', () => {
          const typed = raDecFromSexagesimal({
            raHours: raHours.value,
            raMinutes: raMinutes.value,
            raSeconds: raSeconds.value,
            decDegrees: decDegrees.value,
            decMinutes: decMinutes.value,
            decSeconds: decSeconds.value,
          });
          if (!typed) {
            showToast({ message: t('modal.invalidCoordinates'), type: 'error', duration: 3000 });
            return;
          }

          selectRaDec(i, typed.ra, typed.dec);
        });

        const dropdown = document.createElement('div');
        dropdown.className = 'search-dropdown';
        dropdowns.push(dropdown);

        searchWrapper.appendChild(searchRow);
        searchWrapper.appendChild(raDecRow);
        searchWrapper.appendChild(dropdown);

        info.appendChild(status);
        info.appendChild(searchWrapper);

        entry.appendChild(markerDot);
        entry.appendChild(info);
        formSide.appendChild(entry);
        pointEntries.push(entry);

        // Search handler (async with debounce)
        let debounceTimer: ReturnType<typeof setTimeout> | null = null;
        searchInput.addEventListener('input', () => {
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(async () => {
            const query = searchInput.value;
            if (!query || query.length < 1) {
              dropdown.innerHTML = '';
              dropdown.style.display = 'none';
              return;
            }
            const results = await searchStarsAPI(query);
            if (searchInput.value !== query) return;
            dropdown.innerHTML = '';
            if (results.length === 0) {
              dropdown.style.display = 'none';
              return;
            }
            dropdown.style.display = 'block';
            for (const result of results) {
              const item = document.createElement('div');
              item.className = 'search-item';
              markPiece(item, { kind: 'option', value: result.label });
              item.innerHTML = `
                <span class="search-item-name">${result.label}</span>
                <span class="search-item-mag">mag ${result.mag.toFixed(1)}</span>
              `;
              item.addEventListener('click', () => {
                const star: Star = {
                  hip: result.hip,
                  ra: result.ra,
                  dec: result.dec,
                  mag: result.mag,
                  bv: result.bv,
                  name: result.name,
                  bayer: result.bayer,
                  flam: result.flam,
                  constellation: result.constellation,
                  desig: result.desig,
                };
                const displayName = result.label.split(' – ')[0].trim();
                selectStar(i, star, displayName);
                dropdown.style.display = 'none';
              });
              dropdown.appendChild(item);
            }
          }, 250);
        });

        searchInput.addEventListener('blur', () => {
          setTimeout(() => {
            dropdown.style.display = 'none';
          }, 200);
        });

        searchInput.addEventListener('focus', () => {
          if (searchInput.value.length > 0) {
            searchInput.dispatchEvent(new Event('input'));
          }
        });
      }

      // Footer: Validate (enabled at 3 points) + Cancel
      const submitBtn = document.createElement('button');
      submitBtn.className = 'btn-confirm';
      submitBtn.textContent = t('modal.validate');
      markPiece(submitBtn, { kind: 'button', key: 'modal.validate' });
      submitBtn.disabled = true;
      formSide.appendChild(submitBtn);

      const cancelBtn = document.createElement('button');
      cancelBtn.className = 'btn-cancel';
      cancelBtn.textContent = t('modal.cancel');
      markPiece(cancelBtn, { kind: 'button', key: 'modal.cancel' });
      cancelBtn.addEventListener('click', () => closeModal());
      formSide.appendChild(cancelBtn);

      submitBtn.addEventListener('click', () => {
        const correspondences = points.filter((p) => isPointComplete(p)) as PhotoCorrespondence[];
        if (correspondences.length < MIN_IDENTIFIED_POINTS) return;
        finish({ action: 'validate', correspondences });
      });

      body.appendChild(photoSide);
      body.appendChild(formSide);
      modal.appendChild(body);
      backdrop.appendChild(modal);
      document.body.appendChild(backdrop);

      // Load image
      const url = URL.createObjectURL(file);
      photoImg.onload = () => {
        naturalWidth = photoImg.naturalWidth;
        naturalHeight = photoImg.naturalHeight;
        URL.revokeObjectURL(url);
      };
      photoImg.src = url;

      // Markers on photo
      const markers: HTMLDivElement[] = [];

      // ── Zoom / pan ───────────────────────────────────────────────────────────
      zoom = createImageZoomPan(photoImg, photoContainer, {
        minScale: 1,
        maxScale: 5,
        fitButtons: true,
        dblClick: 'none',
      });
      photoWrapper.appendChild(zoom.controls);

      function updateMarkerPositions() {
        markers.forEach((marker, idx) => {
          if (!marker || !points[idx]) return;
          const imgRect = photoImg.getBoundingClientRect();
          const cR = photoContainer.getBoundingClientRect();
          const displayX =
            imgRect.left - cR.left + (points[idx]!.photoX / naturalWidth) * imgRect.width;
          const displayY =
            imgRect.top - cR.top + (points[idx]!.photoY / naturalHeight) * imgRect.height;
          marker.style.left = `${displayX}px`;
          marker.style.top = `${displayY}px`;
        });
      }

      const updateCursor = () => {
        photoContainer.style.cursor = zoom!.getState().scale > 1 ? 'grab' : 'crosshair';
      };
      zoom.onTransformChange(() => {
        updateCursor();
        updateMarkerPositions();
      });
      photoContainer.addEventListener('pointerdown', () => {
        photoContainer.style.cursor = zoom!.getState().scale > 1 ? 'grabbing' : 'crosshair';
      });
      photoContainer.addEventListener('pointerup', updateCursor);
      photoContainer.addEventListener('pointercancel', updateCursor);
      updateCursor();

      photoContainer.addEventListener('click', (e) => {
        if (zoom!.wasDrag) return;
        if (activeIndex >= 3) return;

        const imgRect = photoImg.getBoundingClientRect();
        const relX = (e.clientX - imgRect.left) / imgRect.width;
        const relY = (e.clientY - imgRect.top) / imgRect.height;
        if (relX < 0 || relX > 1 || relY < 0 || relY > 1) return;

        const natX = relX * naturalWidth;
        const natY = relY * naturalHeight;
        const cR = photoContainer.getBoundingClientRect();
        placeMarker(activeIndex, e.clientX - cR.left, e.clientY - cR.top, natX, natY);
      });

      function placeMarker(idx: number, dispX: number, dispY: number, natX: number, natY: number) {
        if (markers[idx]) markers[idx].remove();

        const marker = document.createElement('div');
        marker.className = 'photo-marker';
        marker.style.left = `${dispX}px`;
        marker.style.top = `${dispY}px`;
        marker.style.backgroundColor = MARKER_COLORS[idx];
        marker.textContent = String(idx + 1);
        photoContainer.appendChild(marker);
        markers[idx] = marker;

        points[idx] = {
          pointIndex: idx,
          photoX: natX,
          photoY: natY,
          starHip: 0,
          starName: '',
        };

        const searchWrapper = pointEntries[idx].querySelector('.search-wrapper') as HTMLElement;
        searchWrapper.style.display = 'block';
        statusLabels[idx].textContent = t('modal.positionSet');
        searchInputs[idx].focus();

        updateActiveIndex();
      }

      function resetStarSelection(idx: number) {
        if (!points[idx]) return;
        points[idx]!.starHip = 0;
        points[idx]!.starName = '';
        points[idx]!.starRa = undefined;
        points[idx]!.starDec = undefined;
        searchInputs[idx].disabled = false;
        searchInputs[idx].value = '';
        if (pickBtns[idx]) pickBtns[idx].disabled = false;
        statusLabels[idx].textContent = t('modal.positionSet');
        statusLabels[idx].className = 'point-status';
        statusLabels[idx].onclick = null;
        pointEntries[idx].classList.remove('complete');
        updateActiveIndex();
        checkComplete();
        searchInputs[idx].focus();
      }

      function markStarComplete(idx: number) {
        statusLabels[idx].onclick = () => resetStarSelection(idx);
      }

      function selectStar(idx: number, star: Star, label: string) {
        if (!points[idx]) return;
        points[idx]!.starHip = star.hip;
        points[idx]!.starName = label;
        points[idx]!.starRa = undefined;
        points[idx]!.starDec = undefined;
        statusLabels[idx].textContent = label;
        statusLabels[idx].className = 'point-status point-complete';
        searchInputs[idx].value = label;
        searchInputs[idx].disabled = true;
        pointEntries[idx].classList.add('complete');
        if (pickBtns[idx]) pickBtns[idx].disabled = true;
        markStarComplete(idx);
        updateActiveIndex();
        checkComplete();
      }

      function selectRaDec(idx: number, ra: number, dec: number) {
        if (!points[idx]) return;
        points[idx]!.starHip = 0;
        points[idx]!.starRa = ra;
        points[idx]!.starDec = dec;
        const label = t('modal.raDecSet', { ra: ra.toFixed(2), dec: dec.toFixed(2) });
        points[idx]!.starName = label;
        statusLabels[idx].textContent = label;
        statusLabels[idx].className = 'point-status point-complete';
        searchInputs[idx].value = label;
        searchInputs[idx].disabled = true;
        pointEntries[idx].classList.add('complete');
        if (pickBtns[idx]) pickBtns[idx].disabled = true;
        markStarComplete(idx);
        updateActiveIndex();
        checkComplete();
      }

      function isPointComplete(p: PhotoCorrespondence | null): boolean {
        if (!p) return false;
        return p.starHip !== 0 || (p.starRa !== undefined && p.starDec !== undefined);
      }

      function updateActiveIndex() {
        for (let i = 0; i < 3; i++) {
          if (!isPointComplete(points[i])) {
            activeIndex = i;
            for (let j = 0; j < 3; j++) {
              if (j === i && (!points[j] || points[j]!.photoX === undefined)) {
                statusLabels[j].textContent = t('modal.clickPhoto');
              }
            }
            return;
          }
        }
        activeIndex = 3;
      }

      function checkComplete() {
        const completeCount = points.filter((p) => isPointComplete(p)).length;
        submitBtn.disabled = completeCount < MIN_IDENTIFIED_POINTS;
      }
    });
  }

  /**
   * Open manual placement mode: semi-transparent photo draggable on the map.
   * `hostBackdrop` (a dialog left open behind, e.g. the batch dialog) is hidden until it ends.
   * Resolves with the placement when validated (nothing is saved here), or null when cancelled.
   */
  openManualPlacement(
    file: File,
    hostBackdrop?: HTMLElement | null,
  ): Promise<ManualPlacementResult | null> {
    return new Promise((resolve) => this.runManualPlacement(file, hostBackdrop, resolve));
  }

  private runManualPlacement(
    file: File,
    hostBackdrop: HTMLElement | null | undefined,
    resolve: (result: ManualPlacementResult | null) => void,
  ) {
    if (hostBackdrop) hostBackdrop.style.display = 'none';

    // Create preview img element
    const imgEl = document.createElement('img');
    imgEl.className = 'photo-overlay-img manual-placement-img';
    imgEl.style.opacity = '0.5';
    imgEl.style.pointerEvents = 'auto';
    imgEl.style.cursor = 'move';
    const objUrl = URL.createObjectURL(file);
    imgEl.src = objUrl;
    this.container.appendChild(imgEl);

    let naturalWidth = 0;
    let naturalHeight = 0;

    imgEl.onload = () => {
      naturalWidth = imgEl.naturalWidth;
      naturalHeight = imgEl.naturalHeight;
      redraw(this.getView());
    };

    // Placement state
    const placement: ManualPlacement = {
      centerRa: 0,
      centerDec: 60,
      rotationDeg: 0,
      projPerPx: 0.002,
      mirrorX: false,
      mirrorY: false,
      angleOnSky: true,
    };

    // Initialize to current map center
    const initView = this.getView();
    const centerProj = { x: initView.centerX, y: initView.centerY };
    const centerSky = unproject(centerProj.x, centerProj.y);
    placement.centerRa = centerSky.ra;
    placement.centerDec = centerSky.dec;
    placement.projPerPx = (1 / initView.scale) * 0.5;
    const initialProjPerPx = placement.projPerPx;

    // Toolbar
    const toolbar = document.createElement('div');
    toolbar.className = 'manual-toolbar';
    markPiece(toolbar, { kind: 'toolbar' });
    toolbar.innerHTML = `
      <span class="manual-toolbar-label">${t('manual.modeLabel')}</span>
      <label class="manual-toolbar-item" data-piece="slider-row" data-key="manual.rotation">
        ${t('manual.rotation')}&nbsp;
        <input type="range" min="-180" max="180" value="0" step="1" class="manual-rotation-range">
        <span class="manual-rotation-val">0°</span>
      </label>
      <label class="manual-toolbar-item" data-piece="slider-row" data-key="manual.photoZoom">
        ${t('manual.photoZoom')}&nbsp;
        <input type="range" min="-6" max="2" value="0" step="0.1" class="manual-zoom-range">
        <span class="manual-rotation-val manual-zoom-val">${formatZoomPercent(1, 1)}</span>
      </label>
      <button class="btn-cancel btn--compact" aria-pressed="false" data-axis="x" data-piece="button" data-key="manual.mirrorX">${t('manual.mirrorX')}</button>
      <button class="btn-cancel btn--compact" aria-pressed="false" data-axis="y" data-piece="button" data-key="manual.mirrorY">${t('manual.mirrorY')}</button>
      <div class="manual-toolbar-buttons">
        <button class="btn-confirm" data-piece="button" data-key="manual.validate">${t('manual.validate')}</button>
        <button class="btn-cancel" data-piece="button" data-key="manual.cancel">${t('manual.cancel')}</button>
      </div>
    `;
    document.body.appendChild(toolbar);

    const rotationRange = toolbar.querySelector('.manual-rotation-range') as HTMLInputElement;
    const rotationVal = toolbar.querySelector('.manual-rotation-val') as HTMLSpanElement;
    const zoomRange = toolbar.querySelector('.manual-zoom-range') as HTMLInputElement;
    const zoomVal = toolbar.querySelector('.manual-zoom-val') as HTMLSpanElement;
    const validateBtn = toolbar.querySelector('.btn-confirm') as HTMLButtonElement;
    const cancelBtn = toolbar.querySelector(
      '.manual-toolbar-buttons > .btn-cancel',
    ) as HTMLButtonElement;

    const redraw = (v: ViewState) => {
      if (!naturalWidth || !naturalHeight) return;
      applyManualTransform(imgEl, placement, v, naturalWidth, naturalHeight);
    };

    // Hook into view changes via SkyMap's public setOnViewChange
    if (this.skyMap) {
      const origOnViewChange = (this.skyMap as any)['onViewChange'] as ViewChangeCallback | null;
      this.skyMap.setOnViewChange((reason) => {
        origOnViewChange?.(reason);
        redraw(this.getView());
      });
    }

    // Drag on the image
    let isDragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragStartRa = placement.centerRa;
    let dragStartDec = placement.centerDec;

    imgEl.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      isDragging = true;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      dragStartRa = placement.centerRa;
      dragStartDec = placement.centerDec;
    });

    window.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      const v = this.getView();
      const dx = (e.clientX - dragStartX) / v.scale;
      const dy = (e.clientY - dragStartY) / v.scale;
      // Current center in projection
      const startProj = project(dragStartRa, dragStartDec);
      const newProj = { x: startProj.x + dx, y: startProj.y - dy };
      const newSky = unproject(newProj.x, newProj.y);
      placement.centerRa = newSky.ra;
      placement.centerDec = newSky.dec;
      redraw(v);
    });

    window.addEventListener('mouseup', () => {
      isDragging = false;
    });

    // Scroll on image → zoom
    imgEl.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
        placement.projPerPx *= factor;
        zoomVal.textContent = formatZoomPercent(placement.projPerPx, initialProjPerPx);
        zoomRange.value = String(
          Math.log2(placement.projPerPx / ((1 / this.getView().scale) * 0.5)),
        );
        redraw(this.getView());
      },
      { passive: false },
    );

    // Rotation slider
    rotationRange.addEventListener('input', () => {
      placement.rotationDeg = parseFloat(rotationRange.value);
      rotationVal.textContent = `${placement.rotationDeg}°`;
      redraw(this.getView());
    });

    // Zoom slider (log scale)
    zoomRange.addEventListener('input', () => {
      const baseScale = (1 / this.getView().scale) * 0.5;
      placement.projPerPx = baseScale * Math.pow(2, parseFloat(zoomRange.value));
      zoomVal.textContent = formatZoomPercent(placement.projPerPx, initialProjPerPx);
      redraw(this.getView());
    });

    // Mirror buttons
    const mirrorBtnX = toolbar.querySelector('[data-axis="x"]') as HTMLButtonElement;
    const mirrorBtnY = toolbar.querySelector('[data-axis="y"]') as HTMLButtonElement;

    mirrorBtnX.addEventListener('click', () => {
      placement.mirrorX = !placement.mirrorX;
      mirrorBtnX.setAttribute('aria-pressed', String(placement.mirrorX));
      redraw(this.getView());
    });

    mirrorBtnY.addEventListener('click', () => {
      placement.mirrorY = !placement.mirrorY;
      mirrorBtnY.setAttribute('aria-pressed', String(placement.mirrorY));
      redraw(this.getView());
    });

    const cleanup = () => {
      imgEl.remove();
      toolbar.remove();
      URL.revokeObjectURL(objUrl);
      if (hostBackdrop) hostBackdrop.style.display = '';
    };

    // Cancel
    cancelBtn.addEventListener('click', () => {
      cleanup();
      resolve(null);
    });

    // Validate: hand the placement back; the caller saves the photo with its metadata.
    validateBtn.addEventListener('click', () => {
      if (!naturalWidth || !naturalHeight) return;
      logDebug('Manual Validation', 'Placement', { placement });
      logDebug('Manual Validation', `Photo dimensions: ${naturalWidth} x ${naturalHeight}`);

      const correspondences = buildSyntheticCorrespondences(
        placement,
        naturalWidth,
        naturalHeight,
        this.getView(),
      );
      if (!correspondences) {
        showToast({ message: t('manual.noStarsFound'), type: 'error', duration: 5000 });
        return;
      }
      logDebug('Manual Validation', 'Generated correspondences', { correspondences });

      // The objects the photo covers, where its placement puts it on the sky.
      const model = photoSkyModel({
        width: naturalWidth,
        height: naturalHeight,
        correspondences: [],
        manualPlacement: placement,
      });
      const dsoIds = model
        ? findDSOsInImage(model, naturalWidth, naturalHeight).map((d) => d.id)
        : [];

      cleanup();
      resolve({ correspondences, placement: { ...placement }, dsoIds });
    });
  }

  /** Open repositioning mode for an existing photo */
  startRepositioning(photoId: string) {
    const placed = this.placedPhotos.find((p) => p.photo.id === photoId);
    if (!placed) return;

    const photo = placed.photo;
    const imgEl = placed.imgEl;
    const view = this.getView();

    // Hide the original photo during repositioning
    imgEl.style.display = 'none';
    this.requestPhotoDraw();

    // Create a preview element
    const previewEl = document.createElement('img');
    previewEl.className = 'photo-overlay-img manual-placement-img';
    previewEl.style.opacity = '0.5';
    previewEl.style.pointerEvents = 'auto';
    previewEl.style.cursor = 'move';
    previewEl.src = imgEl.src;
    // The stored size, not the loaded picture's: the map may be showing the thumbnail or the medium-sized copy.
    const naturalWidth = photo.width;
    const naturalHeight = photo.height;
    previewEl.style.width = `${naturalWidth}px`;
    previewEl.style.height = `${naturalHeight}px`;
    this.container.appendChild(previewEl);

    // Initialize placement from photo's current state
    let placement: ManualPlacement;

    if (photo.manualPlacement) {
      // Use existing manual placement, its angle on the sky (one saved before had it on screen)
      placement = withAngleOnSky({ ...photo.manualPlacement }, view);
    } else {
      // Where the photo is now, from its own placement on the sky (rotation to the whole degree).
      placement = currentPlacement(photo, view);
    }

    const initialProjPerPx = placement.projPerPx;

    // Toolbar
    const toolbar = document.createElement('div');
    toolbar.className = 'manual-toolbar';
    markPiece(toolbar, { kind: 'toolbar' });
    toolbar.innerHTML = `
      <span class="manual-toolbar-label">${t('manual.modeLabel')}</span>
      <label class="manual-toolbar-item" data-piece="slider-row" data-key="manual.rotation">
        ${t('manual.rotation')}&nbsp;
        <input type="range" min="-180" max="180" value="${placement.rotationDeg}" step="1" class="manual-rotation-range">
        <span class="manual-rotation-val">${placement.rotationDeg}°</span>
      </label>
      <label class="manual-toolbar-item" data-piece="slider-row" data-key="manual.photoZoom">
        ${t('manual.photoZoom')}&nbsp;
        <input type="range" min="-6" max="2" value="0" step="0.1" class="manual-zoom-range">
        <span class="manual-rotation-val manual-zoom-val">${formatZoomPercent(1, 1)}</span>
      </label>
      <button class="btn-cancel btn--compact" aria-pressed="${placement.mirrorX}" data-axis="x" data-piece="button" data-key="manual.mirrorX">${t('manual.mirrorX')}</button>
      <button class="btn-cancel btn--compact" aria-pressed="${placement.mirrorY}" data-axis="y" data-piece="button" data-key="manual.mirrorY">${t('manual.mirrorY')}</button>
      <div class="manual-toolbar-buttons">
        <button class="btn-confirm" data-piece="button" data-key="manual.validate">${t('manual.validate')}</button>
        <button class="btn-cancel" data-piece="button" data-key="manual.cancel">${t('manual.cancel')}</button>
      </div>
    `;
    document.body.appendChild(toolbar);

    const rotationRange = toolbar.querySelector('.manual-rotation-range') as HTMLInputElement;
    const rotationVal = toolbar.querySelector('.manual-rotation-val') as HTMLSpanElement;
    const zoomRange = toolbar.querySelector('.manual-zoom-range') as HTMLInputElement;
    const zoomVal = toolbar.querySelector('.manual-zoom-val') as HTMLSpanElement;
    const validateBtn = toolbar.querySelector('.btn-confirm') as HTMLButtonElement;
    const cancelBtn = toolbar.querySelector(
      '.manual-toolbar-buttons > .btn-cancel',
    ) as HTMLButtonElement;

    const redraw = (v: ViewState) => {
      // Use natural dimensions (actual loaded image size) for consistency with extraction
      applyManualTransform(previewEl, placement, v, naturalWidth, naturalHeight);
    };

    // Initial draw
    redraw(view);

    // Hook into view changes
    if (this.skyMap) {
      const origOnViewChange = (this.skyMap as any)['onViewChange'] as ViewChangeCallback | null;
      this.skyMap.setOnViewChange((reason) => {
        origOnViewChange?.(reason);
        redraw(this.getView());
      });
    }

    // Drag on the image
    let isDragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragStartRa = placement.centerRa;
    let dragStartDec = placement.centerDec;

    previewEl.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      isDragging = true;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      dragStartRa = placement.centerRa;
      dragStartDec = placement.centerDec;
    });

    window.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      const v = this.getView();
      const dx = (e.clientX - dragStartX) / v.scale;
      const dy = (e.clientY - dragStartY) / v.scale;
      const startProj = project(dragStartRa, dragStartDec);
      const newProj = { x: startProj.x + dx, y: startProj.y - dy };
      const newSky = unproject(newProj.x, newProj.y);
      placement.centerRa = newSky.ra;
      placement.centerDec = newSky.dec;
      redraw(v);
    });

    window.addEventListener('mouseup', () => {
      isDragging = false;
    });

    // Scroll on image → zoom
    previewEl.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
        placement.projPerPx *= factor;
        zoomVal.textContent = formatZoomPercent(placement.projPerPx, initialProjPerPx);
        zoomRange.value = String(
          Math.log2(placement.projPerPx / ((1 / this.getView().scale) * 0.5)),
        );
        redraw(this.getView());
      },
      { passive: false },
    );

    // Rotation slider
    rotationRange.addEventListener('input', () => {
      placement.rotationDeg = parseFloat(rotationRange.value);
      rotationVal.textContent = `${placement.rotationDeg}°`;
      redraw(this.getView());
    });

    // Zoom slider (log scale)
    const baseScale = placement.projPerPx / ((1 / view.scale) * 0.5);
    zoomRange.value = String(Math.log2(baseScale));
    zoomRange.addEventListener('input', () => {
      const baseScale = (1 / this.getView().scale) * 0.5;
      placement.projPerPx = baseScale * Math.pow(2, parseFloat(zoomRange.value));
      zoomVal.textContent = formatZoomPercent(placement.projPerPx, initialProjPerPx);
      redraw(this.getView());
    });

    // Mirror buttons
    const mirrorBtnX = toolbar.querySelector('[data-axis="x"]') as HTMLButtonElement;
    const mirrorBtnY = toolbar.querySelector('[data-axis="y"]') as HTMLButtonElement;

    mirrorBtnX.addEventListener('click', () => {
      placement.mirrorX = !placement.mirrorX;
      mirrorBtnX.setAttribute('aria-pressed', String(placement.mirrorX));
      redraw(this.getView());
    });

    mirrorBtnY.addEventListener('click', () => {
      placement.mirrorY = !placement.mirrorY;
      mirrorBtnY.setAttribute('aria-pressed', String(placement.mirrorY));
      redraw(this.getView());
    });

    const cleanup = () => {
      previewEl.remove();
      toolbar.remove();
      imgEl.style.display = '';
      this.requestPhotoDraw();
    };

    // Cancel
    cancelBtn.addEventListener('click', cleanup);

    // Validate
    validateBtn.addEventListener('click', async () => {
      if (!naturalWidth || !naturalHeight) return;
      validateBtn.disabled = true;
      validateBtn.textContent = t('manual.processing');

      try {
        await updatePhotoManualPlacement(photoId, placement);

        // Update local photo object
        photo.manualPlacement = placement;

        // Clean up preview
        cleanup();

        // Reapply transform with new placement
        this.applyTransform(placed, this.getView());

        showToast({
          message: t('photos.repositioned', { name: photo.originalName }),
          type: 'info',
          duration: 3000,
        });
      } catch (err: any) {
        showErrorToast(err, 'errors.updatePhoto', { category: 'photo_update_failed' });
        validateBtn.disabled = false;
        validateBtn.textContent = t('manual.validate');
      }
    });
  }
}
