import type { Directive } from 'vue';
import type { DeskPieceKindName } from './piece-kinds';

/**
 * The mark of a piece of a desktop screen: `data-piece` its kind (src/piece-kinds.ts) and what names it. Nothing of it
 * shows. The desktop's mockup boards carry the same marks, and the journeys compare the app with them through these.
 */
export interface DeskPieceMark {
  kind: DeskPieceKindName;
  /** The translation key of its words, or of its label. */
  key?: string;
  /** A choice's stored value. */
  value?: string;
  /** The id of the stored item it shows. */
  record?: string;
}

/** Marks an element, and returns it. A value or a record left out is taken off; a key the build wrote stays. */
export function markPiece<T extends Element>(el: T, mark: DeskPieceMark): T {
  el.setAttribute('data-piece', mark.kind);
  if (mark.key !== undefined) el.setAttribute('data-key', mark.key);
  for (const name of ['value', 'record'] as const) {
    const given = mark[name];
    if (given === undefined) el.removeAttribute(`data-${name}`);
    else el.setAttribute(`data-${name}`, given);
  }
  return el;
}

const MARKS = ['data-piece', 'data-key', 'data-value', 'data-record'];
function mark(el: HTMLElement, value: DeskPieceKindName | DeskPieceMark | null): void {
  if (value) markPiece(el, asMark(value));
  else for (const name of MARKS) el.removeAttribute(name);
}

const asMark = (value: DeskPieceKindName | DeskPieceMark): DeskPieceMark =>
  typeof value === 'string' ? { kind: value } : value;

/**
 * `v-piece="'select'"` or `v-piece="{ kind: 'day', value }"` in a template. The key of a text the template translates
 * is written by the build (scripts/vue-piece-keys.mjs), so it is given here only when it is held in a variable. Null:
 * no piece (a tick box kept for its place, invisible).
 */
export const vPiece: Directive<HTMLElement, DeskPieceKindName | DeskPieceMark | null> = {
  mounted: (el, binding) => mark(el, binding.value),
  updated: (el, binding) => mark(el, binding.value),
};
