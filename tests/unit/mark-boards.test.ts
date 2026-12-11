import { describe, expect, it } from 'vitest';
import {
  frenchTexts,
  keysOfText,
  markBoard,
  piecesToNameFrom,
  startTags,
} from '../../scripts/mark-boards.mjs';

const texts = frenchTexts({
  targets: { formTitle: 'Paramètres de recherche', typeFilter: "Types d'objets" },
  mobile: {
    gear: 'Équipement',
    fieldAria: '{name} : {value}',
    nTypes: '{n} types',
    reset: 'Réinitialiser',
    removeRow: "Supprimer la ligne d'intégration",
    removeAny: 'Supprimer {name}',
  },
  other: { reset: 'Réinitialiser' },
});

const board = (body: string) =>
  `<!doctype html><html lang="fr"><head><title>B</title><style>.a>b{}</style></head><body><div id="root">${body}</div></body></html>`;

describe('mark-boards', () => {
  it('finds the start tags of a source, past styles and comments', () => {
    const source = '<div a="x>y"><!-- <p> --><style>p>b{}</style><br/></div>';
    expect(startTags(source).map((t) => t.name)).toEqual(['div', 'style', 'br']);
    // A quote left in a value (an inch sign) does not open another value, as in a browser.
    expect(startTags('<b title="8"">x</b><i>y</i>').map((t) => t.name)).toEqual(['b', 'i']);
  });

  it('reads the key a text shows, through the pattern that holds it', () => {
    expect(keysOfText('Paramètres de recherche', texts)).toEqual(['targets.formTitle']);
    expect(keysOfText('Équipement : Newton 200', texts)).toEqual(['mobile.gear']);
    expect(keysOfText('15 types', texts)).toEqual(['mobile.nTypes']);
    expect(keysOfText('Réinitialiser', texts)).toEqual(['mobile.reset', 'other.reset']);
    // A text followed by an item's number is that text's, not a looser pattern's.
    expect(keysOfText("Supprimer la ligne d'intégration 2", texts)).toEqual(['mobile.removeRow']);
    expect(keysOfText('Supprimer le champ Gain', texts)).toEqual(['mobile.removeAny']);
  });

  it('marks the pieces, names them and writes the marks into the source only', () => {
    const source = board(
      '<header class="mob-topbar"><button class="mob-icon-btn" aria-label="Paramètres de recherche"></button></header>' +
        '<button class="mob-row"><span class="mob-row-title">Nébuleuse du Cocon</span><span class="mob-meta"><span>IC5146</span>' +
        '<span class="mob-badge mob-badge--type">Nébuleuse</span></span></button>' +
        '<label class="mob-row"><span class="mob-row-title">Messier</span><input class="mob-check" type="checkbox"></label>',
    );
    const appPieces = [
      [{ kind: 'check-row', key: null, value: 'M', record: null, texts: ['Messier'] }],
    ];
    const marked = markBoard(source, { appPieces, texts, objects: new Set(['IC5146']) });
    expect(marked.problems).toEqual([]);
    expect(marked.source).toContain(
      '<button class="mob-icon-btn" aria-label="Paramètres de recherche" data-piece="topbar-button" data-key="targets.formTitle">',
    );
    expect(marked.source).toContain(
      // A record by its place, never by its data: a board's marks name no test data.
      '<button class="mob-row" data-piece="row" data-record="1">',
    );
    expect(marked.source).toContain(
      '<span class="mob-badge mob-badge--type" data-piece="badge" data-value="type">',
    );
    expect(marked.source).toContain(
      '<label class="mob-row" data-piece="check-row" data-value="M">',
    );
    // Marked again: the same source, not twice the marks.
    expect(
      markBoard(marked.source, { appPieces, texts, objects: new Set(['IC5146']) }).source,
    ).toBe(marked.source);
  });

  it('takes the name off two pieces of one place named alike, and marks a live card as its own piece', () => {
    const source = board(
      '<div class="mob-row mob-live-card"><span class="mob-row-title">Pléiades</span></div>' +
        '<button class="mob-row"><span class="mob-row-title">Pléiades</span></button>' +
        '<button class="mob-row"><span class="mob-row-title">Pléiades</span><span class="mob-row-sub">02:00</span></button>',
    );
    const appPieces = [
      [{ kind: 'row', key: null, value: null, record: 'pe-1', texts: ['Pléiades'] }],
    ];
    const marked = markBoard(source, { appPieces, texts, objects: new Set() });
    expect(marked.source).toContain('<div class="mob-row mob-live-card" data-piece="live-card">');
    expect(marked.source).not.toContain('data-record="pe-1"');
    expect(marked.problems.filter((p: string) => p.includes('deux fois'))).toHaveLength(2);
  });

  it('keeps a record the board has when the app shows it here, though two rows share a name', () => {
    const source = board(
      '<button class="mob-row" data-record="pe-2"><span class="mob-row-title">Orion</span></button>' +
        '<button class="mob-row" data-record="pe-1"><span class="mob-row-title">Orion</span></button>',
    );
    const appPieces = [
      [
        { kind: 'row', key: null, value: null, record: 'pe-1', texts: ['Orion'] },
        { kind: 'row', key: null, value: null, record: 'pe-2', texts: ['Orion'] },
      ],
    ];
    const marked = markBoard(source, { appPieces, texts, objects: new Set() });
    expect(marked.problems).toEqual([]);
    // Each row its record, written as its place.
    expect(marked.source).toContain('<button class="mob-row" data-piece="row" data-record="1">');
    expect(marked.source).toContain('<button class="mob-row" data-piece="row" data-record="2">');
    expect(marked.source).not.toContain('pe-');
  });

  it('names an item of a list by its words where the app names each by its own words', () => {
    const result = (name: string) =>
      `<label class="mob-row"><span class="mob-row-title">${name}</span><span class="mob-row-sub">Mag 20</span>` +
      `<input class="mob-check" type="checkbox" aria-label="Réinitialiser"></label>`;
    const source = board(result('(1685) Toro') + result('(2204) Lyyli'));
    const row = (record: string) => ({
      kind: 'check-row',
      id: record,
      key: null,
      value: null,
      record,
      texts: [record, 'Mag 21'],
    });
    const marked = markBoard(source, {
      appPieces: [[row('2022 CA38'), row('2023 TA162')]],
      texts,
      objects: new Set(),
    });
    expect(marked.problems).toEqual([]);
    expect(marked.source).toContain('data-piece="check-row" data-record="1"');
    expect(marked.source).toContain('data-piece="check-row" data-record="2"');
    expect(marked.source).not.toContain('Toro"');
    expect(marked.source).not.toContain('data-key="mobile.reset"');
  });

  it('names a piece after the app piece whose text comes from the same translation', () => {
    const source = board(
      '<button class="mob-btn"><span class="mob-btn-label">2 types</span></button>',
    );
    const appPieces = [
      [
        {
          kind: 'button',
          id: 'targets.typeFilter',
          path: '',
          key: null,
          value: null,
          record: null,
          texts: ['15 types'],
        },
      ],
    ];
    const marked = markBoard(source, { appPieces, texts, objects: new Set() });
    expect(marked.problems).toEqual([]);
    expect(marked.source).toContain('data-piece="button" data-key="targets.typeFilter"');
  });

  it('names a lone search box after the lone one of the app, and its clear button as part of it', () => {
    const appPieces = [
      [
        {
          kind: 'search',
          id: 'search.placeholder',
          path: '',
          key: null,
          value: null,
          record: null,
          texts: ['Rechercher étoile ou DSO…'],
        },
      ],
    ];
    const search =
      '<div class="mob-search-wrap"><input class="mob-search" aria-label="Rechercher étoile ou DSO" value="M13">' +
      '<button class="mob-search-clear" aria-label="Effacer la recherche"></button></div>';
    const one = markBoard(board(search), { appPieces, texts, objects: new Set() });
    expect(one.problems).toEqual([]);
    expect(one.source).toContain('data-piece="search" data-key="search.placeholder"');
    const two = markBoard(board(search + search), { appPieces, texts, objects: new Set() });
    expect(two.source).not.toContain('data-key="search.placeholder"');
  });

  it("writes the text's key on the second piece of one text in its holder, not its place", () => {
    const row =
      '<label class="mob-row"><input class="mob-switch" type="checkbox" role="switch"><span>Auto</span></label>';
    const app = (id: string) => ({
      kind: 'switch-row',
      id,
      path: '',
      key: 'display.autoDensity',
      value: null,
      record: null,
      texts: ['Auto'],
    });
    const out = markBoard(board(row + row), {
      appPieces: [[app('display.autoDensity'), app('display.autoDensity#2')]],
      texts: frenchTexts({ display: { autoDensity: 'Auto' } }),
      objects: new Set(),
    });
    expect(out.problems).toEqual([]);
    expect(out.source.match(/data-key="display.autoDensity"/g)).toHaveLength(2);
  });

  it("marks a list's drag handles, each named by the place of the row it moves", () => {
    const entry = (id: string) =>
      `<div class="mob-entry-line"><button class="mob-drag" aria-label="Déplacer ${id}"></button>` +
      `<div class="mob-row" data-record="${id}"><span>${id}</span></div></div>`;
    const appRow = (id: string) => ({
      kind: 'row',
      id,
      path: 'sheet',
      key: null,
      value: null,
      record: id,
      texts: [id],
    });
    const out = markBoard(
      board(`<section class="mob-sheet">${entry('M31') + entry('M33')}</section>`),
      {
        appPieces: [[appRow('M31'), appRow('M33')]],
        texts,
        objects: new Set(),
      },
    );
    expect(out.problems.filter((p) => /drag|sans marque/.test(p))).toEqual([]);
    expect(out.source).toContain(
      'class="mob-drag" aria-label="Déplacer M31" data-piece="drag-handle" data-record="1"',
    );
    expect(out.source).toContain(
      'class="mob-drag" aria-label="Déplacer M33" data-piece="drag-handle" data-record="2"',
    );
  });

  it('names the one piece showing only data after the one of the app, never two', () => {
    const dateButton = (text: string) =>
      `<button class="mob-btn"><span class="mob-btn-label">${text}</span></button>`;
    const appPieces = [
      [
        {
          kind: 'button',
          id: 'mobile.sky.dateField',
          path: '',
          key: 'mobile.sky.dateField',
          value: null,
          record: null,
          texts: ['2026-11-28 21:30', 'Date et heure, régler : 2026-11-28 21:30'],
        },
      ],
    ];
    const one = markBoard(board(dateButton('2026-10-03 22:15 · ×60')), {
      appPieces,
      texts,
      objects: new Set(),
    });
    expect(one.problems).toEqual([]);
    expect(one.source).toContain('data-piece="button" data-key="mobile.sky.dateField"');
    // Two such pieces on the board: which is which cannot be told, nothing is named.
    const two = markBoard(board(dateButton('2026-10-03') + dateButton('22:15')), {
      appPieces,
      texts,
      objects: new Set(),
    });
    expect(two.source).not.toContain('data-key="mobile.sky.dateField"');
    // Not on this screen of the app: named after the app's other screens, which all name it one way.
    const elsewhere = markBoard(board(dateButton('2026-10-03 22:15')), {
      appPieces: [[], appPieces[0]],
      texts,
      objects: new Set(),
    });
    expect(elsewhere.source).toContain('data-key="mobile.sky.dateField"');
  });

  it('marks repeated lines by their place, the photo as a drawing, and a native list as a button', () => {
    const source = board(
      '<div class="mob-stage"><button class="mob-marker"><span>A</span></button></div>' +
        '<div class="mob-integration"><input class="mob-field" aria-label="Poses"></div>' +
        '<div class="mob-field-row"><input class="mob-field" aria-label="Poses"></div>' +
        '<div class="mob-integration"><input class="mob-field" aria-label="Poses"></div>' +
        '<div class="mob-add-row"><select class="mob-select"></select></div>',
    );
    const appPieces = [
      [{ kind: 'field', id: 'x.frames', value: null, record: null, texts: ['Poses'] }],
    ];
    const marked = markBoard(source, { appPieces, texts, objects: new Set() });
    expect(marked.source).toContain('<div class="mob-stage" data-piece="photo">');
    expect(marked.source.match(/data-piece="line"/g)).toHaveLength(4);
    // The same field in each line is no field twice in one place; the marker is part of the drawing; the native list
    // of the add line is a dropdown button (unnamed here: the app shows none).
    expect(marked.source).toContain('<select class="mob-select" data-piece="button">');
    expect(marked.problems).toEqual(['button «  » : sans id']);
  });

  it('looks for no key for a badge showing data the app shows in a badge of that kind with none', () => {
    // "Équipement" is a translation's words too (mobile.gear): shown by the app with no key, it gets none.
    const badge = (text: string) => board(`<span class="mob-badge mob-badge--type">${text}</span>`);
    const appPieces = [
      [
        {
          kind: 'badge',
          id: 'adjusted=type',
          value: 'type',
          record: null,
          key: 'adjusted',
          texts: ['Ajusté'],
        },
      ],
      [{ kind: 'badge', id: 'type', value: 'type', record: null, key: null, texts: ['SN Ia'] }],
      [
        {
          kind: 'badge',
          id: 'type',
          value: 'type',
          record: null,
          key: null,
          texts: ['Équipement'],
        },
      ],
    ];
    for (const text of ['SN Ia', 'Équipement']) {
      const marked = markBoard(badge(text), { appPieces, texts, objects: new Set() });
      expect(marked.source).toContain(
        `<span class="mob-badge mob-badge--type" data-piece="badge" data-value="type">${text}</span>`,
      );
      expect(marked.problems).toEqual([]);
    }
  });

  it('reads the key of a text written with a straight apostrophe where the translation has a curly one', () => {
    const own = frenchTexts({ comet: { nearbyHint: 'Si vous attendiez l’une de ces comètes' } });
    expect(keysOfText("Si vous attendiez l'une de ces comètes", own)).toEqual(['comet.nearbyHint']);
  });

  it('marks the swipe dots of a pager', () => {
    const source = board(
      '<div class="mob-pager"><div class="mob-pager-track"></div><div class="mob-pager-dots" role="img"><span class="mob-pager-dot"></span></div></div>',
    );
    const marked = markBoard(source, { appPieces: [], texts, objects: new Set() });
    expect(marked.source).toContain(
      '<div class="mob-pager-dots" role="img" data-piece="pager-dots">',
    );
    expect(marked.problems).toEqual([]);
  });

  it('names the unnamed pieces of a line in order, after the app line of the same id', () => {
    const source = board(
      '<div class="mob-integration"><input class="mob-field" aria-label="Poses, ligne 1">' +
        '<input class="mob-field" aria-label="Secondes, ligne 1"></div>',
    );
    const field = (id: string, holderId: string) => ({
      kind: 'field',
      id,
      holder: 'line',
      holderId,
      value: null,
      record: null,
      texts: ['autre nom'],
    });
    const appPieces = [
      [
        { kind: 'line', id: 'mob-integration-1', value: null, record: null, texts: [] },
        field('x.frames', 'mob-integration-1'),
        field('x.seconds', 'mob-integration-1'),
        field('x.frames', 'mob-integration-2'),
      ],
    ];
    const marked = markBoard(source, { appPieces, texts, objects: new Set() });
    expect(marked.problems).toEqual([]);
    expect(marked.source).toContain(
      'aria-label="Poses, ligne 1" data-piece="field" data-key="x.frames"',
    );
    expect(marked.source).toContain(
      'aria-label="Secondes, ligne 1" data-piece="field" data-key="x.seconds"',
    );
  });

  it('pairs what is left of a line after its named pieces, and settles a key by any app piece', () => {
    const source = board(
      '<div class="mob-add-row"><select class="mob-select" aria-label="Un champ"></select>' +
        '<button class="mob-btn" aria-label="Réinitialiser"></button></div>' +
        '<div class="mob-facts"><div class="mob-fact"><span class="mob-fact-label">Réinitialiser</span></div></div>',
    );
    const inLine = (id: string, texts: string[]) => ({
      kind: 'button',
      id,
      holder: 'line',
      holderId: 'mob-add-row-1',
      value: null,
      record: null,
      texts,
    });
    const appPieces = [
      [
        { kind: 'line', id: 'mob-add-row-1', value: null, record: null, texts: [] },
        inLine('x.placeholder', ['Un champ…']),
        inLine('mobile.reset', ['Réinitialiser']),
      ],
    ];
    const marked = markBoard(source, { appPieces, texts, objects: new Set() });
    expect(marked.problems).toEqual([]);
    expect(marked.source).toContain(
      '<select class="mob-select" aria-label="Un champ" data-piece="button" data-key="x.placeholder">',
    );
    // The fact's words are two keys' texts; the app's button settles which one: the only one the app uses.
    expect(marked.source).toContain(
      '<div class="mob-fact" data-piece="fact" data-key="mobile.reset">',
    );
  });

  it("names a badge without a kind class by the record of the app's badge of its name", () => {
    const marked = markBoard(board('<span class="mob-badge filter-ha">Ha</span>'), {
      appPieces: [[{ kind: 'badge', id: 'Ha', value: null, record: 'Ha', texts: ['Ha'] }]],
      texts,
      objects: new Set(),
    });
    expect(marked.problems).toEqual([]);
    expect(marked.source).toContain(
      '<span class="mob-badge filter-ha" data-piece="badge" data-record="1">',
    );
  });

  it('guesses no key when the app uses more than one of the keys a text shows', () => {
    const marked = markBoard(
      board(
        '<div class="mob-facts"><div class="mob-fact"><span class="mob-fact-label">Réinitialiser</span></div></div>',
      ),
      {
        appPieces: [
          [{ kind: 'button', id: 'mobile.reset', value: null, record: null, texts: ['x'] }],
          [{ kind: 'row', id: 'other.reset', value: null, record: null, texts: ['y'] }],
        ],
        texts,
        objects: new Set(),
      },
    );
    expect(marked.problems).toEqual([
      'fact « Réinitialiser » : texte de plusieurs clés (mobile.reset, other.reset)',
      'fact « Réinitialiser » : sans id',
    ]);
  });

  it('names from the screens drawn, then the screens they open from, then every screen', () => {
    const p = (id: string) => ({
      kind: 'button',
      id,
      value: null,
      record: null,
      texts: ['Annuler'],
    });
    const dump = {
      edit: { title: 'E', pieces: [p('gallery.cancelEdit')] },
      'edit.filter': { title: 'F', pieces: [] },
      asteroid: { title: 'A', pieces: [p('modal.cancel')] },
    };
    const fromOf = new Map([
      ['edit.filter', 'edit'],
      ['edit', 'photo'],
    ]);
    const groups = piecesToNameFrom([{ id: 'edit.filter', ...dump['edit.filter'] }], dump, fromOf);
    expect(groups.map((g: { id: string }[]) => g.map((x) => x.id))).toEqual([
      [],
      ['gallery.cancelEdit'],
      ['gallery.cancelEdit', 'modal.cancel'],
    ]);
    const marked = markBoard(
      board('<button class="mob-btn"><span class="mob-btn-label">Annuler</span></button>'),
      { appPieces: groups, texts, objects: new Set() },
    );
    expect(marked.problems).toEqual([]);
    expect(marked.source).toContain('data-key="gallery.cancelEdit"');
  });

  it('lists a text of two keys the app does not settle, and an unmarked control', () => {
    const source = board(
      '<button class="mob-btn"><span class="mob-btn-label">Réinitialiser</span></button><button>?</button>',
    );
    const marked = markBoard(source, { appPieces: [[]], texts, objects: new Set() });
    expect(marked.problems).toEqual([
      'button « Réinitialiser » : texte de plusieurs clés (mobile.reset, other.reset)',
      'button « Réinitialiser » : sans id',
      '<button.> sans marque',
    ]);
  });
});
