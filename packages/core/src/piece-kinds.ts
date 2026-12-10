// The kinds of pieces of the design system, one spelling each: the app's components mark their pieces with them, the
// mockup boards carry the same marks, and the journeys compare the app with its boards piece by piece through them.
// A mark whose kind is not here is an error, never a new kind.

/**
 * Where a piece's id comes from. It is never its text (texts change) and never written by hand:
 * - `key`: the translation key of its text or label (`targets.sort.difficulty`);
 * - `value`: the value the code stores when it is chosen (`difficulty`);
 * - `record`: the id of the stored record it shows (an object `NGC7000`, a plan, a setup, a photo);
 * - `kind`: the kind's own name, for a piece that appears once inside what holds it (a row's `rating`).
 * A piece named by both a value and a key (a button of a group) has the id `<key>=<value>` (`mobile.targets.ratingN=3`).
 * An id is unique inside the piece that holds it: two pieces of one holder never share an id.
 */
export type PieceIdSource = 'key' | 'value' | 'record' | 'kind';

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
  sheet: { what: 'a sheet', id: ['key'] },
  'sheet-handle': { what: "a sheet's grab handle", id: ['kind'] },
  'sheet-footer': { what: "a sheet's bar of bottom buttons", id: ['kind'] },
  dialog: { what: 'a dialog', id: ['key'] },
  toast: { what: 'a short message', id: ['key'] },
  'section-header': { what: 'a section header', id: ['key'] },
  row: { what: 'a row (title, line under it, value or chevron)', id: ['key', 'record'] },
  'live-card': {
    what: "a started plan's card (the object imaged now, until when, its buttons)",
    id: ['kind'],
  },
  'choice-row': { what: 'a row of a single-choice list', id: ['value'] },
  'check-row': { what: 'a row with a tick box', id: ['value', 'record', 'key'] },
  'switch-row': { what: 'a row with a switch', id: ['key'] },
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
  querySelectorAll(selector: string): Iterable<PieceElement>;
}

/**
 * The id of a marked piece (`data-piece`), read when the screen is read, so a piece filled after it was drawn (a
 * sentence that waits for its data) has its id of now. From the attributes the app writes: `data-record` (a stored
 * record), `data-value` (a choice), `data-key` (the translation key the build writes where a template says `t('…')`:
 * its own, else one around it up to the piece that holds it, else the first inside it that belongs to no other piece).
 * Empty when none applies, which the journeys report. Self-contained (the kinds are given): the journeys run it in the
 * page.
 */
export function pieceIdOf(
  el: PieceElement,
  kinds: Readonly<Record<string, { id: readonly string[] }>>,
): string {
  const kind = el.getAttribute('data-piece') ?? '';
  const sources = kinds[kind]?.id ?? [];
  const keyOf = (): string | undefined => {
    for (let at: PieceElement | null = el; at; at = at.parentElement) {
      if (at !== el && at.hasAttribute('data-piece')) break;
      const key = at.getAttribute('data-key');
      if (key) return key;
    }
    for (const inner of el.querySelectorAll('[data-key]'))
      if (inner.parentElement?.closest('[data-piece]') === el && !inner.hasAttribute('data-piece'))
        return inner.getAttribute('data-key') ?? undefined;
    return undefined;
  };
  if (sources.includes('kind')) return kind;
  const record = el.getAttribute('data-record');
  if (record && sources.includes('record')) return record;
  const value = el.getAttribute('data-value');
  if (value !== null && sources.includes('value')) {
    // Two groups of one holder may share their values (the 1 to 5 of a rating and of a difficulty): the key that
    // names a choice, when it has one, tells them apart.
    const key = sources.includes('key') ? keyOf() : undefined;
    return key ? `${key}=${value}` : value;
  }
  return (sources.includes('key') && keyOf()) || '';
}
