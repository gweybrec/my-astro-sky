// What names a marked piece (`data-piece`), read the same way on the app's screen and on a board: the boards' marks
// (scripts/mark-boards.mjs) take a piece's value or record from the app piece of the same kind with the same name.
// Self-contained (no outside name, no import): the journeys send it into the page as source text.

/**
 * The texts that name a piece, best first: what labels it (`aria-labelledby`, a `<label for>`), its own label element (a row's title,
 * a button's label, a fact's label…), its accessible name, its placeholder, then all its text. A label element inside
 * another piece (a badge in a row) is that piece's, not this one's. Spaces folded; empty texts left out.
 */
export function pieceTexts(el) {
  const LABELS = [
    '.mob-row-title',
    '.mob-btn-key',
    '.mob-btn-label',
    '.mob-fact-label',
    '.mob-slider-label',
    '.mob-stepper-label',
    '.mob-empty-text',
    '.mob-tab-label',
    '.mob-dialog-title',
    '.mob-topbar-title',
    '.mob-sheet-header h2',
  ].join(',');
  const clean = (s) =>
    String(s ?? '')
      .replace(/\s+/g, ' ')
      .trim();
  const mine = (x) => x === el || x.parentElement?.closest('[data-piece]') === el;
  const texts = [];
  const add = (s) => {
    const text = clean(s);
    if (text && !texts.includes(text)) texts.push(text);
  };
  for (const id of clean(el.getAttribute('aria-labelledby')).split(' ').filter(Boolean))
    add(el.ownerDocument.getElementById(id)?.textContent);
  if (el.id)
    for (const label of el.ownerDocument.querySelectorAll('label[for]'))
      if (label.getAttribute('for') === el.id) add(label.textContent);
  for (const label of el.querySelectorAll(LABELS)) if (mine(label)) add(label.textContent);
  if (el.matches(LABELS)) add(el.textContent);
  // A count with its bar: its first words name it (a catalogue), the figures follow.
  if (el.getAttribute('data-piece') === 'progress-row')
    add(
      [...el.querySelectorAll('*')].find((x) => !x.children.length && clean(x.textContent))
        ?.textContent,
    );
  // A field named by a sign alone ("°"): the group it is in says of what ("Latitude (°N) °").
  const sign = clean(el.getAttribute('aria-label'));
  const group = el.parentElement?.closest('[role="group"][aria-label]');
  if (el.getAttribute('data-piece') === 'field' && sign && group && !/[\p{L}\d]/u.test(sign))
    add(`${group.getAttribute('aria-label')} ${sign}`);
  add(el.getAttribute('aria-label'));
  // Ionic's button moves its accessible name onto the native button inside its shadow root.
  add(el.shadowRoot?.querySelector('[aria-label]')?.getAttribute('aria-label'));
  // Ionic's input and search bar keep their name and placeholder on the native control inside them.
  for (const control of el.querySelectorAll('input, textarea, select'))
    if (mine(control)) {
      add(control.getAttribute('aria-label'));
      add(control.getAttribute('placeholder'));
    }
  add(el.getAttribute('title'));
  add(el.getAttribute('placeholder'));
  add(el.getAttribute('label'));
  add(el.textContent);
  return texts;
}
