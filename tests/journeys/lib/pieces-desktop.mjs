/* global document -- used inside the page */
// The marked pieces of a desktop screen (`data-piece`, src/piece.ts), read by the desktop's own list of kinds
// (src/piece-kinds.ts), never by the phone's. What measures a piece (its words, its box, its look) is the same code for
// both apps (pieces.mjs), given the desktop's list here.
//
// A desktop window lies over a whole page (the map, its side panel), which is a screen of its own, compared on its own
// board: with a window or a small panel open, only what is in it is read, on the app and on its board alike.
import { PIECE_KINDS, pieceIdOf } from '../../../packages/core/src/piece-kinds.ts';
import { DESK_PIECE_KINDS } from '../../../src/piece-kinds.ts';
import * as engine from './pieces.mjs';

/** The kinds that lie over the page. */
export const LAYERS = ['dialog', 'popover'];
/** Shown over everything, hiding nothing: always read, whatever is open. */
export const OVERLAYS = ['toast'];

/** Kinds whose controls each need a mark of their own. */
export const DESK_HOLDERS = Object.entries(DESK_PIECE_KINDS)
  .filter(([, k]) => k.holds)
  .map(([name]) => name);

const PHONE_LIST = JSON.stringify(PIECE_KINDS);
const DESK_LIST = JSON.stringify(DESK_PIECE_KINDS);

/** The page as the shared reader sees it: what it runs there gets the desktop's list in place of the phone's. */
export const withDeskKinds = (page) => ({
  evaluate(source) {
    if (!source.includes(PHONE_LIST))
      throw new Error('the shared reader no longer sends its list of kinds to the page');
    return page.evaluate(source.replace(PHONE_LIST, () => DESK_LIST));
  },
});

const kindsAt = (piece, separator) => piece.split(separator)[0].split(':')[0];

/** The pieces of the windows and panels open over the page; all of them when none is. `outermost(p)`: the kind of the
 * piece around `p` that no other holds, itself when there is none. */
export function overThePage(pieces, outermost) {
  if (!pieces.some((p) => LAYERS.includes(outermost(p)))) return pieces;
  return pieces.filter((p) => [...LAYERS, ...OVERLAYS].includes(outermost(p)));
}

export const readScreen = async (page) =>
  overThePage(await engine.readScreen(withDeskKinds(page)), (p) => kindsAt(p.path, ' / '));

export const readPieces = async (page) =>
  overThePage(await engine.readPieces(withDeskKinds(page)), (p) =>
    p.path ? kindsAt(p.path, '/') : p.kind,
  );

/** The faults of the marks on the screen shown, one line each (empty: every piece is marked and named). */
export async function checkPieces(page) {
  const arg = JSON.stringify({
    kinds: DESK_PIECE_KINDS,
    holders: DESK_HOLDERS,
    layers: LAYERS,
    overlays: OVERLAYS,
  });
  return page.evaluate(
    `(() => { const __name = (f) => f; return (${faultsIn})(${arg}, ${pieceIdOf}); })()`,
  );
}

function faultsIn({ kinds, holders, layers, overlays }, idOf) {
  const PIECE = '[data-piece]';
  const shown = (el) =>
    el.getBoundingClientRect().width > 0 &&
    el.getBoundingClientRect().height > 0 &&
    el.checkVisibility({ visibilityProperty: true, opacityProperty: false }) &&
    !el.closest('[aria-hidden="true"], [inert]');
  const describe = (el) => {
    const name = el.getAttribute('aria-label') ?? el.getAttribute('title') ?? el.textContent ?? '';
    const classes = (el.getAttribute('class') ?? '').trim().split(/\s+/).slice(0, 2).join('.');
    return `<${el.localName}${classes && `.${classes}`}> « ${name.trim().replace(/\s+/g, ' ').slice(0, 40)} »`;
  };
  const named = (list) => list.map((k) => `[data-piece="${k}"]`).join(',');
  const over = named([...layers, ...overlays]);
  const open = [...document.querySelectorAll(named(layers))].filter(shown);
  const read = (el) => shown(el) && (!open.length || !!el.closest(over));
  const faults = new Set();
  const CONTROLS =
    'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=radio], [role=switch], [role=checkbox]';
  for (const el of document.querySelectorAll(CONTROLS)) {
    if (!read(el)) continue;
    const piece = el.closest(PIECE);
    if (!piece || (piece !== el && holders.includes(piece.dataset.piece)))
      faults.add(`sans marque : ${describe(el)}`);
  }
  const seen = new Map();
  for (const el of document.querySelectorAll(PIECE)) {
    if (!read(el)) continue;
    const kind = el.dataset.piece;
    const id = idOf(el, kinds);
    if (!Object.hasOwn(kinds, kind)) faults.add(`genre inconnu « ${kind} » : ${describe(el)}`);
    else if (!id) faults.add(`${kind} sans id : ${describe(el)}`);
    const holder = el.parentElement.closest(PIECE);
    if (!seen.has(holder)) seen.set(holder, new Set());
    const at = `${kind} « ${id} »`;
    if (seen.get(holder).has(at))
      faults.add(`${at} deux fois dans ${holder ? holder.dataset.piece : 'écran'}`);
    seen.get(holder).add(at);
  }
  return [...faults];
}

/** What a kept reading of a desktop screen was made with: read again when one of these changes, never for a change of
 * the phone's list. `pieceIdOf` is read as text: it lies in the file that also holds that list. */
export const READERS = [
  'tests/journeys/lib/pieces-desktop.mjs',
  'tests/journeys/lib/pieces.mjs',
  'tests/journeys/lib/piece-label.mjs',
  'src/piece-kinds.ts',
  'pieceIdOf',
];
export const readerText = (name) => (name === 'pieceIdOf' ? String(pieceIdOf) : null);
