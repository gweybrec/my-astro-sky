import { installVueErrorHandler } from './vue-error-handler';
import { createApp, reactive, h } from 'vue';
import type { App } from 'vue';
import type { Photo, PoiCategory, PointOfInterest } from '@myastrosky/core/types';
import { smartSortPhotos } from '@myastrosky/core/photo-search';
import type { GearSetupData } from './api';
import { photoFileUrl, rotatePhotoAPI } from './api';
import { buildMetadataEditorPanel } from './metadata-editor';
import { t } from './i18n';
import { confirmPhotoDelete, confirmUnsavedChanges } from './photo-delete-confirm';
import { createLazyObserver } from './lazy-image';
import {
  findDsoPlacementsInImage,
  photoOverlayCatalogs,
  type PhotoDsoPlacement,
} from './dso-catalog';
import {
  filterGalleryPhotos,
  gallerySetupItems,
  loadGallerySort,
  sortGalleryPhotos,
  type GallerySort,
} from '@myastrosky/core/gallery-filter';
import {
  buildLabelFilterItems,
  isPlacedPhoto,
  photoSkyModel,
} from '@myastrosky/core/photo-placement';
import { photoAsShown, quarterTurnsOf } from '@myastrosky/core/photo-rotation';
import { sortDsoIdsByImportance } from '@myastrosky/core/catalog/dso-registry';
import { drawPhotoOverlay } from '@myastrosky/render/photo-dso-overlay-render';
import { createImageZoomPan } from './image-zoom';
import { setPictureTurn, turnedPictureFrame } from './photo-turn';
import { showErrorToast } from './toast';
import { buildVisitPhotoInfo } from './visit-photo-info';
import { buildPoiFilterGroups, resolveCategory, type PoiFilterGroup } from '@myastrosky/core/poi';
import { poiPinsInImage, type PhotoPoiPin } from '@myastrosky/render/poi-pins';
import { poiTypeIcon } from './poi-icons';
import { pinia } from './pinia-instance';
import { useDisplayStore } from '@myastrosky/app-state/stores/display';
import PhotoDsoCatalogFilter from './components/panels/PhotoDsoCatalogFilter.vue';
import { hasOpenOverlay } from './popup-utils';
import mapPinSvg from './icons/map-pin.svg?raw';
import rotateRightSvg from './icons/rotate-right-90.svg?raw';
import dsoGalaxySvg from './icons/dso-galaxy.svg?raw';
import poiCometSvg from './icons/poi-comet.svg?raw';
import trashSvg from './icons/trash.svg?raw';
import { attachRenameControl, buildMoreMenu } from './gallery-detail-parts';
import { markPiece } from './piece';

/** Icon-only button for the photo detail header (tooltip + accessible name). Same
 * look as the former "Show DSOs" text button — `btn-action` + the ghost-outline
 * `.gallery-detail-toggle-btn` rule in style.css. */
function iconButton(svg: string, labelKey: string): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn-action gallery-detail-toggle-btn';
  markPiece(btn, { kind: 'icon-button', key: labelKey });
  const label = t(labelKey);
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.innerHTML = svg;
  return btn;
}

/** On/off state of a header toggle: only `aria-pressed` changes (the CSS keys off
 * it), never the class list, so pressing can't change the button's size. */
function setToggleState(btn: HTMLButtonElement, on: boolean): void {
  btn.setAttribute('aria-pressed', String(on));
}

export class Gallery {
  private container: HTMLElement;
  private hero: HTMLElement;
  private grid: HTMLElement;
  /** The photos shown: the user's own (when their sky is ticked) and those of the visited skies ticked. */
  private photos: Photo[] = [];
  private ownPhotos: Photo[] = [];
  /** The visited skies shown: their photos are read-only and resolve their points of interest with their categories. */
  private visit: {
    photos: Photo[];
    ownShown: boolean;
    poiCategories: PoiCategory[];
  } = { photos: [], ownShown: true, poiCategories: [] };
  private filteredPhotos: Photo[] = [];
  /** Closes the open detail view (asking about unsaved edits) — resolves false if kept.
   * Only one detail view may exist: each owns a metadata editor, keydown handler and
   * Vue apps, so a stacked second one would duplicate them all. */
  private closeActiveDetail: (() => Promise<boolean>) | null = null;
  private filterByDSOTypes: string[] | null = null;
  private filterByDSOCatalogs: string[] | null = null;
  private filterByLabels: string[] | null = null;
  // Filter by linked gear setup. Values are setup ids, plus the '(no setup)'
  // sentinel for photos with no setup. null ⇒ no filter.
  private filterBySetups: string[] | null = null;
  // Two-level POI filter: categoryId → set of selected names (empty set ⇒ whole
  // category). null ⇒ no POI filter (every photo passes).
  private filterByPois: Map<string, Set<string>> | null = null;
  // Observation-date range, each 'YYYY-MM-DD' or null. filterByDateFrom null ⇒ no
  // date filter. filterByDateTo null with a From set ⇒ that single day.
  private filterByDateFrom: string | null = null;
  private filterByDateTo: string | null = null;
  private poiCategories: PoiCategory[] = [];
  private gearSetups: GearSetupData[] = [];
  private setupNameById = new Map<string, string>();
  private searchQuery: string = '';
  private sort: GallerySort = loadGallerySort();
  private lazyObserver: IntersectionObserver;
  private carouselTimer: ReturnType<typeof setInterval> | null = null;
  private _carouselAdvance: (() => void) | null = null;
  onNavigateToMap: ((photo: Photo) => void) | null = null;
  onPhotoMetadataUpdated: ((photo: Photo) => void) | null = null;
  onDeletePhoto: ((photo: Photo) => void) | null = null;
  /** A photo stored without a placement ("À résoudre") was chosen: "Ajouter des photos" opens with it. */
  onPlacePhoto: ((photo: Photo) => void) | null = null;
  /** A photo was turned a quarter: its picture and the pixel-measured data changed. */
  onPhotoTurned: ((photo: Photo) => void) | null = null;

