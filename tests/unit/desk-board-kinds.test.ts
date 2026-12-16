import { describe, expect, it } from 'vitest';
import { DESK } from '../../scripts/desk-board-kinds.mjs';

/** The kind each element matching `selector` gets on a board holding `html`. */
function kindsOf(html: string, selector: string): (string | null)[] {
  document.body.innerHTML = html;
  return [...document.querySelectorAll(selector)].map((el) => DESK.kindOf(el));
}

describe('the desktop boards of the plans', () => {
  const plan =
    '<details class="targets-plan-section" open><summary class="flex">' +
    '<span class="flex-1"><span class="text-sub">Nuit d’hiver</span><span class="text-dim text-small">(6 objets)</span>' +
    '<span class="tag-chip status-warn">Date passée</span></span>' +
    '<button class="btn-icon target-icon-btn" title="Renommer le plan"></button></summary>' +
    '<div class="targets-plan-body">' +
    '<div class="flex flex-col gap-3"><div class="flex flex-col gap-1.5 rounded-md">' +
    '<div class="text-small uppercase tracking-wide">En cours</div><div role="progressbar"></div>' +
    '<button class="display-controls-btn">Arrêter</button></div>' +
    '<label class="flex items-center gap-2"><span>Minutes</span><select></select></label></div>' +
    '<div class="flex flex-wrap"><div class="flex items-center gap-2"><label>Setup</label><select></select></div></div>' +
    '<div class="status-warn rounded-md"><span>La nuit est passée</span><button class="display-controls-btn">Archiver</button></div>' +
    '<div class="flex flex-col"><div class="flex flex-col divide-y"><div class="flex items-start">' +
    '<div class="flex items-center gap-2"><div class="text-body">4 panneaux</div><span class="hints-info-icon">ℹ</span></div>' +
    '<div class="obs-window-toolbar"><button class="btn-icon obs-window-add">+ Fenêtre</button>' +
    '<div class="obs-window-row contents"><input type="color"><div class="tag-input-wrap obs-window-filter"><input class="tag-input"></div>' +
    '<div class="obs-window-time-group"><span>de</span><button class="targets-time-input">22:00</button></div>' +
    '<span class="obs-window-duration">1 h</span><input class="tag-input integration-input obs-window-frame">' +
    '<button class="btn-icon--active obs-window-iconbtn obs-window-link"></button></div></div>' +
    '</div></div></div></div></details>';

  it('marks a plan’s title line, its rows, its live card and its observation windows', () => {
    const at = (selector: string) => kindsOf(plan, selector);
    expect(at('details, summary')).toEqual(['stored-row', 'section-header']);
    expect(at('summary .text-small, summary .tag-chip')).toEqual(['helper', 'badge']);
    expect(at('.rounded-md:has(> .uppercase), .uppercase, [role=progressbar]')).toEqual([
      'form-row',
      'section-header',
      'progress',
    ]);
    expect(at('label.flex, .flex-wrap > div')).toEqual(['form-row', 'form-row']);
    expect(at('.status-warn > span')).toEqual(['helper']);
    expect(at('.divide-y > div, .text-body, .hints-info-icon')).toEqual([
      'target-card',
      'helper',
      'icon-button',
    ]);
    expect(
      at(
        '.obs-window-add, input[type=color], .obs-window-filter, .obs-window-filter input, .obs-window-time-group, .obs-window-duration, .obs-window-frame, .obs-window-link',
      ),
    ).toEqual([
      'icon-button',
      'field',
      'field',
      null,
      'form-row',
      'helper',
      'field',
      'icon-button',
    ]);
  });

  it('marks a mosaic’s panels and the choice made for each mosaic when the setup changes', () => {
    expect(
      kindsOf(
        '<div class="hints-info-tooltip"><h3>Détails des panneaux</h3><table><thead><tr><th>Panneau</th></tr></thead>' +
          '<tbody><tr><td>1</td></tr></tbody></table></div>',
        '.hints-info-tooltip, h3, tr',
      ),
    ).toEqual(['popover', 'section-header', 'section-header', 'line']);
    expect(
      kindsOf(
        '<div class="modal"><div class="modal-body"><p class="text-small text-muted">Choisir</p>' +
          '<div class="flex items-center gap-3"><div class="flex-1 min-w-0">M31</div>' +
          '<div class="flex gap-1"><button class="btn-icon">Appliquer</button><button class="btn-icon--danger-active">Supprimer</button></div></div></div></div>',
        'p, .gap-3, .gap-1 > button',
      ),
    ).toEqual(['helper', 'stored-row', 'segment', 'segment']);
  });
});

