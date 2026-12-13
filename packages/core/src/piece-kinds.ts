// The kinds of pieces of the design system, one spelling each: the app's components mark their pieces with them, the
// mockup boards carry the same marks, and the journeys compare the app with its boards piece by piece through them.
// A mark whose kind is not here is an error, never a new kind.

/**
 * Where a piece's id comes from. It is never its text (texts change) and never written by hand:
 * - `key`: the translation key of its text or label (`targets.sort.difficulty`);
 * - `value`: the value the code stores when it is chosen (`difficulty`);
 * - `record`: the id of the stored record it shows (an object `NGC7000`, a plan, a setup, a photo);
 * - `kind`: the kind's own name, for a piece that appears once inside what holds it (a row's `rating`);
 * - `position`: its look (first class) and its place among the pieces of that kind and look beside it
 *   (`mob-integration-2`), for a line of
 *   controls repeated per item (an exposure row): read from the page, so the app and a board showing the same items
 *   name them alike.
 * A piece named by both a value and a key (a button of a group) has the id `<key>=<value>` (`mobile.targets.ratingN=3`).
 * An id is unique inside the piece that holds it: two pieces of one holder never share an id.
 */
export type PieceIdSource = 'key' | 'value' | 'record' | 'kind' | 'position';

export interface PieceKind {
  /** What the piece is, as a user sees it. */
  what: string;
  /** Where its id comes from; the first that applies (a row named by a text has a key, one showing a record its id). */
  id: readonly PieceIdSource[];
}

export const PIECE_KINDS = {
  'tab-bar': { what: 'bottom navigation bar', id: ['kind'] },
  tab: { what: 'a tab of the navigation bar', id: ['key'] },
  'topbar-title': { what: 'page title', id: ['key', 'record'] },
  'topbar-button': { what: 'button of the top bar (back, settings)', id: ['key'] },
  'context-bar': { what: 'bar under the top bar', id: ['kind'] },
  sheet: {
    what: 'a sheet (titled by a text, or by a record: an object, a photo)',
    id: ['key', 'record'],
  },
  'sheet-handle': { what: "a sheet's grab handle", id: ['kind'] },
  'sheet-footer': { what: "a sheet's bar of bottom buttons", id: ['kind'] },
  dialog: { what: 'a dialog', id: ['key'] },
  // One at a time: its text is compared, whatever it says.
  toast: { what: 'a short message', id: ['kind'] },
  'section-header': { what: 'a section header', id: ['key'] },
  row: { what: 'a row (title, line under it, value or chevron)', id: ['key', 'record'] },
  'group-row': {
    what: "a row that opens its group of a list (a constellation of a catalogue's objects), named by the group",
    id: ['value'],
  },
  'live-card': {
    what: "a started plan's card (the object imaged now, until when, its buttons)",
    id: ['kind'],
  },
  'drag-handle': {
    what: "the handle that moves an item of a list (named by its item's record)",
    id: ['record'],
  },
  'choice-row': { what: 'a row of a single-choice list', id: ['value'] },
  'check-row': { what: 'a row with a tick box', id: ['value', 'record', 'key'] },
  'switch-row': { what: 'a row with a switch', id: ['key'] },
  'progress-row': { what: 'a count with its bar (a catalogue, a backup being made)', id: ['key'] },
  'slider-row': { what: 'a row with a slider', id: ['key'] },
  'stepper-row': { what: 'a row with minus and plus buttons', id: ['key'] },
  button: {
    what: 'a button (also a dropdown button; one of a group by its value)',
    id: ['value', 'key'],
  },
  'icon-button': { what: 'an icon button outside the top bar', id: ['key'] },
  'floating-button': { what: 'the round floating button', id: ['key'] },
  segment: { what: 'a choice of a segmented control', id: ['value'] },
  chip: { what: 'a chip', id: ['value', 'record'] },
  search: { what: 'a search box', id: ['key'] },
  field: { what: 'a text field', id: ['key'] },
  'swatch-button': { what: 'a colour button', id: ['key'] },
  badge: {
    what: 'a badge (its kind: type, constellation, mosaic…)',
    id: ['value', 'key', 'record'],
  },
  facts: { what: 'a group of facts', id: ['kind'] },
  fact: { what: 'a fact (label and value)', id: ['key'] },
  rating: { what: 'a star rating', id: ['kind'] },
  empty: { what: 'an empty-state message', id: ['key'] },
  helper: { what: 'a helper text', id: ['key'] },
  chart: { what: 'the altitude chart', id: ['kind'] },
  map: { what: 'the sky map (a drawing: compared side by side, not piece by piece)', id: ['kind'] },
  photo: {
    what: 'a photo shown with what is drawn on it (a drawing: compared side by side, not piece by piece)',
    id: ['kind'],
  },
  line: {
    what: 'a line of controls repeated per item (an exposure, a capture detail, a point-of-interest type)',
    id: ['position'],
  },
  credit: { what: 'a credit of the data the app uses', id: ['value'] },
  link: { what: "a credit's link (its source, its licence)", id: ['position'] },
  'photo-tile': { what: 'a photo of a grid', id: ['record'] },
  'time-bar': { what: 'the time bar', id: ['kind'] },
  'pager-dots': { what: 'the swipe dots', id: ['kind'] },
} as const satisfies Record<string, PieceKind>;