  constructor() {
    this.container = document.getElementById('gallery-container')!;
    this.hero = document.getElementById('gallery-hero')!;
    this.grid = document.getElementById('gallery-grid')!;
    this.lazyObserver = createLazyObserver({
      scrollRoot: this.container,
      rootMargin: '400px 0px',
      onVisible: (el) => {
        const img = el.querySelector<HTMLImageElement>('img');
        if (img && !img.src) img.src = img.dataset.src ?? '';
      },
    });
  }

  /** The user's own photos. */
  loadPhotos(photos: Photo[]) {
    this.ownPhotos = photos;
    this.refreshPhotos();
  }

  /**
   * The visited skies shown (`photos` empty: none): their photos join the user's own, or replace them when the
   * user's sky is not ticked (`ownShown` false). `poiCategories` are the senders'.
   */
  setVisit(visit: { photos: Photo[]; ownShown: boolean; poiCategories: PoiCategory[] }) {
    this.visit = visit;
    this.refreshPhotos();
  }

  private refreshPhotos() {
    this.photos = smartSortPhotos([
      ...(this.visit.ownShown ? this.ownPhotos : []),
      ...this.visit.photos,
    ]);
    this.renderCarousel();
    this.applyFilters();
  }

  /** The categories a photo's points of interest belong to: the sender's for a visited photo. */
  private poiCategoriesOf(photo: Photo): PoiCategory[] {
    return photo.sharedSkyId ? this.visit.poiCategories : this.poiCategories;
  }

  /** The order of the grid (the hero carousel stays shuffled). */
  setSort(sort: GallerySort) {
    this.sort = sort;
    this.applyFilters();
  }

  setDSOTypeFilter(types: string[]) {
    this.filterByDSOTypes = types.length > 0 ? types : null;
    this.applyFilters();
  }

  setDSOCatalogFilter(catalogs: string[]) {
    this.filterByDSOCatalogs = catalogs.length > 0 ? catalogs : null;
    this.applyFilters();
  }

  setLabelFilter(labels: string[] | null) {
    this.filterByLabels = labels && labels.length > 0 ? labels : null;
    this.applyFilters();
  }

  /** Provide the live gear-setup list so grid chips resolve names and the setup filter works. */
  setGearSetups(setups: GearSetupData[]) {
    const nextEntries = setups.map((s) => [s.id, s.name || s.id] as const);
    const changed =
      nextEntries.length !== this.setupNameById.size ||
      nextEntries.some(([id, name]) => this.setupNameById.get(id) !== name);
    this.gearSetups = setups;
    this.setupNameById = new Map(nextEntries);
    // Re-fetched on every dropdown open (see GalleryFilterBar) so this is a no-op most of
    // the time — skip the rebuild to avoid reshuffling/restarting the hero carousel for
    // nothing every time the user opens the setups filter.
    if (!changed) return;
    this.renderCarousel();
    this.applyFilters();
  }

  /** Resolve a photo's gearSetupId to its display name (undefined if unset or dangling). */
  private resolveSetupName(gearSetupId?: string | null): string | undefined {
    if (!gearSetupId) return undefined;
    return this.setupNameById.get(gearSetupId);
  }

  setSetupFilter(setupIds: string[] | null) {
    this.filterBySetups = setupIds && setupIds.length > 0 ? setupIds : null;
    this.applyFilters();
  }

  /**
   * Setup filter options: one entry per setup that at least one photo links to, plus a
   * '(no setup)' sentinel for unlinked photos. Setups no photo uses are omitted.
   */
  getAllSetups(): { setupId: string; name: string; count: number }[] {
    return gallerySetupItems(this.photos, this.setupNameById);
  }

  setSearchQuery(query: string) {
    this.searchQuery = query.toLowerCase().trim();
    this.applyFilters();
  }

  /**
   * Filter by observation-date range. From alone ⇒ that single day; From + To ⇒
   * inclusive range. A reversed pair is swapped so callers can't produce an empty
   * range. Both null ⇒ no date filter.
   */
  setDateRangeFilter(from: string | null, to: string | null) {
    this.filterByDateFrom = from || null;
    this.filterByDateTo = to || null;
    if (
      this.filterByDateFrom &&
      this.filterByDateTo &&
      this.filterByDateTo < this.filterByDateFrom
    ) {
      [this.filterByDateFrom, this.filterByDateTo] = [this.filterByDateTo, this.filterByDateFrom];
    }
    this.applyFilters();
  }

  /** Provide the live category list so POI chips/filters resolve names + orphans. */
  setPoiCategories(categories: PoiCategory[]) {
    this.poiCategories = categories;
    this.applyFilters();
  }

