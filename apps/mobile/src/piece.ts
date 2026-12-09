import type { Directive } from 'vue';
import type { PieceKindName } from '@myastrosky/core/piece-kinds';

/**
 * The mark of a piece of the design system (`@myastrosky/core/piece-kinds`): `data-piece` its kind. The mockup boards
 * carry the same marks, and the journeys compare the app with its boards through them. Its id is never written by
 * hand: `pieceIdOf` (piece-kinds) reads it when the screen is read, from the record a page gives the component
 * (`data-record`), the choice value (given here, or `data-value` on the component), or the translation key the build
 * writes wherever a template says `t('…')` (`data-key`, scripts/vue-piece-keys.mjs).
 */
export interface PieceMark {
  kind: PieceKindName;
  /** A choice's stored value. */
  value?: string;
  /** Its translation key, when the template translates a key held in a variable (`t(item.label)`). */
  key?: string;
  /** An icon button that becomes a `topbar-button` inside the top bar. */
  inBar?: boolean;
}

const setAttribute = (el: HTMLElement, name: string, value: string | undefined): void => {
  if (value !== undefined && el.getAttribute(name) !== value) el.setAttribute(name, value);
};

export function markPiece(el: HTMLElement, mark: PieceMark): void {
  const kind = mark.inBar && el.closest('.mob-topbar') ? 'topbar-button' : mark.kind;
  setAttribute(el, 'data-piece', kind);
  setAttribute(el, 'data-value', mark.value);
  setAttribute(el, 'data-key', mark.key);
}

const asMark = (value: PieceKindName | PieceMark): PieceMark =>
  typeof value === 'string' ? { kind: value } : value;

/** `v-piece="'facts'"` or `v-piece="{ kind: 'choice-row', value: o.value }"`: marks the element it is on. */
export const vPiece: Directive<HTMLElement, PieceKindName | PieceMark> = {
  mounted: (el, binding) => markPiece(el, asMark(binding.value)),
  updated: (el, binding) => markPiece(el, asMark(binding.value)),
};