export type PieceKindName = keyof typeof PIECE_KINDS;

/** Whether a mark names a kind of this list. */
export function isPieceKind(name: string): name is PieceKindName {
  return Object.prototype.hasOwnProperty.call(PIECE_KINDS, name);
}

/** What `pieceIdOf` reads of an element: a page's element, or a board's. */
export interface PieceElement {
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  readonly parentElement: PieceElement | null;
  closest(selector: string): PieceElement | null;
  readonly previousElementSibling: PieceElement | null;
  querySelectorAll(selector: string): Iterable<PieceElement>;
}

/**
 * The id of a marked piece (`data-piece`), read when the screen is read, so a piece filled after it was drawn (a
 * sentence that waits for its data) has its id of now. From the attributes the app writes: `data-record` (a stored
 * record), `data-value` (a choice), `data-key` (the translation key the build writes where a template says `t('…')`:
 * its own, else one around it up to the piece that holds it, else the first inside it that belongs to no other piece).
 * Empty when none applies, which the journeys report. Self-contained (the kinds are given): the journeys run it in the
 * page.
 *
 * With `records: 'position'`, a piece showing a record is named by its place, never by its data: its rank among the
 * pieces of its kind showing a record in the same holder (else in its page), from 1. The comparison with the boards
 * names records so: a board's marks never name the test data (a filter, an object), which a real record replaces.
 */
export function pieceIdOf(
  el: PieceElement,
  kinds: Readonly<Record<string, { id: readonly string[] }>>,
  options: { records?: 'name' | 'position' } = {},
): string {
  const kind = el.getAttribute('data-piece') ?? '';
  const sources = kinds[kind]?.id ?? [];
  const keyOf = (of: PieceElement = el): string | undefined => {
    for (let at: PieceElement | null = of; at; at = at.parentElement) {
      if (at !== of && at.hasAttribute('data-piece')) break;
      const key = at.getAttribute('data-key');
      if (key) return key;
    }
    for (const inner of of.querySelectorAll('[data-key]'))
      if (inner.parentElement?.closest('[data-piece]') === of && !inner.hasAttribute('data-piece'))
        return inner.getAttribute('data-key') ?? undefined;
    return undefined;
  };
  // The piece that holds it: a drawing (the map, a photo) holds none.
  const holderOf = (x: PieceElement): PieceElement | null => {
    let at = x.parentElement?.closest('[data-piece]') ?? null;
    while (at && ['map', 'photo'].includes(at.getAttribute('data-piece') ?? ''))
      at = at.parentElement?.closest('[data-piece]') ?? null;
    return at;
  };
  // Its kind's pieces in the same holder, in order (the holder, else the page, else the whole document).
  const alongside = (): PieceElement[] => {
    const holder = holderOf(el);
    let scope: PieceElement | null = holder ?? el.closest('.ion-page');
    if (!scope) for (scope = el; scope.parentElement;) scope = scope.parentElement;
    return [...scope.querySelectorAll(`[data-piece="${kind}"]`)].filter(
      (x) => holderOf(x) === holder,
    );
  };
  if (sources.includes('kind')) return kind;
  if (sources.includes('position')) {
    // Among the lines of the same look (first class): a form's exposure rows are counted apart from its detail rows.
    const look = (x: PieceElement) => (x.getAttribute('class') ?? '').trim().split(/\s+/)[0];
    let n = 1;
    for (let at = el.previousElementSibling; at; at = at.previousElementSibling)
      if (at.getAttribute('data-piece') === kind && look(at) === look(el)) n++;
    return `${look(el)}-${n}`;
  }
  const record = el.getAttribute('data-record');
  if (record && sources.includes('record')) {
    if (options.records !== 'position') return record;
    let n = 0;
    for (const x of alongside()) {
      if (!x.getAttribute('data-record')) continue;
      n++;
      if (x === el) return String(n);
    }
    return '';
  }
  const value = el.getAttribute('data-value');
  if (value !== null && sources.includes('value')) {
    // Two groups of one holder may share their values (the 1 to 5 of a rating and of a difficulty): the key that
    // names a choice, when it has one, tells them apart.
    const key = sources.includes('key') ? keyOf() : undefined;
    if (key) return `${key}=${value}`;
    // One choice asked for each item of a list ("Remplacer" under each setup): the second by its place.
    const n =
      kind === 'choice-row'
        ? alongside()
            .filter((x) => x.getAttribute('data-value') === value)
            .indexOf(el) + 1
        : 1;
    return n > 1 ? `${value}#${n}` : value;
  }
  const key = sources.includes('key') ? keyOf() : undefined;
  if (!key) return '';
  // One text twice in one holder (the "Auto" of the stars' density and of the objects'): the second by its place.
  const same = alongside().filter(
    (x) =>
      !x.getAttribute('data-record') && x.getAttribute('data-value') === null && keyOf(x) === key,
  );
  const n = same.indexOf(el) + 1;
  return n > 1 ? `${key}#${n}` : key;
}