  /** Two-level POI filter; an empty map (or null) disables it. */
  setPoiFilter(selected: Map<string, Set<string>> | null) {
    this.filterByPois = selected && selected.size > 0 ? selected : null;
    this.applyFilters();
  }

  /** POI filter groups (category → distinct names with per-photo counts). */
  getAllPois(): PoiFilterGroup[] {
    return buildPoiFilterGroups(
      this.photos.map((p) => p.pointsOfInterest ?? []),
      this.poiCategories,
    );
  }

  /** The photos currently passing the active filters, in the chosen display order. */
  getFilteredPhotos(): Photo[] {
    return [...this.filteredPhotos];
  }

  getAllLabels(): { label: string; count: number }[] {
    return buildLabelFilterItems(this.photos);
  }

  private applyFilters() {
    const filtered = filterGalleryPhotos(
      this.photos,
      {
        query: this.searchQuery,
        labels: this.filterByLabels,
        setups: this.filterBySetups,
        pois: this.filterByPois,
        dsoTypes: this.filterByDSOTypes,
        dsoCatalogs: this.filterByDSOCatalogs,
        dateFrom: this.filterByDateFrom,
        dateTo: this.filterByDateTo,
      },
      { knownSetupIds: new Set(this.setupNameById.keys()), poiCategories: this.poiCategories },
    );
    this.filteredPhotos = sortGalleryPhotos(filtered, this.sort);
    this.renderMosaic();
  }