describe('the desktop boards of the frames', () => {
  it('marks the plans and setups to choose under their titles, a greyed-out plan included', () => {
    expect(
      kindsOf(
        '<div class="modal"><div class="modal-body modal-form-body"><div class="flex flex-col gap-2">' +
          '<div class="text-small text-label uppercase">Ajouter à un plan</div>' +
          '<div class="grid gap-2"><button class="btn-action">Nuit d’hiver</button></div>' +
          '<button class="btn-cancel self-start">+ Nouveau plan</button></div></div></div>',
        '.modal-form-body > div, .uppercase, .btn-action, .btn-cancel',
      ),
    ).toEqual([null, 'section-header', 'option', 'button']);
    expect(
      kindsOf(
        '<div class="modal"><div class="modal-body modal-form-body"><div class="mb-2"><div>M31</div></div>' +
          '<button class="btn-action">Nuit d’hiver</button>' +
          '<div class="cursor-not-allowed"><button class="btn-action opacity-50" disabled>Nuit passée</button></div></div></div>',
        '.btn-action',
      ),
    ).toEqual(['option', 'option']);
  });

  it('marks a mosaic’s target line and its chosen objects, and the empty frames panel', () => {
    expect(
      kindsOf(
        '<div class="modal"><div class="modal-body modal-form-body flex flex-col gap-3">' +
          '<div class="flex flex-col gap-1"><label>Cible</label><div class="dso-search-wrapper">' +
          '<input class="star-search-input"></div><div class="flex flex-wrap gap-1"><span class="tag-chip">M42' +
          '<button class="tag-chip-remove">×</button></span></div></div></div></div>',
        '.modal-form-body > div, .star-search-input, .tag-chip',
      ),
    ).toEqual(['form-row', 'field', 'badge']);
    expect(
      kindsOf(
        '<div class="fov-popup"><div class="fov-popup-body"><p>Aucun cadre</p></div></div>',
        'p',
      ),
    ).toEqual(['empty']);
  });
});

describe('the desktop boards of the photos', () => {
  it('marks the photo card, its facts and the photo’s settings, apart from the draw order’s list', () => {
    expect(
      kindsOf(
        '<div class="photo-list-item photo-selected-card"><div class="photo-item-chips"><span class="tag-chip">M31</span></div>' +
          '<div data-test="photo-facts"><button class="sheet-section-toggle">7 nov.</button><div>' +
          '<div class="sheet-row"><span class="sheet-label">Date</span><span class="sheet-value">7 nov.</span></div>' +
          '<div data-test="photo-facts-wide"><div class="sheet-row"><span>Notes</span></div><span>Ciel clair</span></div>' +
          '<div class="contents" data-test="photo-facts-exposure"><span>10 × 60 s</span>' +
          '<span data-test="photo-facts-filter">Ha</span></div></div></div></div>' +
          '<div class="photo-gear-popup"><div class="gear-popup-section"><input class="gear-popup-slider"></div>' +
          '<button class="gear-popup-action-btn">Repositionner</button></div>' +
          '<div class="modal"><div class="gear-popup-section draw-order-filter-section">' +
          '<input class="draw-order-search-input"><label class="draw-order-overlap-toggle"><input type="checkbox"></label></div>' +
          '<div class="gear-popup-section"><div class="zorder-item">Perseus</div></div></div>',
        '.photo-selected-card, .tag-chip, [data-test=photo-facts], .sheet-row, [data-test=photo-facts-wide], [data-test=photo-facts-exposure], [data-test=photo-facts-filter], .gear-popup-section, .gear-popup-action-btn, .draw-order-search-input, .draw-order-overlap-toggle, .zorder-item',
      ),
    ).toEqual([
      'stored-row',
      'badge',
      'fold',
      'fact',
      'fact',
      null,
      'line',
      'badge',
      'slider-row',
      'button',
      null,
      'field',
      'check-row',
      null,
      'stored-row',
    ]);
  });

  it('marks the photo-info editor’s lines, the gallery panel’s rows and their pens as part of their row', () => {
    expect(
      kindsOf(
        '<div class="meta-editor-modal"><div class="metadata-field"><label class="metadata-label">Objets</label>' +
          '<div class="tag-chips"><span class="tag-chip">M31<button class="tag-chip-remove">×</button></span></div>' +
          '<input class="tag-input"></div><div class="metadata-field"><div class="integration-row" data-test="no-integration">' +
          'Aucune</div><div class="integration-row"><input class="tag-input integration-input"></div>' +
          '<button class="integration-add-btn integration-add-row">+ Ajouter des poses</button></div>' +
          '<textarea class="notes-textarea"></textarea></div>' +
          '<section class="sheet-section"><div class="sheet-row" data-test="row-exposure"><span>10 × 60 s</span>' +
          '<button class="sheet-icon-btn">✎</button></div><div class="sheet-row" data-test="row-no-exposure">Aucune</div>' +
          '<select class="sheet-input"></select></section>',
        '.meta-editor-modal, .metadata-field, .tag-chip, .tag-chip-remove, .tag-input, .integration-row, .integration-add-btn, .notes-textarea, .sheet-section, .sheet-row, .sheet-icon-btn, .sheet-input',
      ),
    ).toEqual([
      'dialog',
      'form-row',
      'badge',
      null,
      'field',
      'form-row',
      'empty',
      'line',
      'field',
      'button',
      'field',
      'fold',
      'line',
      null,
      'empty',
      'select',
    ]);
  });

  it('keeps a plan’s filter field unmarked inside its line, as before', () => {
    expect(
      kindsOf(
        '<div class="obs-window-filter"><input class="tag-input"></div>',
        '.obs-window-filter, .tag-input',
      ),
    ).toEqual(['field', null]);
  });

  it('marks the identify windows’ explanations, results, empty answers and the asteroid’s worded buttons', () => {
    expect(
      kindsOf(
        '<div class="modal asteroid-identify-modal"><div class="modal-body modal-form-body--scroll">' +
          '<p class="text-hint m-0">Marquez le début…</p>' +
          '<div class="flex items-center gap-2"><button class="btn-icon">Départ</button><span class="text-hint">Cliquez…</span></div>' +
          '<div class="flex flex-col gap-2"><div class="text-hint">Aucun astéroïde</div>' +
          '<label class="flex items-start gap-3"><input type="checkbox" class="mt-1"><div>2022 CA38</div>' +
          '<button class="btn-icon">Ajuster la position</button></label></div></div></div>' +
          '<div class="modal settings-modal"><div class="modal-body modal-form-body--scroll"><p class="text-hint">Note</p></div></div>',
        '.modal-body, .text-hint, .btn-icon, label',
      ),
    ).toEqual([null, 'helper', 'button', 'helper', 'empty', 'pick-row', 'button', null, null]);
  });
});

