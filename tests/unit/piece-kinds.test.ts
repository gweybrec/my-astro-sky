import { describe, expect, it } from 'vitest';
import { PIECE_KINDS, isPieceKind, pieceIdOf } from '@myastrosky/core/piece-kinds';

describe('piece kinds', () => {
  it('spells every kind in lowercase words joined by hyphens', () => {
    for (const name of Object.keys(PIECE_KINDS)) expect(name).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });

  it('gives every kind at least one id source, and "kind" only alone', () => {
    for (const [name, kind] of Object.entries(PIECE_KINDS)) {
      expect(kind.id.length, name).toBeGreaterThan(0);
      if (kind.id.includes('kind')) expect(kind.id, name).toEqual(['kind']);
    }
  });

  it('knows its own kinds and nothing else', () => {
    expect(isPieceKind('choice-row')).toBe(true);
    expect(isPieceKind('radio-row')).toBe(false);
    expect(isPieceKind('toString')).toBe(false);
  });
});

describe('pieceIdOf', () => {
  const idOf = (html: string, selector = '[data-piece]') => {
    document.body.innerHTML = html;
    return pieceIdOf(document.querySelector(selector) as HTMLElement, PIECE_KINDS);
  };

  it('takes a kind that appears once by its own name', () => {
    expect(idOf('<span data-piece="rating" data-key="x.y">★★</span>')).toBe('rating');
  });

  it('takes the record before the key', () => {
    expect(idOf('<div data-piece="row" data-record="NGC7000" data-key="x.y"></div>')).toBe(
      'NGC7000',
    );
  });

  it('takes the key of a component root around the piece, up to the piece that holds it', () => {
    expect(
      idOf('<div data-key="targets.formTitle"><section data-piece="sheet"></section></div>'),
    ).toBe('targets.formTitle');
    expect(
      idOf(
        '<div data-key="outer"><section data-piece="sheet"><div data-piece="row"></div></section></div>',
        '[data-piece=row]',
      ),
    ).toBe('');
  });

  it('takes the key of a text inside it that belongs to no other piece', () => {
    expect(
      idOf('<p data-piece="helper"><span data-key="observatory.skyNote">Le ciel</span></p>'),
    ).toBe('observatory.skyNote');
  });

  it('names a choice of a group by its key and its value', () => {
    expect(
      idOf(
        '<button data-piece="button" data-value="3" data-key="mobile.targets.ratingN"></button>',
      ),
    ).toBe('mobile.targets.ratingN=3');
    expect(idOf('<div data-piece="choice-row" data-value="size" data-key="x.y"></div>')).toBe(
      'size',
    );
  });

  it('gives no id when none applies', () => {
    expect(idOf('<div data-piece="row">Albireo</div>')).toBe('');
  });
});
