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