  private buildChips(
    dsoIds: string[],
    labels: string[],
    pois: import('@myastrosky/core/types').PointOfInterest[] = [],
    setupName?: string,
    poiCategories: PoiCategory[] = this.poiCategories,
  ): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'gallery-item-chips';
    // Setup name is the first, most prominent chip (green).
    if (setupName) {
      const chip = document.createElement('span');
      chip.className = 'tag-chip setup-chip';
      chip.textContent = setupName;
      wrap.appendChild(chip);
    }
    for (const poi of pois) {
      const cat = poiCategories.find((c) => c.id === poi.categoryId);
      const icon = poiTypeIcon(poi.categoryId);
      const chip = document.createElement('span');
      chip.className = icon ? 'tag-chip poi-chip poi-chip--icon' : 'tag-chip poi-chip';
      chip.style.setProperty('--poi-color', cat?.color ?? '#888888');
      if (cat) chip.title = cat.name;
      if (icon) {
        const marker = document.createElement('span');
        marker.className = 'poi-marker';
        marker.innerHTML = icon;
        chip.appendChild(marker);
      }
      chip.appendChild(document.createTextNode(poi.name));
      wrap.appendChild(chip);
    }
    for (const label of labels) {
      const chip = document.createElement('span');
      chip.className = 'tag-chip label-chip';
      chip.textContent = label;
      wrap.appendChild(chip);
    }
    // The most important catalogue first (Messier, NGC, IC, …).
    for (const id of sortDsoIdsByImportance(dsoIds)) {
      const chip = document.createElement('span');
      chip.className = 'tag-chip';
      chip.textContent = id;
      wrap.appendChild(chip);
    }
    return wrap;
  }

  private renderCarousel() {
    this.stopCarouselTimer();
    this._carouselAdvance = null;
    this.hero.innerHTML = '';
    if (this.photos.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'gallery-empty';
      const title = document.createElement('div');
      title.className = 'gallery-empty-title';
      title.textContent = t('gallery.noPhotos') || 'No photos yet';
      const sub = document.createElement('div');
      sub.className = 'gallery-empty-sub';
      sub.textContent =
        t('gallery.noPhotosHint') || 'Add your first astrophoto from the Sky Map panel';
      empty.appendChild(title);
      empty.appendChild(sub);
      this.hero.appendChild(empty);
      return;
    }
    this.hero.appendChild(this.buildCarousel());
    if (this.container.style.display !== 'none') {
      this.startCarouselTimer();
    }
  }

  private renderMosaic() {
    this.lazyObserver.disconnect();
    this.grid.innerHTML = '';

    if (this.photos.length === 0) return;

    if (this.filteredPhotos.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'gallery-empty';
      const title = document.createElement('div');
      title.className = 'gallery-empty-title';
      title.textContent = t('gallery.noMatches') || 'No matching photos';
      empty.appendChild(title);
      this.grid.appendChild(empty);
      return;
    }

    // ── Mosaic: filtered photos in sorted order ───────────────────────────────
    const mosaic = document.createElement('div');
    mosaic.className = 'gallery-mosaic';

    for (const photo of this.filteredPhotos) {
      const item = document.createElement('div');
      item.className = 'gallery-item';

      const img = document.createElement('img');
      const src = photoFileUrl(photo.thumbFilename || photo.filename);
      img.dataset.src = src;
      img.alt = photo.originalName;
      img.style.visibility = 'hidden';

      const placeholder = document.createElement('div');
      placeholder.className = 'gallery-img-placeholder';

      img.onload = () => {
        img.style.visibility = '';
        placeholder.remove();
      };

      const caption = document.createElement('div');
      caption.className = 'gallery-item-caption';

      const nameEl = document.createElement('div');
      nameEl.className = 'gallery-item-name';
      nameEl.textContent = photo.originalName;
      caption.appendChild(nameEl);

      // A photo stored without a placement waits here: it is on neither the map nor its list.
      const toPlace = !photo.sharedSkyId && !isPlacedPhoto(photo);
      if (toPlace) {
        img.classList.add('opacity-55');
        const chip = document.createElement('span');
        chip.className = 'bw-chip--todo self-start';
        chip.dataset.test = 'gallery-to-place';
        chip.textContent = t('batch.chipToSolve');
        caption.appendChild(chip);
      }

      // A visited photo's setup is the name the sender gave it.
      const setupName = photo.sharedSkyId
        ? photo.sharedGear?.setup
        : this.resolveSetupName(photo.gearSetupId);
      if (
        setupName ||
        photo.dsoIds.length > 0 ||
        photo.labels.length > 0 ||
        (photo.pointsOfInterest?.length ?? 0) > 0
      ) {
        caption.appendChild(
          this.buildChips(
            photo.dsoIds,
            photo.labels,
            photo.pointsOfInterest ?? [],
            setupName,
            this.poiCategoriesOf(photo),
          ),
        );
      }

      // A photo shown turned is cropped in a frame of the card's shape (the CSS of `.gallery-item > img` on it).
      const turns = quarterTurnsOf(photo);
      if (turns) {
        img.classList.add('object-cover');
        item.appendChild(
          turnedPictureFrame(img, turns, 'block w-full aspect-[3/2] cursor-pointer'),
        );
      } else {
        item.appendChild(img);
      }
      item.appendChild(placeholder);
      item.appendChild(caption);

      // Parallax tilt on hover
      item.addEventListener('mousemove', (e) => {
        const r = item.getBoundingClientRect();
        const rx = ((e.clientY - r.top) / r.height - 0.5) * -6;
        const ry = ((e.clientX - r.left) / r.width - 0.5) * 6;
        item.style.setProperty('--rx', `${rx}deg`);
        item.style.setProperty('--ry', `${ry}deg`);
        item.style.transform = `perspective(800px) rotateX(${rx}deg) rotateY(${ry}deg)`;
      });
      item.addEventListener('mouseleave', () => {
        item.style.transform = 'perspective(800px) rotateX(0deg) rotateY(0deg)';
      });

      item.addEventListener('click', () => {
        if (toPlace && this.onPlacePhoto) this.onPlacePhoto(photo);
        else void this.openDetailModal(photo);
      });
      mosaic.appendChild(item);
      this.lazyObserver.observe(item);
    }

    this.grid.appendChild(mosaic);

    const checkChipOverflow = () => {
      mosaic.querySelectorAll<HTMLElement>('.gallery-item-chips').forEach((chips) => {
        chips.classList.toggle(
          'gallery-item-chips--overflows',
          chips.scrollHeight > chips.clientHeight,
        );
      });
    };
    requestAnimationFrame(() => requestAnimationFrame(checkChipOverflow));
    setTimeout(checkChipOverflow, 150);
  }

  private buildCarousel(): HTMLElement {
    const photos = [...this.photos];
    // Fisher-Yates shuffle for discovery surprise
    for (let i = photos.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [photos[i], photos[j]] = [photos[j], photos[i]];
    }

    let index = 0;
    const total = photos.length;

    const wrap = document.createElement('div');
    wrap.className = 'gallery-carousel';

    const imgWrapper = document.createElement('div');
    imgWrapper.className = 'gallery-carousel-img-wrap';

    // The picture fills a frame of the hero's shape, so that a photo shown turned fits it too.
    const imgEl = document.createElement('img');
    imgEl.className = 'object-contain';
    imgEl.draggable = false;
    const imgFrame = turnedPictureFrame(imgEl, 0, 'gallery-carousel-img');

    const captionEl = document.createElement('div');
    captionEl.className = 'gallery-hero-caption';

    const nameEl = document.createElement('div');
    nameEl.className = 'gallery-hero-name';
    captionEl.appendChild(nameEl);

    const chipsEl = document.createElement('div');
    chipsEl.className = 'gallery-hero-chips';
    captionEl.appendChild(chipsEl);

    const updateCaption = (photo: Photo) => {
      nameEl.textContent = photo.originalName;
      chipsEl.innerHTML = '';
      const setupName = this.resolveSetupName(photo.gearSetupId);
      if (setupName) {
        const chip = document.createElement('span');
        chip.className = 'tag-chip setup-chip';
        chip.textContent = setupName;
        chipsEl.appendChild(chip);
      }
      for (const label of photo.labels) {
        const chip = document.createElement('span');
        chip.className = 'tag-chip label-chip';
        chip.textContent = label;
        chipsEl.appendChild(chip);
      }
      for (const id of photo.dsoIds) {
        const chip = document.createElement('span');
        chip.className = 'tag-chip';
        chip.textContent = id;
        chipsEl.appendChild(chip);
      }
    };

    let counterEl: HTMLElement | null = null;

    const goTo = (i: number, animate = true) => {
      index = ((i % total) + total) % total;
      const photo = photos[index];
      if (animate) {
        imgFrame.style.opacity = '0';
        setTimeout(() => {
          imgEl.src = photoFileUrl(photo.filename);
          imgEl.alt = photo.originalName;
          setPictureTurn(imgEl, quarterTurnsOf(photo));
          updateCaption(photo);
          imgFrame.style.opacity = '';
        }, 250);
      } else {
        imgEl.src = photoFileUrl(photo.filename);
        imgEl.alt = photo.originalName;
        setPictureTurn(imgEl, quarterTurnsOf(photo));
        updateCaption(photo);
      }
      if (counterEl) counterEl.textContent = `${index + 1} / ${total}`;
    };

    if (total > 1) {
      const prevBtn = document.createElement('button');
      prevBtn.className = 'gallery-carousel-btn gallery-carousel-prev';
      prevBtn.innerHTML = '&#8249;';
      prevBtn.title = t('gallery.carouselPrev');
      prevBtn.setAttribute('aria-label', prevBtn.title);
      markPiece(prevBtn, { kind: 'icon-button', key: 'gallery.carouselPrev' });
      prevBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        goTo(index - 1);
        this.resetCarouselTimer();
      });

      const nextBtn = document.createElement('button');
      nextBtn.className = 'gallery-carousel-btn gallery-carousel-next';
      nextBtn.innerHTML = '&#8250;';
      nextBtn.title = t('gallery.carouselNext');
      nextBtn.setAttribute('aria-label', nextBtn.title);
      markPiece(nextBtn, { kind: 'icon-button', key: 'gallery.carouselNext' });
      nextBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        goTo(index + 1);
        this.resetCarouselTimer();
      });

      counterEl = document.createElement('div');
      counterEl.className = 'gallery-carousel-counter';
      counterEl.textContent = `1 / ${total}`;

      imgWrapper.appendChild(prevBtn);
      imgWrapper.appendChild(nextBtn);
      imgWrapper.appendChild(counterEl);

      wrap.setAttribute('tabindex', '0');
      wrap.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          goTo(index - 1);
          this.resetCarouselTimer();
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          goTo(index + 1);
          this.resetCarouselTimer();
        }
      });

      this._carouselAdvance = () => goTo(index + 1);
    }

    goTo(0, false);

    imgWrapper.addEventListener('click', () => {
      const shown = photos[index];
      if (!shown.sharedSkyId && !isPlacedPhoto(shown) && this.onPlacePhoto)
        this.onPlacePhoto(shown);
      else void this.openDetailModal(shown);
    });
    imgWrapper.appendChild(imgFrame);
    wrap.appendChild(imgWrapper);
    wrap.appendChild(captionEl);

    return wrap;
  }

  openPhoto(photoId: string) {
    const photo = this.photos.find((p) => p.id === photoId);
    if (photo) void this.openDetailModal(photo);
  }

  private async openDetailModal(photo: Photo) {
    // Replace, never stack: close the open detail view first (e.g. openPhoto() from
    // the sky map's photo list). Stays synchronous when none is open.
    if (this.closeActiveDetail && !(await this.closeActiveDetail())) return;

    const overlay = document.createElement('div');
    overlay.className = 'gallery-cinematic-overlay';

    let hideTimer: ReturnType<typeof setTimeout> | null = null;

    let zoom: ReturnType<typeof createImageZoomPan> | null = null;
    let metaPanelTeardown: (() => void) | null = null;
    let metaPanelIsDirty: (() => boolean) | null = null;
    let metaPanelSave: ((patch: { displayName: string }) => Promise<boolean>) | null = null;
    let moreMenuTeardown: (() => void) | null = null;
    let dsoFilterApp: App | null = null;

    const rawClose = () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', redrawDsoOverlay);
      zoom?.destroy();
      metaPanelTeardown?.();
      moreMenuTeardown?.();
      dsoFilterApp?.unmount();
      overlay.remove();
      if (this.closeActiveDetail === close) this.closeActiveDetail = null;
    };

    const close = async (): Promise<boolean> => {
      if (metaPanelIsDirty?.()) {
        const discard = await confirmUnsavedChanges();
        if (!discard) return false;
      }
      rawClose();
      return true;
    };
    this.closeActiveDetail = close;

    // ── Arrow-key navigation to the adjacent photo in the gallery ─────────────
    const navigate = async (delta: number) => {
      // Navigate within the active filtered list when the photo belongs to it,
      // otherwise fall back to the full set (e.g. opened from the carousel).
      const list = this.filteredPhotos.some((p) => p.id === photo.id)
        ? this.filteredPhotos
        : this.photos;
      if (list.length < 2) return;
      const curIdx = list.findIndex((p) => p.id === photo.id);
      if (curIdx === -1) return;
      const next = list[(((curIdx + delta) % list.length) + list.length) % list.length];
      if (next.id === photo.id) return;
      if (metaPanelIsDirty?.()) {
        const discard = await confirmUnsavedChanges();
        if (!discard) return;
      }
      rawClose();
      void this.openDetailModal(next);
    };

    const onKey = (e: KeyboardEvent) => {
      // A dialog opened from the detail view (POI, identify…) handles its own keys;
      // Escape or an arrow would close this view and the editor it reports to.
      if (hasOpenOverlay()) return;
      if (e.key === 'Escape') {
        close();
        return;
      }
      // Don't hijack arrow keys while typing in the metadata editor fields.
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
        navigate(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        navigate(1);
      }
    };
    document.addEventListener('keydown', onKey);

    // ── Image ────────────────────────────────────────────────────────────────
    const imgWrap = document.createElement('div');
    imgWrap.style.cssText =
      'position:relative;width:100%;height:100%;display:flex;align-items:center;justify-content:center;overflow:hidden;padding-right:340px;box-sizing:border-box;';

    const img = document.createElement('img');
    img.src = photoFileUrl(photo.filename);
    img.alt = photo.originalName;
    img.className = 'gallery-cinematic-img';
    img.draggable = false;
    img.addEventListener('dragstart', (e) => e.preventDefault());
    img.style.userSelect = 'none';
    (img as any).style.webkitUserDrag = 'none';

    imgWrap.appendChild(img);

    // ── DSO overlay canvas (toggled by the "show DSOs" button below) ──────────
    const dsoCanvas = document.createElement('canvas');
    dsoCanvas.className = 'gallery-detail-dso-overlay';
    dsoCanvas.style.display = 'none';
    imgWrap.appendChild(dsoCanvas);

    // ── Close button ─────────────────────────────────────────────────────────
    const closeBtn = document.createElement('button');
    closeBtn.className = 'gallery-cinematic-close';
    // No words of its own: named for its mark only (the panel's ✕ is the close button).
    markPiece(closeBtn, { kind: 'icon-button', key: 'gallery.cinematicClose' });
    closeBtn.innerHTML = '&times;';
    closeBtn.addEventListener('click', close);

    // ── Metadata pane (slides in from right) ─────────────────────────────────
    const meta = document.createElement('div');
    meta.className = 'gallery-cinematic-meta visible';

    const header = document.createElement('div');
    header.className = 'gallery-detail-header';

    const nameRow = document.createElement('div');
    nameRow.className = 'gallery-detail-name-row';

    const photoName = document.createElement('div');
    // A name without spaces ("M58+M84+M86+…") ends in "…" instead of being cut; the whole name on hover.
    photoName.className = 'gallery-detail-name !whitespace-nowrap overflow-hidden text-ellipsis';
    photoName.textContent = photo.originalName;
    photoName.title = photo.originalName;

    const metaCloseBtn = document.createElement('button');
    metaCloseBtn.className = 'gallery-detail-close';
    markPiece(metaCloseBtn, { kind: 'close-button' });
    metaCloseBtn.innerHTML = '&times;';
    metaCloseBtn.addEventListener('click', close);

    nameRow.appendChild(photoName);
    nameRow.appendChild(metaCloseBtn);
    // A visited photo is someone else's: its name is not changed either.
    if (!photo.sharedSkyId) {
      attachRenameControl(photoName, (name) =>
        metaPanelSave ? metaPanelSave({ displayName: name }) : Promise.resolve(false),
      );
    }

    const showOnMapBtn = iconButton(mapPinSvg, 'gallery.showOnMap');
    showOnMapBtn.addEventListener('click', async () => {
      if (await close()) this.onNavigateToMap?.(photo);
    });

    // "Faire pivoter à droite": the photo is shown turned a quarter more (its file is not changed); it keeps its place on
    // the sky.
    // Unsaved edits would be lost with the view reopened on the turned photo, so they are asked about first.
    const rotateBtn = iconButton(rotateRightSvg, 'gallery.rotatePhotoRight');
    rotateBtn.addEventListener('click', async () => {
      if (metaPanelIsDirty?.() && !(await confirmUnsavedChanges())) return;
      rotateBtn.disabled = true;
      try {
        const turned = await rotatePhotoAPI(photo.id);
        const idx = this.photos.findIndex((p) => p.id === turned.id);
        if (idx !== -1) this.photos[idx] = turned;
        this.renderCarousel();
        this.applyFilters();
        this.onPhotoTurned?.(turned);
        rawClose();
        void this.openDetailModal(turned);
      } catch (err) {
        rotateBtn.disabled = false;
        showErrorToast(err, 'serverErrors.INTERNAL_ERROR', { category: 'photo_rotate_failed' });
      }
    });

    // ── "Show DSOs" toggle + catalog filter ────────────────────────────────────
    // Where the photo is on the sky — null when it has no manual placement and fewer than 2 resolvable
    // correspondences. Only used to know whether the photo is placed: the overlay uses the turned photo's own model.
    const solved = photoSkyModel(photo) !== null;
    // The photo as it is shown, turned: objects and points of interest are placed in its pixels.
    const shown = photoAsShown(photo);
    let dsoPlacements: PhotoDsoPlacement[] = [];
    const dsoState = reactive({
      show: false,
      // Seeded once from the sky map's current catalog selection plus the catalogs of the
      // objects the photo lists; not kept in sync afterwards (this photo view's selection is its own).
      catalogs: photoOverlayCatalogs(useDisplayStore(pinia).dsoCatalogs, photo.dsoIds),
    });

    // Positioned POIs (identified asteroids, comets, supernovae) are pinned on the same canvas,
    // behind their own "show POIs" toggle (off by default, like "show DSOs").
    let poiPins: PhotoPoiPin[] = [];
    const poiState = { show: false };
    // Arrow-captured: redrawDsoOverlay below is a plain function (no `this`).
    const getPoiCategories = () => this.poiCategoriesOf(photo);
    const recomputePoiPins = (pois: PointOfInterest[]) => {
      const model = photoSkyModel(shown);
      poiPins = model ? poiPinsInImage(pois, model, shown.width, shown.height) : [];
    };
    recomputePoiPins(photo.pointsOfInterest ?? []);

    function recomputeDsoPlacements() {
      const model = dsoState.show ? photoSkyModel(shown) : null;
      dsoPlacements = model
        ? findDsoPlacementsInImage(model, shown.width, shown.height, new Set(dsoState.catalogs))
        : [];
    }

    function redrawDsoOverlay() {
      const drawPins = poiState.show && poiPins.length > 0;
      if ((!dsoState.show && !drawPins) || !solved) {
        dsoCanvas.style.display = 'none';
        return;
      }
      const imgRect = img.getBoundingClientRect();
      const wrapRect = imgWrap.getBoundingClientRect();
      if (imgRect.width <= 0 || imgRect.height <= 0) return;

      // imgWrap clips the image via overflow:hidden, and once zoomed the image's own
      // bounding box can be far larger than (and centred outside) that visible
      // window. Size/position the canvas — and the label-clamp viewport — to the
      // *visible* intersection, not the full image: otherwise a label "clamped
      // inside the photo" can still land in a region that is itself scrolled off
      // screen, which is exactly what left an edge DSO's label missing when zoomed.
      const visLeft = Math.max(imgRect.left, wrapRect.left);
      const visTop = Math.max(imgRect.top, wrapRect.top);
      const visRight = Math.min(imgRect.right, wrapRect.right);
      const visBottom = Math.min(imgRect.bottom, wrapRect.bottom);
      if (visRight <= visLeft || visBottom <= visTop) {
        dsoCanvas.style.display = 'none';
        return;
      }
      const visWidth = visRight - visLeft;
      const visHeight = visBottom - visTop;

      dsoCanvas.style.display = 'block';
      dsoCanvas.style.left = `${visLeft - wrapRect.left}px`;
      dsoCanvas.style.top = `${visTop - wrapRect.top}px`;
      dsoCanvas.style.width = `${visWidth}px`;
      dsoCanvas.style.height = `${visHeight}px`;

      const dpr = window.devicePixelRatio || 1;
      dsoCanvas.width = Math.round(visWidth * dpr);
      dsoCanvas.height = Math.round(visHeight * dpr);

      const ctx = dsoCanvas.getContext('2d');
      if (!ctx) return;
      // Drawing stays in image-relative CSS px (same space computePhotoDsoOverlayLayout
      // already uses); this offset maps that space onto the smaller physical canvas,
      // which starts at the visible window's corner, not the image's own corner.
      const offsetX = visLeft - imgRect.left;
      const offsetY = visTop - imgRect.top;
      ctx.setTransform(dpr, 0, 0, dpr, -offsetX * dpr, -offsetY * dpr);
      ctx.clearRect(offsetX, offsetY, visWidth, visHeight);

      drawPhotoOverlay(ctx, {
        placements: dsoPlacements,
        pins: drawPins ? poiPins : [],
        dispScale: imgRect.width / shown.width,
        viewport: {
          left: offsetX,
          top: offsetY,
          right: offsetX + visWidth,
          bottom: offsetY + visHeight,
        },
        pinColor: (poi) => resolveCategory(poi.categoryId, getPoiCategories()).color,
      });
    }

    const showDsosBtn = iconButton(dsoGalaxySvg, 'gallery.showDsos');
    setToggleState(showDsosBtn, false);
    if (!solved) {
      showDsosBtn.disabled = true;
      showDsosBtn.title = t('gallery.showDsosUnavailable');
    }
    showDsosBtn.addEventListener('click', () => {
      dsoState.show = !dsoState.show;
      setToggleState(showDsosBtn, dsoState.show);
      recomputeDsoPlacements();
      redrawDsoOverlay();
    });

    // "Show POIs" — disabled (with the reason as tooltip) while no POI of the photo
    // has a sky position to pin.
    const showPoisBtn = iconButton(poiCometSvg, 'gallery.showPois');
    const syncPoisBtn = () => {
      const available = poiPins.length > 0;
      if (!available) poiState.show = false;
      showPoisBtn.disabled = !available;
      showPoisBtn.title = t(available ? 'gallery.showPois' : 'gallery.showPoisUnavailable');
      setToggleState(showPoisBtn, poiState.show);
    };
    syncPoisBtn();
    showPoisBtn.addEventListener('click', () => {
      poiState.show = !poiState.show;
      setToggleState(showPoisBtn, poiState.show);
      redrawDsoOverlay();
    });
    /** POIs changed (saved or still unsaved in the editor). A newly added positioned
     * POI — an asteroid, comet or supernova just identified — switches the pins on. */
    const onPoisChanged = (pois: PointOfInterest[]) => {
      const before = poiPins.length;
      recomputePoiPins(pois);
      if (poiPins.length > before) poiState.show = true;
      syncPoisBtn();
      redrawDsoOverlay();
    };

    const btnRow = document.createElement('div');
    btnRow.className = 'gallery-detail-btn-row';
    btnRow.appendChild(showDsosBtn);
    btnRow.appendChild(showPoisBtn);
    btnRow.appendChild(showOnMapBtn);
    // A visited photo is someone else's: it is looked at, never changed.
    const visited = !!photo.sharedSkyId;
    if (!visited) btnRow.appendChild(rotateBtn);

    const dsoFilterEl = document.createElement('div');
    dsoFilterApp = createApp({
      render: () =>
        h(PhotoDsoCatalogFilter, {
          modelValue: dsoState.show,
          catalogs: dsoState.catalogs,
          'onUpdate:catalogs': (v: string[]) => {
            dsoState.catalogs = v;
            recomputeDsoPlacements();
            redrawDsoOverlay();
          },
        }),
    });
    dsoFilterApp.use(pinia);
    installVueErrorHandler(dsoFilterApp, 'gallery-dso-filter');
    dsoFilterApp.mount(dsoFilterEl);

    header.appendChild(nameRow);
    header.appendChild(btnRow);
    header.appendChild(dsoFilterEl);
    meta.appendChild(header);

    img.addEventListener('load', () => redrawDsoOverlay(), { once: true });
    window.addEventListener('resize', redrawDsoOverlay);

    const formContainer = document.createElement('div');
    formContainer.className = 'gallery-detail-form';
    if (visited) {
      formContainer.appendChild(
        buildVisitPhotoInfo(photo, {
          chips: this.buildChips(
            photo.dsoIds,
            photo.labels,
            photo.pointsOfInterest ?? [],
            undefined,
            this.poiCategoriesOf(photo),
          ),
        }),
      );
      meta.appendChild(formContainer);
    }
    const metaPanel = visited
      ? null
      : buildMetadataEditorPanel(
          formContainer,
          photo,
          (updated) => {
            const idx = this.photos.findIndex((p) => p.id === updated.id);
            if (idx !== -1) this.photos[idx] = updated;
            onPoisChanged(updated.pointsOfInterest ?? []);
            this.renderCarousel();
            this.applyFilters();
            this.onPhotoMetadataUpdated?.(updated);
          },
          rawClose,
          [...new Set(this.photos.flatMap((p) => p.labels))],
          [
            ...new Set(
              this.photos
                .flatMap((p) => (p.integrations ?? []).map((r) => r.filter))
                .filter(Boolean),
            ),
          ],
          // Pins follow the editor's POI list, so a POI added from an
          // identification modal (or a POI removed) shows on the photo immediately.
          onPoisChanged,
          // Read as text, each fact changed in place and saved at once.
          { sheet: true },
        );
    if (metaPanel) {
      metaPanelTeardown = metaPanel.teardown;
      metaPanelIsDirty = metaPanel.isDirty;
      metaPanelSave = metaPanel.saveFields;
      meta.appendChild(formContainer);
    }

    // Action row, by importance: the headers, loading a WCS file, then "⋯" (delete, behind a click more).
    const actionRow = document.createElement('div');
    actionRow.className = 'gallery-detail-actions items-center';

    const wcsLoadRow = formContainer.querySelector<HTMLElement>('.wcs-load-row');
    if (wcsLoadRow) {
      wcsLoadRow.classList.remove('my-2');
      wcsLoadRow.classList.add('flex-1', 'min-w-0', 'items-center');
      actionRow.appendChild(wcsLoadRow);
    }

    const more = buildMoreMenu([
      {
        label: t('photos.deleteThisPhoto'),
        icon: trashSvg,
        danger: true,
        onSelect: async () => {
          const confirmed = await confirmPhotoDelete(photo.originalName);
          if (!confirmed) return;
          rawClose();
          this.onDeletePhoto?.(photo);
        },
      },
    ]);
    moreMenuTeardown = more.teardown;
    actionRow.appendChild(more.wrap);

    if (!visited) meta.appendChild(actionRow);

    // ── Zoom / pan ────────────────────────────────────────────────────────────
    zoom = createImageZoomPan(img, imgWrap, {
      maxScale: 16,
      fitButtons: true,
      fitOnLoad: true,
      quarterTurns: quarterTurnsOf(photo),
    });
    const zoomControls = zoom.controls;
    zoom.onTransformChange(redrawDsoOverlay);

    imgWrap.style.cursor = 'grab';
    imgWrap.addEventListener('pointerdown', () => {
      imgWrap.style.cursor = 'grabbing';
    });
    imgWrap.addEventListener('pointerup', () => {
      imgWrap.style.cursor = 'grab';
    });
    imgWrap.addEventListener('pointercancel', () => {
      imgWrap.style.cursor = 'grab';
    });

    // ── Auto-hide zoom controls after 3s of inactivity ───────────────────────
    const scheduleHide = () => {
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        zoomControls.classList.add('hidden');
      }, 3000);
    };

    const showChrome = () => {
      zoomControls.classList.remove('hidden');
      scheduleHide();
    };

    overlay.addEventListener('mousemove', showChrome);
    scheduleHide();

    // Show meta panel when mouse enters right 30% of screen
    overlay.addEventListener('mousemove', (e) => {
      if (e.clientX > window.innerWidth * 0.7) {
        meta.classList.add('visible');
      }
    });

    // ── Assemble ─────────────────────────────────────────────────────────────
    overlay.appendChild(imgWrap);
    overlay.appendChild(closeBtn);
    overlay.appendChild(meta);
    overlay.appendChild(zoomControls);
    document.body.appendChild(overlay);
  }

  private startCarouselTimer() {
    if (!this._carouselAdvance) return;
    this.stopCarouselTimer();
    this.carouselTimer = setInterval(this._carouselAdvance, 20_000);
  }

  private stopCarouselTimer() {
    if (this.carouselTimer !== null) {
      clearInterval(this.carouselTimer);
      this.carouselTimer = null;
    }
  }

  private resetCarouselTimer() {
    this.startCarouselTimer();
  }

  show() {
    this.container.style.display = 'block';
    this.startCarouselTimer();
  }

  hide() {
    this.container.style.display = 'none';
    this.stopCarouselTimer();
  }
}
