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

  it('names a record by its place among the records of its kind in its holder, never by its data', () => {
    document.body.innerHTML = `
      <div class="ion-page">
        <section data-piece="sheet" data-record="M31">
          <div data-piece="row" data-key="x.y"></div>
          <div data-piece="row" data-record="Ha"><span data-piece="badge" data-record="Ha"></span></div>
          <div data-piece="row" data-record="OIII"><span data-piece="badge" data-record="OIII"></span></div>
        </section>
      </div>
      <div class="ion-page"><div data-piece="row" data-record="Old"></div></div>`;
    const ids = [...document.querySelectorAll('[data-record]')].map((el) =>
      pieceIdOf(el as HTMLElement, PIECE_KINDS, { records: 'position' }),
    );
    // The sheet (first in its page), the rows (1 and 2: a row of a text counts not), each badge (first in its row),
    // the row of a page left behind (first in its own page).
    expect(ids).toEqual(['1', '1', '1', '2', '1', '1']);
    expect(
      pieceIdOf(document.querySelector('[data-record=OIII]') as HTMLElement, PIECE_KINDS),
    ).toBe('OIII');
  });

  it("names the second piece of one text in one holder by its place, never another holder's", () => {
    document.body.innerHTML = `
      <section data-piece="sheet" data-key="s">
        <label data-piece="switch-row" data-key="display.autoDensity"></label>
        <label data-piece="switch-row" data-key="other"></label>
        <label data-piece="switch-row" data-key="display.autoDensity"></label>
      </section>
      <section data-piece="sheet" data-key="t"><label data-piece="switch-row" data-key="display.autoDensity"></label></section>`;
    const ids = [...document.querySelectorAll('[data-piece=switch-row]')].map((el) =>
      pieceIdOf(el as HTMLElement, PIECE_KINDS),
    );
    expect(ids).toEqual([
      'display.autoDensity',
      'other',
      'display.autoDensity#2',
      'display.autoDensity',
    ]);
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

  it('names the same choice asked for a second item by its place', () => {
    document.body.innerHTML = `<div data-piece="choice-row" data-value="replace"></div>
      <div data-piece="choice-row" data-value="keepBoth"></div>
      <div data-piece="choice-row" data-value="replace"></div>`;
    expect(
      [...document.querySelectorAll('[data-piece]')].map((el) =>
        pieceIdOf(el as HTMLElement, PIECE_KINDS),
      ),
    ).toEqual(['replace', 'keepBoth', 'replace#2']);
  });

  it('names a repeated line by its place among the lines beside it', () => {
    const html =
      '<form><div class="mob-integration" data-piece="line"></div><h3 data-piece="section-header"></h3>' +
      '<div class="mob-field-row x" data-piece="line" id="other"></div>' +
      '<div class="mob-integration" data-piece="line" id="second"></div></form>';
    expect(idOf(html, '[data-piece=line]')).toBe('mob-integration-1');
    // Counted among the lines of its look only: lines of another look beside it are named apart.
    expect(idOf(html, '#other')).toBe('mob-field-row-1');
    expect(idOf(html, '#second')).toBe('mob-integration-2');
  });

  it('names a sheet titled by a record by that record', () => {
    expect(
      idOf(
        '<section data-piece="sheet" data-record="NGC6888"><div data-key="mobile.photo.actions"></div></section>',
      ),
    ).toBe('NGC6888');
  });

  it('gives no id when none applies', () => {
    expect(idOf('<div data-piece="row">Albireo</div>')).toBe('');
  });
});
