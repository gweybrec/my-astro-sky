import { describe, expect, it } from 'vitest';
import { frenchTexts, keysOfText, markBoard, startTags } from '../../scripts/mark-boards.mjs';

const texts = frenchTexts({
  targets: { formTitle: 'Paramètres de recherche', typeFilter: "Types d'objets" },
  mobile: {
    gear: 'Équipement',
    fieldAria: '{name} : {value}',
    nTypes: '{n} types',
    reset: 'Réinitialiser',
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
      '<button class="mob-row" data-piece="row" data-record="IC5146">',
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
    expect(marked.source.indexOf('pe-2')).toBeLessThan(marked.source.indexOf('pe-1'));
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
