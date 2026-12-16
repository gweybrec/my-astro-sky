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
  settings: { exportRunning: 'Création de la sauvegarde…' },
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
  it('names a row that opens a group by the group, apart from the rows it opens', () => {
    const { source } = markBoard(
      board(
        '<button class="mob-row" aria-expanded="true"><span class="mob-row-title">Cygne</span><span>4 / 104</span></button>' +
          '<div class="mob-row"><span class="mob-row-title">NGC 7000</span></div>',
      ),
      {
        appPieces: [
          [
            {
              kind: 'group-row',
              id: 'Cyg',
              key: null,
              value: 'Cyg',
              record: null,
              path: '',
              texts: ['Cygne', '29 / 67'],
            },
          ],
        ],
        texts,
        objects: new Set(['NGC 7000']),
      },
    );
    expect(source).toContain('data-piece="group-row" data-value="Cyg"');
    expect(source).toContain('data-piece="row" data-record="1"');
  });

  it('names the pieces of a list by their place, even unknown to the app', () => {
    const p = (kind: string, id: string, texts: string[], record: string | null = null) => ({
      kind,
      id,
      key: record ? null : id,
      value: null,
      record,
      path: '',
      texts,
    });
    const { source, problems } = markBoard(
      board(
        '<h3 class="mob-section-header">Mon lieu</h3><h3 class="mob-section-header">Paramètres de recherche</h3>' +
          '<button class="mob-row"><span class="mob-row-title">Deneb</span></button>' +
          '<div class="cat-obj"><span class="mob-row-title">NGC 7000</span></div>' +
          '<div role="group" aria-label="Latitude"><input class="mob-field" aria-label="°"></div>',
      ),
      {
        appPieces: [
          [
            p('section-header', 'observatory.position', ['Position']),
            p('section-header', 'targets.formTitle', ['Paramètres de recherche']),
            p('section-header', 'observatory.sky', ['Ciel']),
            p('row', '2', ['En attente'], '2'),
            p('field', 'observatory.latitude', ['Latitude °']),
          ],
        ],
        texts,
        objects: new Set(),
      },
    );
    expect(problems).toEqual([]);
    // Between the same neighbours as in the app: its "Position" header, not its "Ciel" one.
    expect(source).toContain('data-key="observatory.position">Mon lieu');
    expect(source).toMatch(/data-record="1"><span class="mob-row-title">Deneb/);
    expect(source).toMatch(/data-record="2"><span class="mob-row-title">NGC 7000/);
    expect(source).toContain('data-key="observatory.latitude"');
  });

  it('marks the older photo card with the object written under it', () => {
    const { source: html } = markBoard(
      board(
        '<div class="mob-photo"><button class="mob-photo-tile"><span class="mob-photo-name">a</span></button>' +
          '<span class="mob-photo-id">M31</span></div>',
      ),
      { appPieces: [], texts, objects: new Set() },
    );
    expect(html).toContain('<div class="mob-photo" data-piece="photo-tile"');
    expect(html.match(/data-piece="photo-tile"/g)).toHaveLength(1);
  });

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

  it('marks a catalogue count, and a credit with its links, the licence drawn as a badge', () => {
    const marked = markBoard(
      board(
        '<button class="stat-cat"><span class="m-body">Types d\'objets</span><span>0 / 3</span></button>' +
          '<div class="mob-credit"><span class="mob-row-title">OpenNGC</span><span class="mob-credit-links">' +
          '<a class="mob-link">example.org</a><a class="mob-badge mob-link">CC BY</a></span></div>',
      ),
      {
        appPieces: [
          [
            {
              kind: 'progress-row',
              id: 'targets.typeFilter',
              key: 'targets.typeFilter',
              value: null,
              record: null,
              path: '',
              texts: ["Types d'objets", '0 / 3'],
            },
          ],
        ],
        texts,
        objects: new Set(),
      },
    );
    expect(marked.source).toContain(
      '<button class="stat-cat" data-piece="progress-row" data-key="targets.typeFilter">',
    );
    expect(marked.source).toContain('<div class="mob-credit" data-piece="credit"');
    expect(marked.source).toContain('<a class="mob-link" data-piece="link">');
    expect(marked.source).toContain('<a class="mob-badge mob-link" data-piece="link">');
  });

  it("marks a progress dialog's bar, whatever how far the work is", () => {
    const marked = markBoard(
      board(
        '<div class="mob-dialog" role="alertdialog"><h2>Créer une sauvegarde</h2>' +
          '<div role="progressbar" aria-valuenow="42"><span>Création de la sauvegarde…</span><span>42 %</span></div></div>',
      ),
      {
        appPieces: [
          [
            {
              kind: 'progress-row',
              id: 'settings.exportRunning',
              key: 'settings.exportRunning',
              value: null,
              record: null,
              path: '',
              texts: ['Création de la sauvegarde…', '0 %'],
            },
          ],
        ],
        texts,
        objects: new Set(),
      },
    );
    expect(marked.source).toContain('data-piece="progress-row" data-key="settings.exportRunning"');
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

  it('marks a live card drawn without its class by its large title, and no other row', () => {
    const line = (title: string, more: string) =>
      `<div class="mob-row"><span class="mob-row-body"><span class="mob-row-title ${title}">Pause</span>${more}</span></div>`;
    const actions = '<span class="mob-row-actions"><button class="mob-btn">Arrêter</button></span>';
    const { source } = markBoard(board(line('m-title', actions) + line('m-body', actions)), {
      appPieces: [[]],
      texts,
      objects: new Set(),
    });
    expect(source.match(/data-piece="live-card"/g)).toHaveLength(1);
    expect(source).toContain(
      '<div class="mob-row" data-piece="live-card"><span class="mob-row-body"><span class="mob-row-title m-title">',
    );
    expect(source.match(/data-piece="row"/g)).toHaveLength(1);
  });

  it('names a row without a title by its own sentence, not as one of the records under it', () => {
    const hint = 'Cette nuit est passée : archivez le plan ou choisissez une autre nuit.';
    const key = 'targets.plan.datePassedHint';
    const { source } = markBoard(
      board(
        '<div class="mob-row"><span class="mob-badge mob-badge--warn">Date passée</span>' +
          `<span class="mob-row-sub">${hint}</span><button class="mob-btn">Archiver</button></div>` +
          '<button class="mob-row"><span class="mob-row-title">Pléiades</span></button>',
      ),
      {
        appPieces: [
          [
            { kind: 'row', id: key, value: null, record: null, texts: ['Date passéeCette nuit'] },
            { kind: 'row', key: null, value: null, record: 'pe-1', texts: ['Haltère'] },
          ],
        ],
        texts: frenchTexts(),
        objects: new Set(),
      },
    );
    expect(source).toContain(`<div class="mob-row" data-piece="row" data-key="${key}">`);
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

  it('names a lone search box after the lone one of the app, and its clear button by its label', () => {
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
        {
          kind: 'icon-button',
          id: 'mobile.sky.searchClear',
          path: '',
          key: 'mobile.sky.searchClear',
          value: null,
          record: null,
          texts: ['Effacer la recherche'],
        },
      ],
    ];
    const search =
      '<div class="mob-search-wrap"><input class="mob-search" aria-label="Rechercher étoile ou DSO" value="M13">' +
      '<button class="mob-search-clear" aria-label="Effacer la recherche"></button></div>';
    const one = markBoard(board(search), { appPieces, texts, objects: new Set() });
    expect(one.problems).toEqual([]);
    expect(one.source).toContain('data-piece="search" data-key="search.placeholder"');
    expect(one.source).toContain('data-piece="icon-button" data-key="mobile.sky.searchClear"');
    const two = markBoard(board(search + search), { appPieces, texts, objects: new Set() });
    expect(two.source).not.toContain('data-key="search.placeholder"');
  });

  it("names a button its words cannot name after the app's only one left at its place", () => {
    const app = (id: string, text: string) => ({
      kind: 'icon-button',
      id,
      path: '',
      key: id,
      value: null,
      record: null,
      texts: [text],
    });
    const source = board(
      '<button class="mob-icon-btn" aria-label="Affichage"></button>' +
        '<button class="mob-icon-btn" aria-label="Un ancien nom"></button>',
    );
    const first = app('display.section', 'Affichage');
    const layers = app('mobile.sky.layers', 'Circonstances locales');
    const one = markBoard(source, { appPieces: [[first, layers]], texts, objects: new Set() });
    expect(one.problems).toEqual([]);
    expect(one.source).toContain('data-key="mobile.sky.layers"');
    // Two left in the app: which one it is cannot be told.
    const two = markBoard(source, {
      appPieces: [[first, layers, app('skyTime.play', 'Reprendre')]],
      texts,
      objects: new Set(),
    });
    expect(two.problems).toEqual(['icon-button « Un ancien nom » : sans id']);
  });

  it('marks a short message', () => {
    const { source, problems } = markBoard(
      board('<div class="mob-toast-host"><div class="toast" role="status">Fait</div></div>'),
      { appPieces: [[]], texts, objects: new Set() },
    );
    expect(problems).toEqual([]);
    expect(source).toContain('role="status" data-piece="toast"');
  });

  it("names a sheet titled with the app's record, though a translation makes the board's title", () => {
    const sheet = (title: string) =>
      `<section class="mob-sheet"><div class="mob-sheet-header"><h2>${title}</h2></div></section>`;
    const app = {
      kind: 'sheet',
      id: 'plan-7',
      path: '',
      key: null,
      value: null,
      record: 'plan-7',
      texts: ['Nuit d’hiver'],
    };
    const { source, problems } = markBoard(board(sheet('3 types')), {
      appPieces: [[app]],
      texts,
      objects: new Set(),
    });
    expect(problems).toEqual([]);
    expect(source).toContain('data-piece="sheet" data-record="1"');
  });

  it('keeps the places of the records of a board marked before, whatever words they share', () => {
    const row = (mark: string, text: string) =>
      `<button class="mob-row"${mark}><span>${text}</span></button>`;
    const app = (record: string | null, key: string | null) => ({
      kind: 'row',
      id: record ?? key!,
      path: '',
      key,
      value: null,
      record,
      texts: ['Fenêtre'],
    });
    const marked = markBoard(
      board(
        row(' data-record="1"', 'Fenêtre') +
          row(' data-record="2"', 'Fenêtre') +
          row('', 'Fenêtre'),
      ),
      {
        appPieces: [[app('w1', null), app('w2', null), app(null, 'window.add')]],
        texts,
        objects: new Set(),
      },
    );
    expect(marked.problems).toEqual([]);
    expect(marked.source.match(/data-record="\d"/g)).toEqual([
      'data-record="1"',
      'data-record="2"',
    ]);
    expect(marked.source).toContain('data-key="window.add"');
  });

  it("names a stepper's buttons after the app's, in order, and a badge by the key the app's badges use", () => {
    const at = (kind: string, id: string, more = {}) => ({
      kind,
      id,
      path: '',
      holder: null,
      holderId: null,
      key: id,
      value: null,
      record: null,
      texts: [] as string[],
      ...more,
    });
    const inside = { path: 'stepper-row', holder: 'stepper-row', holderId: 'live.minutes' };
    const { source, problems } = markBoard(
      board(
        '<div class="mob-stepper-row"><span>Minutes</span><button class="mob-btn" aria-label="Moins"></button>' +
          '<button class="mob-btn" aria-label="Plus"></button></div>',
      ),
      {
        appPieces: [
          [
            at('stepper-row', 'live.minutes', { texts: ['Minutes'] }),
            at('button', 'live.fewer', inside),
            at('button', 'live.more', inside),
          ],
        ],
        texts,
        objects: new Set(),
      },
    );
    expect(problems).toEqual([]);
    expect(source).toMatch(/aria-label="Moins" data-piece="button" data-key="live.fewer"/);
    expect(source).toMatch(/aria-label="Plus" data-piece="button" data-key="live.more"/);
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

  it('settles one name of several app pieces by this screen, and a badge by the key its kind uses', () => {
    const button = (id: string, path: string) => ({
      kind: 'button',
      id,
      path,
      key: id,
      value: null,
      record: null,
      texts: ['Fait'],
    });
    const source = board(
      '<button class="mob-btn"><span class="mob-btn-label">Fait</span></button>',
    );
    const others = [button('b.done', ''), button('c.done', '')];
    const here = markBoard(source, {
      appPieces: [[button('a.done', 'dialog')], others],
      texts,
      objects: new Set(),
    });
    expect(here.problems).toEqual([]);
    expect(here.source).toContain('data-key="a.done"');
    const nowhere = markBoard(source, { appPieces: [[], others], texts, objects: new Set() });
    expect(nowhere.problems).toContain(
      "button « Fait » : plusieurs pièces de l'appli portent ce nom",
    );
    // The badge's words are two keys' texts; the app's badges of its kind use one of them.
    const badge = { kind: 'badge', id: 'other.reset=type', path: '', value: 'type', record: null };
    const marked = markBoard(
      board('<span class="mob-badge mob-badge--type">Réinitialiser</span>'),
      {
        appPieces: [[{ ...badge, key: 'other.reset', texts: ['x'] }]],
        texts,
        objects: new Set(),
      },
    );
    expect(marked.problems).toEqual([]);
    expect(marked.source).toContain('data-key="other.reset"');
  });

  it("names a row the app does not show by its place, beside rows showing the app's records", () => {
    const row = (text: string) => `<div class="mob-row"><span>${text}</span></div>`;
    const app = { kind: 'row', id: 'M1', path: '', key: null, value: null, record: 'M1' };
    const marked = markBoard(board(row('Crabe') + row('Tournesol')), {
      appPieces: [[{ ...app, texts: ['Crabe'] }]],
      texts,
      objects: new Set(),
    });
    expect(marked.problems).toEqual([]);
    expect(marked.source.match(/data-record="\d"/g)).toEqual([
      'data-record="1"',
      'data-record="2"',
    ]);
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

  it('names the same choice under each item of a list by its value', () => {
    const choice =
      '<label class="mob-row"><span class="mob-row-title">Remplacer</span><input class="mob-radio" type="radio"></label>';
    const replace = (id: string) => ({
      kind: 'choice-row',
      id,
      value: 'replace',
      record: null,
      texts: ['Remplacer'],
    });
    const marked = markBoard(board(choice + choice), {
      appPieces: [[replace('replace'), replace('replace#2')]],
      texts,
      objects: new Set(),
    });
    expect(marked.problems).toEqual([]);
    expect(marked.source.match(/data-value="replace"/g)).toHaveLength(2);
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

  describe('a board of the desktop', () => {
    const p = (
      kind: string,
      path: string,
      id: string,
      texts: string[],
      value: string | null = null,
    ) => ({ kind, path, id, value, record: null, texts });
    const row =
      '<div class="targets-form-row"><div class="targets-label">Types d\'objets</div>' +
      '<label class="targets-type-chip"><input type="checkbox"><span>Autre</span></label>' +
      '<label class="targets-type-chip"><input type="checkbox"><span>Autre</span></label></div>';
    const screen = [
      p('dialog', '', 'targets.formTitle', ['Paramètres de recherche']),
      // The app's line also holds a closed list the board does not draw.
      p('form-row', 'dialog', 'targets.typeFilter', ["Types d'objetsAutreAutre18:0018:15"]),
      p('check-chip', 'dialog/form-row', 'G', ['Autre'], 'G'),
      p('check-chip', 'dialog/form-row', 'PN', ['Autre'], 'PN'),
    ];
    const mark = (body: string, appPieces: unknown[][]) =>
      markBoard(board(body), { appPieces, texts, objects: new Set(), desk: true });

    it('takes its marks from the desktop list, two alike by their order, the page under a window left out', () => {
      const { source, problems } = mark(
        `<select></select><div class="modal"><h2>Paramètres de recherche</h2>${row}</div>`,
        [screen, screen],
      );
      expect(problems).toEqual([]);
      expect(source).toContain('<select>');
      expect(source).toContain('data-piece="form-row" data-key="targets.typeFilter"');
      expect([...source.matchAll(/data-value="(\w+)"/g)].map((m) => m[1])).toEqual(['G', 'PN']);
    });

    it('names a running clock by its words, whatever its figures, a long text cut in the app', () => {
      const card = (time: string) =>
        `${time}Heure locale · UTC+01:00 (Europe/Paris)HorlogeOrdinateurPrécise`;
      const app = [
        screen[0],
        p('form-row', 'dialog', 'goto.clock', [
          `${card('21:30:06.0')} Serveur de temps`.slice(0, 80),
        ]),
        p('fact', 'dialog', 'goto.utc', ['Heure UTC20:30:06']),
        p('fact', 'dialog', 'goto.local12', ['Heure locale 12 h09:30:06 PM']),
      ];
      const { source, problems } = mark(
        `<div class="modal"><h2>Paramètres de recherche</h2><div class="modal-body">` +
          `<div><b aria-live="off">21:41:23.5</b>${card('').replace('Horloge', '<i>Horloge</i>')} Serveur de temps en ligne</div>` +
          `<dl><div><dt>Heure UTC</dt><dd>20:41:23</dd></div></dl></div></div>`,
        [app, app],
      );
      expect(problems).toEqual([]);
      expect(source).toContain('data-key="goto.utc"');
    });

    it('names a piece whose words differ, row by row, by the app row at the same place', () => {
      const piece = (
        kind: string,
        id: string,
        texts: string[],
        holderId: string | null = null,
      ) => ({
        kind,
        id,
        value: null,
        record: kind === 'target-card' ? id : null,
        path: holderId ? 'target-card' : '',
        holderId,
        texts,
      });
      const app = ['M31', 'M42'].flatMap((id) => [
        piece('target-card', id, [id]),
        piece('field', 'targets.plan.obsWindowColor', ['Couleur de la fenêtre'], id),
        piece('field', 'targets.plan.obsWindowFilter', ['Filtre', 'Ha×'], id),
      ]);
      const row = (id: string) =>
        `<div><b>${id}</b><input type="color" title="Couleur de la fenêtre">` +
        '<div class="obs-window-filter"><span>Ha</span></div></div>';
      const { source, problems } = mark(
        `<div class="targets-plan-body"><div class="divide-y">${row('M31')}${row('M42')}</div></div>`,
        [app, app],
      );
      expect(problems).toEqual([]);
      expect(source.match(/data-key="targets.plan.obsWindowFilter"/g)).toHaveLength(2);
    });

    it('gives what a closed plan hides its kind only, as the app marks it, unnamed and unreported', () => {
      const { source, problems } = mark(
        '<details class="targets-plan-section"><summary>Nuit d’hiver</summary><div class="targets-plan-body">' +
          '<label><input type="checkbox" class="gear-manage-checkbox" checked><span>Inconnu</span></label></div></details>',
        [[], []],
      );
      expect(source).toContain('<label data-piece="check-row">');
      // Only what shows is named: the plan and its title line, the app's being given here as none.
      expect(problems).toEqual([
        'stored-row « Nuit d’hiverInconnu » : sans id',
        'section-header « Nuit d’hiver » : sans id',
      ]);
    });

    it('names what a closed fold hides from the screen it is reached through', () => {
      const { source, problems } = mark(
        `<div class="modal"><h2>Paramètres de recherche</h2>${row}</div>`,
        [[screen[0]], screen, screen],
      );
      expect(problems).toEqual([]);
      expect(source).toContain('data-value="PN"');
    });
  });
});

describe('a desktop board drawing the top window of two', () => {
  it('names its buttons after the top window’s, though the window under it has one of the same words', () => {
    const p = (kind: string, path: string, id: string, texts: string[]) => ({
      kind,
      path,
      id,
      value: null,
      record: null,
      texts,
    });
    const screen = [
      p('dialog', '', 'gallery.metadataTitle', ['Modifier les infos']),
      p('button', 'dialog', 'gallery.cancelEdit', ['Annuler']),
      p('button', 'dialog', 'gallery.saveMetadata', ['Enregistrer']),
      p('dialog', '', 'asteroid.title', ['Identifier un astéroïde']),
      p('button', 'dialog', 'modal.cancel', ['Annuler']),
      p('button', 'dialog', 'identify.addSelected', ['Ajouter la sélection (0)']),
    ];
    const { source, problems } = markBoard(
      board(
        '<div class="modal" role="dialog" aria-labelledby="t1"><div class="modal-header">' +
          '<h2 id="t1">Identifier un astéroïde</h2></div>' +
          '<div class="modal-footer"><button class="btn-cancel">Annuler</button>' +
          '<button class="btn-confirm">Ajouter la sélection (0)</button></div></div>',
      ),
      { appPieces: [screen, screen], texts, objects: new Set(), desk: true },
    );
    expect(problems).toEqual([]);
    expect(source).toContain('data-key="modal.cancel"');
    expect(source).toContain('data-key="identify.addSelected"');
    expect(source).not.toContain('gallery.cancelEdit');
  });
});
