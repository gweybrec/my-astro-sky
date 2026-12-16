// What marks the desktop's mockup boards (mark-boards.mjs): the desktop's own list of kinds (src/piece-kinds.ts) and, for
// each, the classes the desktop's code gives that piece. The phone's boards have their own in mark-boards.mjs.
import { DESK_PIECE_KINDS } from '../src/piece-kinds.ts';

/** Most precise first; a kind given by a function may be null (no piece). */
const RULES = [
  ['.modal, .dialog', 'dialog'],
  ['.toast', 'toast'],
  ['.sheet-pop, .targets-time-menu, .fov-popup, .plan-picker, .hints-info-tooltip', 'popover'],
  // A mosaic's panels, one line each under their title.
  ['.hints-info-tooltip h3', 'section-header'],
  ['.hints-info-tooltip thead tr', 'section-header'],
  ['.hints-info-tooltip tr', 'line'],
  // Adding photos: a photo of the list (its tick, the button that opens it), "tick all", the hint and the placement
  // methods of a photo, the fields the ticked photos share; the window that identifies 3 stars.
  ['.submission-selection-modal', 'dialog'],
  ['.submission-selection-modal .submission-item', 'pick-row'],
  [
    '.submission-selection-modal .modal-subtitle, .submission-selection-modal .pagination-info',
    'helper',
  ],
  ['.batch-modal .bw-row, .batch-modal .bw-row--sel, .batch-modal .bw-row--ticked', 'stored-row'],
  ['.batch-modal [class^="bw-row"] > input[type=checkbox]', 'check-row'],
  ['.batch-modal [class^="bw-row"] > button', 'button'],
  ['.batch-modal label:has(> [data-test=tick-all])', 'check-row'],
  ['.batch-modal button.shrink-0.mx-6', 'button'],
  ['.batch-modal .btn-icon--danger, .batch-modal .solve-cancel-btn', 'icon-button'],
  ['.batch-modal .bw-hint, .batch-modal [data-test^="method-"]', 'form-row'],
  ['.batch-modal .bw-hint-input', 'field'],
  ['.batch-modal .bw-hint .result-item', 'option'],
  ['.batch-modal .bw-method-control', (el) => (el.localName === 'select' ? 'select' : 'button')],
  ['[data-test=batch-multi-edit] .flex-col:has(> .bw-field-label)', 'form-row'],
  [
    '[data-test=batch-multi-edit] .input-base',
    (el) => (el.localName === 'select' ? 'select' : 'field'),
  ],
  ['.solve-hints-section, .point-entry', 'form-row'],
  ['.hints-clear-btn', 'icon-button'],
  ['.solve-hints-section .result-item, .suggest-list-item, .point-entry .search-item', 'option'],
  ['.suggest-btn, .btn-auto-solve, .point-entry .btn-pick-map', 'button'],
  ['.suggest-radius-input, .radec-input-small', 'field'],
  // Changing a plan's setup: what becomes of each mosaic, applied or dropped.
  ['.modal-body > p.text-muted', 'helper'],
  ['.modal-body > .flex.items-center.gap-3:has(> .flex-1.min-w-0)', 'stored-row'],
  ['.modal-body > .flex.items-center.gap-3 > .flex.gap-1 > button', 'segment'],
  // Frames: the stored plans and setups to choose (some greyed out), under their section titles; a mosaic's targets;
  // what the frames panel says with no frame.
  ['.modal-form-body > .flex-col:has(> .uppercase)', null],
  ['.modal-form-body > .flex-col > .uppercase', 'section-header'],
  [
    '.modal-form-body > .flex-col > .grid > .btn-action, .modal-form-body > .btn-action, .modal-form-body > .cursor-not-allowed > .btn-action',
    'option',
  ],
  ['.modal-form-body > .flex-col:has(> .dso-search-wrapper)', 'form-row'],
  ['.dso-search-wrapper ~ .flex-wrap > .tag-chip', 'badge'],
  ['.fov-popup-body > p', 'empty'],
  // Photos: the photo's settings, the repositioning bar, the facts of the selected photo, the photo-info editor, the
  // identify windows' results, the gallery's photo view and its panel.
  ['.photo-selected-card, .photo-search-item, .zorder-item', 'stored-row'],
  ['.photo-gear-popup', 'popover'],
  ['.photo-gear-popup .gear-popup-section', 'slider-row'],
  ['.draw-order-search-input', 'field'],
  ['.draw-order-overlap-toggle', 'check-row'],
  ['.draw-order-empty', 'empty'],
  [
    '.gear-popup-action-btn, .manual-mirror-btn, .integration-add-btn, .gallery-zoom-text',
    'button',
  ],
  ['.manual-toolbar', 'toolbar'],
  ['.manual-toolbar-item', 'slider-row'],
  ['.meta-editor-modal', 'dialog'],
  ['.gallery-detail-close', 'close-button'],
  [
    '.gallery-zoom-btn, .gallery-cinematic-close, .gallery-detail-toggle-btn, .integration-filter-clear',
    'icon-button',
  ],
  ['.gallery-filter-search-input', 'field'],
  ['.gallery-filter-bar', 'toolbar'],
  ['.sheet-section, [data-test=photo-facts]', 'fold'],
  ['[data-test=photo-facts-wide]', 'fact'],
  ['[data-test=photo-facts-exposure], [data-test=row-exposure]', 'line'],
  ['[data-test=photo-facts-filter]', 'badge'],
  ['[data-test=row-no-exposure], [data-test=no-integration]', 'empty'],
  ['.integration-row', 'line'],
  // The gallery: its filter menus (a stored item to tick, all of them, the button that clears them, none to list), the
  // window that changes several photos at once, the panel's menus, a row's date picker and an exposure's filter.
  ['.dropdown-panel', 'popover'],
  // The sky map's menus: a kind of point of interest (all its names at once), a way to export the map.
  ['.dropdown-panel > .mb-2 > label.labels-select-all-row', 'pick-row'],
  ['.dropdown-panel > button.search-item', 'option'],
  [
    '.dropdown-panel .dso-toggle-label, .dropdown-panel label.labels-select-all-row:has(> div > input)',
    'pick-row',
  ],
  ['.dropdown-panel label.labels-select-all-row', 'check-row'],
  ['.dropdown-panel .labels-select-all-row > button', 'button'],
  [
    '.dropdown-panel > div.px-6.py-3:not(.flex)',
    (el) => (el.textContent.trim() === '—' ? null : 'empty'),
  ],
  ['.batch-row-check', 'pick-row'],
  ['.modal-form-body--scroll > label > input[type=checkbox]', 'check-row'],
  ['.modal-form-body--scroll > .col-span-3', 'empty'],
  ['.sheet-pop-item', 'option'],
  ['.sheet-fold', 'button'],
  ['.sheet-row .sheet-pop .grid > button', 'day'],
  ['.sheet-row .sheet-pop .sheet-icon-btn', 'icon-button'],
  ['.sheet-ok, .sheet-cancel', (el) => (el.closest('.sheet-row') ? null : 'icon-button')],
  ['.sheet-row .sheet-pop .btn-cancel, .sheet-row .sheet-pop .btn-action', 'button'],
  // Under an open window, the panel is another screen's.
  [
    '[data-test=row-exposure] .target-filter-badge',
    (el) => (el.ownerDocument.querySelector('.modal, .dialog') ? null : 'badge'),
  ],
  ['.sheet-row', (el) => (el.closest('[data-test=photo-facts-wide]') ? null : 'fact')],
  // A row's pen and ✓ ✕ belong to its fact, as in the app.
  ['.sheet-row button', null],
  ['.metadata-field', 'form-row'],
  ['.tag-chips > .tag-chip', 'badge'],
  ['.tag-suggest-item', 'option'],
  ['.flex.items-start:has(> input[type=checkbox])', 'pick-row'],
  // The asteroid window's "Départ", "Arrivée" and "Ajuster la position": words, though drawn as icon buttons.
  ['.asteroid-identify-modal .btn-icon', 'button'],
  // The identify windows' explanations, the line of a date missing, what they say when nothing was found.
  [
    '.asteroid-identify-modal .modal-body > .text-hint, ' +
      '.asteroid-identify-modal .flex.items-center.gap-2 > .text-hint, ' +
      '.asteroid-identify-modal .modal-body > .flex.flex-col.gap-2 > [class*="text-warning"], ' +
      '.comet-identify-modal .modal-body > .text-hint, ' +
      '.comet-identify-modal .flex.items-center.gap-2 > .text-hint, ' +
      '.comet-identify-modal .modal-body > .flex.flex-col.gap-2 > [class*="text-warning"], ' +
      '.supernova-identify-modal .modal-body > .text-hint, ' +
      '.supernova-identify-modal .flex.items-center.gap-2 > .text-hint, ' +
      '.supernova-identify-modal .modal-body > .flex.flex-col.gap-2 > [class*="text-warning"], ' +
      '.poi-add-modal .modal-body > .text-hint, ' +
      '.poi-add-modal .flex.items-center.gap-2 > .text-hint, ' +
      '.poi-add-modal .modal-body > .flex.flex-col.gap-2 > [class*="text-warning"]',
    'helper',
  ],
  [
    '.asteroid-identify-modal .modal-body > .flex.flex-col > .text-hint:first-child, ' +
      '.comet-identify-modal .modal-body > .flex.flex-col > .text-hint:first-child, ' +
      '.supernova-identify-modal .modal-body > .flex.flex-col > .text-hint:first-child',
    'empty',
  ],
  ['.photo-item-chips > .tag-chip', 'badge'],
  // The map: its tabs, the side panel, the buttons over the sky.
  ['.view-tab', 'tab'],
  ['.sidebar-section-header', 'fold'],
  ['.panel-settings-btn, #toggle-panel, .sky-rotation-btn, .search-clear-btn', 'icon-button'],
  ['.sky-time-readout', 'button'],
  ['.star-search-input', 'field'],
  ['.dso-toggle-label', 'check-row'],
  ['.display-controls-mag-row:has(> input[type=range])', 'slider-row'],
  ['.hemisphere-row, .display-controls-mag-row:has(> select)', 'form-row'],
  ['.hemisphere-btn', 'segment'],
  // The keyboard shortcuts: an action, its keys, its two buttons; a new version's two numbers.
  [
    '.modal-body section > h3, .modal-body section > .grid > span:has(> [aria-hidden])',
    'section-header',
  ],
  ['.modal-body section > .grid > span.relative', 'badge'],
  ['.modal-body section > .grid > span:has(> .btn-icon)', 'row-buttons'],
  ['.modal-body > p.text-dim', 'helper'],
  ['.modal-body .flex-col:has(> .uppercase)', 'fact'],
  // The statistics: back to the catalogues; a catalogue or a constellation and its bar.
  ['.modal-header > div .modal-close', 'icon-button'],
  ['.modal-body button:has(> .progress-track)', 'count-row'],
  ['.modal-body span:has(> #stats-catalog-sort)', 'form-row'],
  ['.modal-body .input-base', 'field'],
  ['.modal-close', 'close-button'],
  [
    '.targets-outside-title, .settings-section-label, .export-options-label, .privacy-warning-title, .credits-section-label',
    'section-header',
  ],
  // The answer of a solver's check, its fold included.
  ['.probe-status-line', 'status'],
  ['.probe-status-line *', null],
  ['.settings-field', 'form-row'],
  ['.settings-field-input', (el) => (el.localName === 'select' ? 'select' : 'field')],
  // The "i" of the search form's setup is part of its line.
  ['.targets-form-row > .targets-label > .hints-info-icon', null],
  ['.hints-info-icon', 'icon-button'],
  ['.upload-progress', 'progress'],
  ['.about-features-list, .dialog > ul', 'list'],
  ['.about-meta-row', 'fact'],
  ['.dep-row', 'credit'],
  ['.dep-detail > a', 'link'],
  ['.dep-detail > .tag-chip-sm', 'badge'],
  // A list of stored items to tick; a setup to restore has its own choices inside.
  [
    '.export-photo-row',
    (el) =>
      el.localName === 'div'
        ? 'setup-row'
        : el.querySelector('input[type=radio]')
          ? 'segment'
          : 'pick-row',
  ],
  ['div.export-photo-row input[type=checkbox]', 'check-row'],
  ['div.export-photo-row .tag-input', 'field'],
  ['div.export-photo-row span.text-secondary', 'helper'],
  ['.modal-body > .flex > span.text-secondary.flex-1', 'file-name'],
  ['.export-checkbox-row, .export-select-all-row, .settings-checkbox-label', 'check-row'],
  // A plan: its title line (its name, count, buttons), its night, setup and observatory, the live card and its alerts,
  // a target or a mosaic of its list, and the observation windows under a chart.
  ['.targets-plan-section', 'stored-row'],
  ['.targets-plan-section > summary', 'section-header'],
  ['.targets-plan-section > summary input', 'field'],
  ['.targets-plan-section > summary .tag-chip', 'badge'],
  ['.targets-plan-section > summary span.text-small', 'helper'],
  ['.targets-plan-body > .flex-wrap > div.flex:has(> label)', 'form-row'],
  ['.targets-plan-body > .status-warn > span', 'helper'],
  ['.targets-plan-body .uppercase.tracking-wide', 'section-header'],
  ['.targets-plan-body div.rounded-md:has(> .uppercase)', 'form-row'],
  ['.targets-plan-body [role=progressbar]', 'progress'],
  ['.targets-plan-body label.flex:has(> select)', 'form-row'],
  ['.targets-plan-body .divide-y > div', 'target-card'],
  ['.targets-plan-body .flex:has(> .hints-info-icon) > div', 'helper'],
  ['.obs-window-time-group', 'form-row'],
  ['.obs-window-iconbtn', 'icon-button'],
  // The room kept above a plan's charts for its rows' buttons: no button.
  ['.btn-icon.invisible', null],
  ['.obs-window-frame', 'field'],
  ['.obs-window-duration', 'helper'],
  ['.obs-window-filter', 'field'],
  ['.obs-window-filter *', null],
  ['summary', 'fold'],
  // The line of the three "Exclure…" boxes has no label: its boxes stand by themselves.
  [
    '.targets-form-row',
    (el) => (el.querySelector(':scope > .targets-oversized-chip') ? null : 'form-row'),
  ],
  ['.targets-sort-bar', 'toolbar'],
  // The photo-info editor's and the gallery panel's fields.
  [
    '.tag-input, .notes-textarea, .sheet-input',
    (el) => (el.localName === 'select' ? 'select' : 'field'),
  ],
  ['select', 'select'],
  ['.targets-dms-input, .dialog-input, input.targets-coord-input, input[type=color]', 'field'],
  // A region or a visited sky; none of them; a new region's colour.
  ['.modal-body .flex.items-center:has(> .integration-row-trash)', 'stored-row'],
  ['.modal-body > .text-muted, .modal-body > .flex-col > .text-muted', 'empty'],
  ['.modal-body > div:has(> input[type=color])', 'form-row'],
  // The observatories: a stored one, the form's two columns (labels, then controls), the goto info's cards.
  ['.observatory-row', 'observatory-row'],
  ['.modal .overflow-y-auto > p', 'empty'],
  ['.grid:has(> #obs-lat)', null],
  [
    '.grid:has(> #obs-lat) > label, .grid:has(> #obs-lat) > span',
    (el) => (el.textContent.trim() ? 'section-header' : null),
  ],
  ['.grid:has(> #obs-lat) .text-micro', 'badge'],
  ['.grid:has(> #obs-lat) span.flex-1', 'helper'],
  ['.modal-body > div > span:has(+ ul)', 'section-header'],
  ['.modal-body > div > span + ul', 'list'],
  [
    '.modal-body > div:has(> #goto-obs), .modal-body > div:has(> svg[role=img]), .modal-body > div:has([aria-live])',
    'form-row',
  ],
  ['.modal-body div:has(> [aria-live]), .modal-body dl > div', 'fact'],
  ['.modal-body > div:has([aria-live]) > .col-span-2', 'status'],
  ['.modal-body svg[role=img]', 'chart'],
  // The equipment windows: a field of a form, a setup's name, the plans that use it, a list to tick.
  ['.gear-form-field, .modal-body > div:has(> .dialog-input)', 'form-row'],
  ['.modal-body label:has(+ ul)', 'section-header'],
  ['.modal-body label + ul', 'list'],
  ['.gear-manage-row', 'pick-row'],
  ['.integration-row-trash', 'icon-button'],
  ['.gear-manage-count, .input-error-msg, .gear-required-msg', 'helper'],
  ['.targets-add-gear-btn', 'button'],
  ['.targets-time-menu-item, .plan-picker button', 'option'],
  ['.sheet-pop .grid > button', 'day'],
  ['.bw-filter, .bw-filter--on', 'segment'],
  ['.btn-icon, .sheet-icon-btn, .gallery-carousel-btn', 'icon-button'],
  [
    '.targets-pagination-btn, .targets-loc-btn, .targets-generate-btn, .targets-time-input, .targets-coord-input, .display-controls-btn, .btn-cancel, .btn-action, .btn-confirm, .btn-danger, .settings-legal-btn',
    'button',
  ],
  ['.targets-type-chip', 'check-chip'],
  [
    '.fov-popup-select-all-row, label:has(> .gear-manage-checkbox), .fov-popup-setup-row > input',
    'check-row',
  ],
  [
    '.targets-const-count, .targets-darkness-line, .targets-pagination-info, .targets-form-row div.rounded-md.px-4, .targets-form-row span.self-center, .modal-header .text-small.text-dim, .settings-mono-hint, .settings-field > .text-dim-xs, .settings-save-status, .import-backup-warning, .export-size-info, .dialog-message, .modal .text-para, .credits-section-intro',
    'helper',
  ],
  // Empty with no setup chosen.
  ['.targets-fov-hint', (el) => (el.textContent.trim() ? 'helper' : null)],
  ['.targets-empty', 'empty'],
  [
    '.target-meta-item, .target-integration-total, .targets-sort-bar .items-baseline, .modal .flex-col.leading-tight, .targets-plan-body .flex-col.leading-tight',
    'fact',
  ],
  ['.target-card-type, .target-card-const, .targets-card-mosaic, .targets-card-warn', 'badge'],
  ['.target-card-rating', 'rating'],
  ['.target-card', 'target-card'],
  ['.fov-popup-setup-row', 'frame-row'],
  ['.target-filter-row', 'line'],
  ['.flex:has(> .plan-chart-box)', 'chart'],
];

// What lies over the page: with one open, the page under it is another screen's (tests/journeys/lib/pieces-desktop.mjs).
const OVER =
  '.modal, .dialog, .fov-popup, .plan-picker, .hints-info-tooltip, .submission-selection-modal';

export const DESK = {
  kinds: DESK_PIECE_KINDS,
  holders: Object.entries(DESK_PIECE_KINDS)
    .filter(([, k]) => k.holds)
    .map(([name]) => name),
  kindOf(el) {
    for (const [selector, kind] of RULES)
      if (el.matches(selector)) return typeof kind === 'function' ? kind(el) : kind;
    return null;
  },
  /** Whether an element is one the board shows over its page: not hidden, not in a list that is closed. */
  scope(el) {
    if (el.closest('.hidden, .targets-time-menu:not(.open)')) return false;
    return !!el.closest(`${OVER}, .toast`) || !el.ownerDocument.querySelector(OVER);
  },
  /** Whether it is out of sight in a fold that is closed (a plan folded): a piece as in the app, never named. */
  unseen(el) {
    return !!el.closest('details:not([open]) > :not(summary)');
  },
};
