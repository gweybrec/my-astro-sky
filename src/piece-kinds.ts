// The kinds of pieces of the desktop app's screens, one spelling each: the desktop code marks its pieces with them
// (src/piece.ts), the desktop's mockup boards carry the same marks, and the journeys compare the two piece by piece.
// This list is the desktop's own. The phone has another (packages/core/src/piece-kinds.ts): the two apps evolve apart,
// and neither list is ever read for the other app.

/** Where a piece's id comes from, the first that applies: see `pieceIdOf` (@myastrosky/core/piece-kinds). */
type PieceIdSource = 'key' | 'value' | 'record' | 'kind' | 'position';

export interface DeskPieceKind {
  /** What the piece is, as a user sees it. */
  what: string;
  id: readonly PieceIdSource[];
  /** It holds other pieces: a control inside it needs its own mark. */
  holds?: true;
}

export const DESK_PIECE_KINDS = {
  dialog: { what: 'a window over the page', id: ['key', 'record'], holds: true },
  popover: { what: 'a small panel opened from a button', id: ['key'], holds: true },
  'close-button': { what: "a window's ✕", id: ['kind'] },
  'section-header': { what: 'a title inside a window or a list', id: ['key', 'record'] },
  tab: { what: 'a tab of the app (the map, the gallery, the plans)', id: ['key'] },
  fold: { what: 'a title that folds what is under it', id: ['key'] },
  'form-row': { what: 'a line of a form: its label and its controls', id: ['key'], holds: true },
  toolbar: { what: 'the bar above a list', id: ['kind'], holds: true },
  'slider-row': { what: 'a slider, its label and its value', id: ['key'] },
  'row-buttons': { what: 'the buttons at the end of a line', id: ['value'], holds: true },
  select: { what: 'a drop-down list', id: ['key'] },
  field: { what: 'a field to type in', id: ['key'] },
  button: { what: 'a button with words (a page number by its value)', id: ['value', 'key'] },
  'icon-button': { what: 'a button with an icon only', id: ['key'] },
  'check-chip': { what: 'a framed choice with its tick box', id: ['value', 'key'] },
  'check-row': { what: 'a tick box and its words', id: ['key'] },
  segment: { what: 'a choice of which only one is on', id: ['value'] },
  'choice-row': { what: 'a line of a list with a round button, only one on', id: ['value'] },
  option: { what: 'a line of an open list', id: ['value', 'record', 'key'] },
  day: { what: 'a day of the calendar', id: ['value'] },
  helper: { what: 'a line of explanation, or a count', id: ['key', 'record'] },
  empty: { what: 'what is said in place of an empty list', id: ['key'] },
  fact: { what: 'a label and its value', id: ['key'] },
  badge: { what: 'a small coloured label (a type, a filter)', id: ['value', 'record'] },
  rating: { what: 'a star rating', id: ['kind'] },
  'target-card': { what: 'a proposed target', id: ['record'], holds: true },
  'frame-row': { what: 'a frame of the list of frames', id: ['record'], holds: true },
  line: { what: 'a line repeated per item (a filter and its exposures)', id: ['position'] },
  toast: { what: 'a message shown for a moment', id: ['kind'] },
  status: { what: 'what a check answered, under its field', id: ['kind'] },
  progress: { what: 'a progress bar', id: ['kind'] },
  list: { what: 'plain lines, one under the other', id: ['kind'] },
  'file-name': { what: 'the name of the chosen file', id: ['kind'] },
  'pick-row': { what: 'a stored item to tick in a list', id: ['record'] },
  'setup-row': { what: 'a setup to restore, with its choices', id: ['record'], holds: true },
  'observatory-row': { what: 'a stored observatory and its buttons', id: ['record'], holds: true },
  'stored-row': {
    what: 'a stored item (a region, a visited sky) and its buttons',
    id: ['record'],
    holds: true,
  },
  'count-row': { what: 'a name, its progress bar and its count', id: ['value'] },
  credit: { what: 'a source of data and its links', id: ['record'], holds: true },
  map: { what: 'a map of the sky inside a window', id: ['kind'] },
  link: { what: 'a link to a website', id: ['value'] },
  chart: {
    what: "a drawing made from data (the altitude chart, the pole star's dial)",
    id: ['kind'],
  },
} as const satisfies Record<string, DeskPieceKind>;

export type DeskPieceKindName = keyof typeof DESK_PIECE_KINDS;