describe('the desktop boards of the gallery', () => {
  it('marks a filter menu’s rows to tick, its "tick all", its clear button and its empty line, not the dates’ box', () => {
    expect(
      kindsOf(
        '<div class="dropdown-panel"><div class="labels-select-all-row"><span>Tout afficher</span>' +
          '<button class="bg-transparent">✕ Effacer</button></div>' +
          '<label class="dso-toggle-label labels-select-all-row"><div class="flex"><input type="checkbox"></div></label>' +
          '<label class="labels-select-all-row justify-between"><div class="flex"><input type="checkbox"></div></label>' +
          '<label class="labels-select-all-row"><input type="checkbox"><span>Tout sélectionner</span></label>' +
          '<div class="px-6 py-3 text-muted">Aucune étiquette</div><div class="px-6 py-3 text-muted">—</div>' +
          '<div class="flex gap-4 px-6 py-3"><label>Du<input class="targets-coord-input" type="date"></label></div></div>',
        '.dropdown-panel, .labels-select-all-row, .labels-select-all-row > button, .px-6, input[type=date]',
      ),
    ).toEqual([
      'popover',
      null,
      'button',
      'pick-row',
      'pick-row',
      'check-row',
      'empty',
      null,
      null,
      'field',
    ]);
  });

  it('marks the window for several photos: its photos to tick, "tick all" and nothing to list', () => {
    expect(
      kindsOf(
        '<div class="modal"><div class="modal-form-body--scroll"><label><input type="checkbox"></label>' +
          '<div class="col-span-3">Aucune photo</div><input class="batch-row-check" type="checkbox"></div></div>',
        '.modal-form-body--scroll input, .col-span-3',
      ),
    ).toEqual(['check-row', 'empty', 'pick-row']);
  });

  it('marks the panel’s menus, its fold button, a row’s date picker and an exposure’s filter, none under a window', () => {
    const panel =
      '<section class="sheet-section"><button class="sheet-fold">Réduire</button>' +
      '<div class="sheet-pop"><button class="sheet-pop-item">Offset</button></div>' +
      '<div class="sheet-row"><button class="sheet-icon-btn">✎</button><div class="sheet-pop">' +
      '<button class="sheet-icon-btn">‹</button><div class="grid"><button>31</button></div>' +
      '<button class="btn-cancel">Annuler</button><button class="btn-action">Valider</button>' +
      '<button class="sheet-ok">✓</button></div></div>' +
      '<div class="sheet-row" data-test="row-exposure"><span class="target-filter-badge">Ha</span></div></section>' +
      '<div class="rename"><button class="sheet-ok">✓</button><button class="sheet-cancel">✕</button></div>';
    const selector = 'button, .target-filter-badge';
    expect(kindsOf(panel, selector)).toEqual([
      'button',
      'option',
      null,
      'icon-button',
      'day',
      'button',
      'button',
      null,
      'badge',
      'icon-button',
      'icon-button',
    ]);
    expect(kindsOf(panel + '<div class="modal"></div>', '.target-filter-badge')).toEqual([null]);
  });
});

