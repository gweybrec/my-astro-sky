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