describe('the desktop boards of adding photos', () => {
  it('marks a photo of the list, its tick and its button, and "tick all"', () => {
    expect(
      kindsOf(
        '<div class="modal batch-modal"><label><input data-test="tick-all" type="checkbox"></label>' +
          '<div class="bw-row--sel"><input type="checkbox"><button>M42</button></div></div>',
        'label, [class^="bw-row"], [class^="bw-row"] > *',
      ),
    ).toEqual(['check-row', 'stored-row', 'check-row', 'button']);
  });

  it('marks the hint, its results and the placement methods with their controls', () => {
    expect(
      kindsOf(
        '<div class="modal batch-modal"><div class="bw-hint"><input class="bw-hint-input">' +
          '<div class="result-item">M42</div></div><div data-test="method-local">' +
          '<select class="bw-method-control"></select><button class="bw-method-control">Résoudre</button></div>' +
          '<button class="btn-icon--danger">✕</button><button class="solve-cancel-btn">✕</button></div>',
        '.bw-hint, .bw-hint *, [data-test], [data-test] *, .btn-icon--danger, .solve-cancel-btn',
      ),
    ).toEqual([
      'form-row',
      'field',
      'option',
      'form-row',
      'select',
      'button',
      'icon-button',
      'icon-button',
    ]);
  });

  it('marks the fields the ticked photos share', () => {
    expect(
      kindsOf(
        '<div data-test="batch-multi-edit"><div class="flex-col"><span class="bw-field-label">Notes</span>' +
          '<select class="input-base"></select><input class="input-base"></div></div>',
        '.flex-col, .input-base',
      ),
    ).toEqual(['form-row', 'select', 'field']);
  });

  it('marks the window that identifies 3 stars: hints, suggestions, points and their controls', () => {
    expect(
      kindsOf(
        '<div class="modal"><div class="solve-hints-section"><button class="hints-clear-btn">✕</button>' +
          '<div class="result-item">M42</div></div><button class="suggest-btn">Suggérer</button>' +
          '<input class="suggest-radius-input"><div class="suggest-list-item">Bételgeuse</div>' +
          '<div class="point-entry"><button class="btn-pick-map">Carte</button><input class="radec-input-small">' +
          '<div class="search-item">Rigel</div></div></div>',
        '.modal *',
      ),
    ).toEqual([
      'form-row',
      'icon-button',
      'option',
      'button',
      'field',
      'option',
      'form-row',
      'button',
      'field',
      'option',
    ]);
  });

  it('marks the window that reuses an online solution: its solutions and its lines of explanation', () => {
    expect(
      kindsOf(
        '<div class="submission-selection-modal"><div class="modal-subtitle">Cliquez</div>' +
          '<button class="submission-item">photo.jpg</button><div class="pagination-info">Page 1 / 1</div></div>',
        '.submission-selection-modal, .submission-selection-modal > *',
      ),
    ).toEqual(['dialog', 'helper', 'pick-row', 'helper']);
  });

  it('leaves a star search result and a delete button outside adding photos unmarked', () => {
    expect(
      kindsOf(
        '<div class="search-item">M42</div><button class="btn-icon--danger">✕</button>',
        'div, button',
      ),
    ).toEqual([null, null]);
  });
});

describe('the desktop boards of the sky map', () => {
  it('marks a kind of point of interest and its names, and the ways to export the map', () => {
    expect(
      kindsOf(
        '<div class="dropdown-panel"><label class="labels-select-all-row"><input type="checkbox"></label>' +
          '<div class="mb-2"><label class="labels-select-all-row"><input type="checkbox"></label>' +
          '<label class="dso-toggle-label labels-select-all-row"><div><input type="checkbox"></div></label></div>' +
          '<button class="search-item">Image PNG</button></div>',
        '.dropdown-panel label, .dropdown-panel button',
      ),
    ).toEqual(['check-row', 'pick-row', 'pick-row', 'option']);
  });
});
