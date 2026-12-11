// Gives the mockup boards the data of the journeys' test scenarios: each board takes, from the app's screen of the
// state that names it, the records it shows (which objects, regions, plans), its texts (names, figures, counts), and
// which choices are on, piece by piece through the marks (scripts/mark-boards.mjs). The board's design is kept: only
// its data changes. Rows, facts, chips and the like the app shows more or fewer of are copied from the board's own
// or taken away. Reads the local copy of a canvas (`.boards/<canvas>/`) and writes the changed boards to another
// folder, to be shown to the user and published once approved; the copy itself is never changed.
//
//   node --import tsx scripts/align-boards.mjs <canvas> --screens <file> --out <folder> [--only <state id prefix>]
//     [--from <folder>]   boards to start from in place of the copy's (marked again by scripts/mark-boards.mjs)
//
// `--screens`: the app's screens (`npm run journeys -- phone --screens-dump <file>`, tests/journeys/lib/pieces.mjs
// readScreen). What it cannot carry over (a text with more parts than the board has places for, a piece the board
// does not have) is listed, never guessed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { PIECE_KINDS, pieceIdOf } from '../packages/core/src/piece-kinds.ts';
import { filterCssKey } from '../packages/core/src/filter-keys.ts';
import { BOARDS_DIR, CANVASES } from './boards-copy.mjs';
import { frenchTexts } from './mark-boards.mjs';

// The app's French interface texts (its translations), read once.
let interfaceTexts;
const isInterface = (text) => (interfaceTexts ??= frenchTexts().exact).has(text);

/** Kinds whose pieces are data: as many as the app shows, each with the app's record or value. */
const DATA_KINDS = new Set([
  'row',
  'choice-row',
  'check-row',
  'chip',
  'photo-tile',
  'fact',
  'badge',
  'rating',
  'topbar-title',
  // A line of controls repeated per item (an exposure row): as many as the app shows.
  'line',
]);

/** Buttons inside a data piece: they follow the app's piece, one by one (a delete button on the user's own gear). */
const INSIDE_BUTTONS = new Set(['icon-button', 'button']);

/** The kinds of rows: one named by a translation is part of the interface, never data. */
const ROWS = new Set(['row', 'choice-row', 'check-row']);

/** Data kinds there is one of where they are (a page's title): given the app's data, never added or taken away. */
const ONE_OF = new Set(['topbar-title']);

/** Kinds a board draws by their value (a warning badge in orange, a mosaic badge in purple). */
const VALUE_DRAWN = new Set(['badge']);

const PIECE = '[data-piece]';
// Records named by their place, as the app's screens are read (lib/pieces.mjs, readScreen): never by their data.
const BY_PLACE = { records: 'position' };
const step = (el) =>
  `${el.getAttribute('data-piece')}:${pieceIdOf(el, PIECE_KINDS, BY_PLACE) || '?'}`;
const parentPath = (p) => p.path.split(' / ').slice(0, -1).join(' / ');
const ownStep = (p) => p.path.split(' / ').at(-1);

/**
 * The app's data written the board's way: its minus sign ("−10 °C" where the app writes "-10 °C") and the quotes it
 * puts around a value ('M31'). How data is written is the design's, not the data's: it stays for the comparison to see.
 */
export function inBoardWriting(was, now) {
  if (was === now) return now;
  // The same words written otherwise (an apostrophe, quotes, a space, an ellipsis): the board's writing, whole.
  const plain = (t) =>
    t
      .replace(/[\u2018\u2019\u02bc]/g, "'")
      .replace(/[\u201c\u201d\u00ab\u00bb]/g, '"')
      .replace(/\u2026/g, '...')
      .replace(/[\s\u00a0\u202f]+/g, ' ')
      .replace(/" | "/g, '"')
      .trim();
  if (plain(was) === plain(now)) return was;
  let out = now;
  const quoted = was.match(/^(['"«“‘])(.*)(['"»”’])$/su);
  if (quoted && !/^['"«“‘]/u.test(out)) out = `${quoted[1]}${out}${quoted[3]}`;
  // A sign starts a number: the hyphens of a date ("2025-08-23") are not signs.
  if (/(?<![\p{L}\p{N}])\u2212(?=\d)/u.test(was))
    out = out.replace(/(?<![\p{L}\p{N}])-(?=\d)/gu, '\u2212');
  else if (/(?<![\p{L}\p{N}])-(?=\d)/u.test(was))
    out = out.replace(/(?<![\p{L}\p{N}])\u2212(?=\d)/gu, '-');
  return out;
}

/** The piece around an element, or null. */
const holderOf = (el) => {
  let at = el.parentElement?.closest(PIECE) ?? null;
  // A drawing (the map, a photo) is drawn under what floats over it (a sheet, a bar): it holds no piece
  // (tests/journeys/lib/pieces.mjs).
  while (['map', 'photo'].includes(at?.getAttribute('data-piece')))
    at = at.parentElement?.closest(PIECE) ?? null;
  return at;
};

/** A board element's own text nodes, in order: not inside a piece it holds, not hidden from the screen. */
function ownLeaves(el) {
  const out = [];
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        if (child.textContent.trim()) out.push(child);
      } else if (child.nodeType === 1) {
        if (child.hasAttribute('data-piece')) continue;
        if (child.getAttribute('aria-hidden') === 'true') continue;
        if (['STYLE', 'SCRIPT'].includes(child.tagName)) continue;
        walk(child);
      }
    }
  };
  walk(el);
  return out;
}

/** The elements of a piece that are its own (not inside a piece it holds), itself first. */
const ownElements = (el) => [
  el,
  ...[...el.querySelectorAll('*')].filter((e) => e.closest(PIECE) === el),
];

const ON_ATTRS = ['aria-pressed', 'aria-checked', 'aria-selected'];
const isOn = (el) =>
  ownElements(el).some(
    (e) =>
      ON_ATTRS.some((a) => e.getAttribute(a) === 'true') ||
      (e.matches('input[type=checkbox], input[type=radio]') && e.hasAttribute('checked')),
  );

// How a text looks, as the journeys read it (tests/journeys/lib/pieces.mjs): the design system's classes on the
// elements between it and its piece.
const LOOKS = ['m-mono', 'mob-status--success', 'mob-status--warn', 'mob-status--danger'];
const lookOf = (piece, el) => {
  const found = new Set();
  for (let e = el; e && e !== piece; e = e.parentElement)
    for (const c of LOOKS) if (e.classList.contains(c)) found.add(c);
  return [...found].sort().join(' ');
};

// Greyed out, read as the journeys read it (tests/journeys/lib/pieces.mjs).
const isOff = (el) =>
  ownElements(el).some(
    (e) =>
      (e.hasAttribute('disabled') && e.getAttribute('disabled') !== 'false') ||
      e.getAttribute('aria-disabled') === 'true',
  );

/**
 * Aligns one board with the app's screen of its state. `app`: the pieces of that screen (readScreen). Returns the new
 * source, the changes in words and what could not be carried over.
 */
/**
 * Objects on more pages in the app than on the board (PhoneChipPager: the app's swipe dots, the board without them):
 * the board's pager gets the app's other pages, each object copied from the board's first chip, and the dots row as
 * the component draws it. A page is told by the object's place across the pager.
 */
function alignPager(doc, app, shown, changes) {
  const dots = app.filter((p) => p.kind === 'pager-dots');
  const pagers = [...doc.querySelectorAll('.mob-pager')].filter(
    (el) => shown(el) && !el.querySelector('.mob-pager-dots'),
  );
  if (dots.length !== 1 || pagers.length !== 1) return;
  const holder = parentPath(dots[0]);
  const width = dots[0].box?.w ?? dots[0].w;
  const chips = app.filter((p) => p.kind === 'chip' && parentPath(p) === holder);
  const pageOf = (c) => Math.floor(c.x / width);
  const count = Math.max(0, ...chips.map(pageOf)) + 1;
  const track = pagers[0].querySelector('.mob-pager-track');
  const pages = [...(track?.querySelectorAll('.mob-pager-page') ?? [])];
  const chip = pages[0]?.querySelector('[data-piece="chip"]');
  if (!chip || count <= pages.length) return;
  for (let k = pages.length; k < count; k++) {
    const page = pages[0].cloneNode(false);
    for (const c of chips.filter((x) => pageOf(x) === k)) {
      const copy = chip.cloneNode(true);
      copy.setAttribute('data-record', c.record);
      copy.textContent = c.leaves?.[0] ?? c.text;
      page.append(copy);
    }
    track.append(page);
  }
  const label = (text, n) => (text ?? '').replace(/\d+ sur \d+/, `${n} sur ${count}`);
  [...track.querySelectorAll('.mob-pager-page')].forEach((p, i) =>
    p.setAttribute('aria-label', label(p.getAttribute('aria-label'), i + 1)),
  );
  const row = doc.createElement('div');
  row.className = 'mob-pager-dots';
  row.setAttribute('data-piece', 'pager-dots');
  row.setAttribute('role', 'img');
  row.setAttribute('aria-label', label(pages[0].getAttribute('aria-label'), 1));
  for (let k = 0; k < count; k++) {
    const dot = doc.createElement('span');
    dot.className = k === 0 ? 'mob-pager-dot mob-pager-dot--on' : 'mob-pager-dot';
    row.append(dot);
  }
  track.after(row);
  changes.push(`objets sur ${count} pages, comme dans l'app, avec les points de page`);
}

export function alignBoard(source, app) {
  const window = new Window();
  const doc = new window.DOMParser().parseFromString(source, 'text/html');
  const changes = [];
  const problems = [];
  const shown = (el) => !el.closest('[aria-hidden="true"]');
  const boardKids = (holder) =>
    [...doc.querySelectorAll(PIECE)].filter((el) => shown(el) && holderOf(el) === holder);
  // The app pieces a piece holds (null: the screen's own), in order. The screen lists its pieces in the page's order,
  // each followed by the pieces inside it: unnamed rows share a path, so a row's own are the ones right after it.
  const pieces = app.filter((p) => p.kind !== 'screen');
  const depth = (p) => p.path.split(' / ').length;
  const appKids = (holder) => {
    if (!holder) return pieces.filter((p) => depth(p) === 1);
    const kids = [];
    for (let i = pieces.indexOf(holder) + 1; i < pieces.length; i++) {
      const p = pieces[i];
      if (depth(p) <= depth(holder)) break;
      if (depth(p) === depth(holder) + 1 && parentPath(p) === holder.path) kids.push(p);
    }
    return kids;
  };

  // A text the board shows in an attribute too (an aria-label "Équipement : Équipement 1") follows its leaf.
  const replaceInAttributes = (el, from, to) => {
    if (!from || from === to) return;
    for (const e of ownElements(el))
      for (const attr of ['aria-label', 'title', 'placeholder', 'alt'])
        if (e.getAttribute(attr)?.includes(from))
          e.setAttribute(attr, e.getAttribute(attr).split(from).join(to));
  };

  const setPiece = (b, a) => {
    const where = step(b);
    // Named otherwise than the app's piece (another page's title, a dialog the marking could not name): another piece.
    const otherPiece = pieceIdOf(b, PIECE_KINDS, BY_PLACE) !== a.id;
    for (const [attr, v] of [
      ['data-record', a.record],
      ['data-value', a.value],
    ])
      if ((b.getAttribute(attr) ?? null) !== (v ?? null) && (v !== null || b.hasAttribute(attr))) {
        if (v === null) b.removeAttribute(attr);
        else b.setAttribute(attr, v);
      }
    // A filter's badge is drawn in its band's colours (PhoneFilterBadge): it takes the class of the app's band. A filter
    // of the catalogue, coloured by its own colour, has no class: left as drawn, and said.
    const band = [...b.classList].find((c) => c.startsWith('filter-'));
    if (a.kind === 'badge' && a.record && band) {
      const key = filterCssKey(a.record);
      if (key === 'custom')
        problems.push(`${where} : couleur du filtre « ${a.record} » laissée telle quelle`);
      else if (band !== `filter-${key}`) {
        b.classList.replace(band, `filter-${key}`);
        changes.push(`${where} : couleur ${band} → filter-${key}`);
      }
    }
    // A piece named by its text's key takes the app's key (a fact paired with another of the app's).
    // Only a fact (an item of a photo's list of facts, the photo's data): another piece named by a key is part of the
    // interface, and a board drawing another page's title ("Identifier des supernovae") keeps it for the comparison.
    const ownKey = b.getAttribute('data-key');
    if (
      pieceIdOf(b, PIECE_KINDS, BY_PLACE) !== a.id &&
      PIECE_KINDS[a.kind]?.id.includes('key') &&
      (a.kind === 'fact' || !ownKey)
    ) {
      const key =
        a.value !== null && a.id.endsWith(`=${a.value}`)
          ? a.id.slice(0, -(a.value.length + 1))
          : a.id;
      if (key && key !== a.record && key !== a.value && key !== a.kind)
        b.setAttribute('data-key', key);
    }
    // Texts: the board's own leaves take the app's, in order; leaves the app does not have go, extra ones are copied
    // from the board's last. A chart's texts follow its drawing (an hour at its place on the axis): it stays as it is.
    // So does a piece drawn another way (the board's stars a rating where the app writes them): only the texts both
    // have in the same place change.
    // The map and a photo are drawings too, compared side by side: never aligned.
    if (['chart', 'map', 'photo'].includes(a.kind)) return true;
    const kindsInside = (list) => [...new Set(list)].sort().join(',');
    const sameInside =
      kindsInside(boardKids(b).map((k) => k.getAttribute('data-piece'))) ===
      kindsInside(appKids(a).map((k) => k.kind));
    let leaves = ownLeaves(b);
    let appLeaves = a.leaves ?? [];
    // Lines the app writes after bullets in one text ("• La photo…"), where the board draws a list: one item a line,
    // the bullets themselves left for the comparison.
    const items = [...b.querySelectorAll('li')].filter((li) => li.closest('[data-piece]') === b);
    const lines = appLeaves.flatMap((t) => t.split(/\n•\s*/));
    if (items.length && lines.length > appLeaves.length) {
      const fixed = leaves.length - items.length;
      for (const li of items.slice(Math.max(1, lines.length - fixed))) li.remove();
      for (let k = items.length; k < lines.length - fixed; k++)
        items[0].parentElement.append(items[0].cloneNode(true));
      leaves = ownLeaves(b);
      if (leaves.length === lines.length) {
        appLeaves = lines;
        changes.push(
          `${where} : ${lines.length - fixed} ligne(s) de liste, comme les puces de l'app`,
        );
      }
    }
    // Only a data piece loses or gains texts; an interface piece (a sheet holding a calendar the app draws out of
    // reach) keeps those the app does not give.
    const keepOwn = !sameInside || !DATA_KINDS.has(a.kind);
    // A data piece drawn another way (an exposure line with its filter as a field where the app shows a badge), or
    // with another number of texts: which board text stands for which app text cannot be told, even when there are as
    // many. All stay as drawn, so the comparison shows the difference whole.
    const reshaped =
      keepOwn && (appLeaves.length !== leaves.length || (DATA_KINDS.has(a.kind) && !sameInside));
    // Any piece with another number of texts keeps them all: a dialog listing other warnings (another file's) must not
    // mix the app's first lines with the board's last ones.
    const want =
      reshaped && (DATA_KINDS.has(a.kind) || appLeaves.length !== leaves.length)
        ? leaves.map((n) => n.textContent.trim())
        : keepOwn
          ? leaves.map((n, k) => (k < appLeaves.length ? appLeaves[k] : n.textContent.trim()))
          : appLeaves;
    if (reshaped)
      problems.push(`${where} : dessiné autrement que dans l'app, textes laissés tels quels`);
    const before = leaves.map((n) => n.textContent.trim());
    for (let i = 0; i < Math.min(leaves.length, want.length); i++) {
      const old = leaves[i].textContent;
      const lead = old.match(/^\s*/)[0];
      const trail = old.match(/\s*$/)[0];
      let now = inBoardWriting(old.trim(), want[i]);
      // One interface text never takes the place of another in a piece named otherwise (the supernova page's
      // explanation is not the asteroid page's): that is design, left for the comparison. The same piece's chosen
      // value ("Type Satellite" where the app shows "Comète") is data. Not in a data piece: a fact's label follows its fact, a row's
      // status ("✓ Déjà résolue") its photo.
      if (
        (!DATA_KINDS.has(a.kind) || a.kind === 'topbar-title') &&
        otherPiece &&
        old.trim() !== now &&
        isInterface(old.trim()) &&
        isInterface(now)
      ) {
        problems.push(
          `${where} : texte « ${old.trim()} » sur la planche, « ${now} » dans l'app, laissé tel quel`,
        );
        now = old.trim();
      }
      if (old.trim() !== now) {
        leaves[i].textContent = `${lead}${now}${trail}`;
        replaceInAttributes(b, old.trim(), now);
      }
    }
    for (const n of leaves.slice(want.length)) {
      const parent = n.parentElement;
      if (parent !== b && parent.textContent.trim() === n.textContent.trim()) parent.remove();
      else n.remove();
    }
    if (want.length > leaves.length) {
      const last = leaves.at(-1);
      const model = last && last.parentElement !== b ? last.parentElement : null;
      if (!model)
        problems.push(
          `${where} : ${want.length - leaves.length} texte(s) de l'app sans place sur la planche`,
        );
      else
        for (const text of want.slice(leaves.length).reverse()) {
          const copy = model.cloneNode(true);
          copy.textContent = text;
          model.after(copy);
        }
    }
    const after = ownLeaves(b).map((n) => n.textContent.trim());
    if (before.join('|') !== after.join('|'))
      changes.push(`${where} : « ${before.join(' ')} » → « ${after.join(' ')} »`);
    // Each text takes the app's look (a time in the monospace face, "Pas encore de fenêtre" not; a warning in its
    // colour), on the element that holds that text alone; anything else is left as drawn and reported.
    if (a.looks && !keepOwn) {
      const now = ownLeaves(b);
      now.forEach((n, i) => {
        const look = a.looks[i];
        if (look === undefined || lookOf(b, n.parentElement) === look) return;
        const holder = n.parentElement;
        const alone = holder !== b && holder.textContent.trim() === n.textContent.trim();
        const outer = [];
        for (let e = holder.parentElement; e && e !== b; e = e.parentElement)
          if (LOOKS.some((c) => e.classList.contains(c))) outer.push(e);
        if (!alone || outer.length) {
          problems.push(`${where} : aspect de « ${n.textContent.trim()} » laissé tel quel`);
          return;
        }
        const had = lookOf(b, holder);
        for (const c of LOOKS) holder.classList.remove(c);
        for (const c of look.split(' ').filter(Boolean)) holder.classList.add(c);
        changes.push(
          `${where} : aspect de « ${n.textContent.trim()} » : ${had || 'simple'} → ${look || 'simple'}`,
        );
      });
    }
    // What is typed in its field (a search for "Andromède"): the board's field shows it.
    const fields = ownElements(b).filter(
      (e) =>
        e.matches('input, textarea') &&
        !['checkbox', 'radio', 'range', 'hidden'].includes(e.getAttribute('type')),
    );
    (a.typed ?? []).forEach((v, i) => {
      const f = fields[i];
      // A text area shows its content, not a value attribute.
      if (f?.tagName === 'TEXTAREA') {
        if (f.textContent === v) return;
        f.textContent = v;
        changes.push(`${where} : champ « ${v} »`);
        return;
      }
      if (!f || (f.getAttribute('value') ?? '') === v) return;
      if (v) f.setAttribute('value', v);
      else f.removeAttribute('value');
      changes.push(`${where} : champ « ${v} »`);
    });
    // An empty field shows its placeholder: the record's own data (an object's default name) takes the app's; an
    // interface placeholder ("Rechercher…") is design, left as drawn and listed.
    if (a.kind === 'field' && fields.length === 1 && !(a.typed ?? []).some(Boolean)) {
      const f = fields[0];
      const was = f.getAttribute('placeholder') ?? '';
      const now = a.text ?? '';
      if (!f.getAttribute('value') && was && now && was !== now) {
        if (isInterface(was) || isInterface(now))
          problems.push(
            `${where} : texte indicatif « ${was} » sur la planche, « ${now} » dans l'app`,
          );
        else {
          f.setAttribute('placeholder', now);
          changes.push(`${where} : texte indicatif « ${was} » → « ${now} »`);
        }
      }
    }
    // On or off: the attribute the board uses for it.
    if (a.on !== isOn(b)) {
      const holders = ownElements(b).filter(
        (e) =>
          ON_ATTRS.some((x) => e.hasAttribute(x)) ||
          e.matches('input[type=checkbox], input[type=radio]'),
      );
      if (!holders.length)
        problems.push(
          `${where} : ${a.on ? 'actif' : 'inactif'} dans l'app, la planche n'a pas d'état`,
        );
      for (const e of holders) {
        for (const x of ON_ATTRS) if (e.hasAttribute(x)) e.setAttribute(x, String(a.on));
        if (e.matches('input')) {
          if (a.on) e.setAttribute('checked', '');
          else e.removeAttribute('checked');
        }
      }
      if (holders.length) changes.push(`${where} : ${a.on ? 'activé' : 'désactivé'}`);
    }
    // Greyed out or available (a save button on an empty form): `disabled` on a control, else `aria-disabled`. Not for
    // rows: the app's greyed rows do not say so (Ionic drops `aria-disabled` on an item that is not clickable).
    if (typeof a.off === 'boolean' && a.off !== isOff(b) && !ROWS.has(a.kind)) {
      const controls = ownElements(b).filter((e) => e.matches('button, input, select, textarea'));
      for (const e of controls.length ? controls : [b]) {
        e.removeAttribute('aria-disabled');
        if (!a.off) e.removeAttribute('disabled');
        else if (controls.length) e.setAttribute('disabled', '');
        else e.setAttribute('aria-disabled', 'true');
      }
      changes.push(`${where} : ${a.off ? 'grisé' : 'disponible'}`);
    }
    // Drawn another way, so that no data piece inside comes or goes: only when its data pieces differ (stars where the
    // app writes a figure). A search bar where the app has a field is a difference of look the comparison shows; the
    // rows under it still follow the app.
    const dataInside = (list) => list.filter((k) => DATA_KINDS.has(k));
    return (
      kindsInside(dataInside(boardKids(b).map((k) => k.getAttribute('data-piece')))) ===
      kindsInside(dataInside(appKids(a).map((k) => k.kind)))
    );
  };

  // What a data piece takes with it when it goes or is copied. Its slot: itself, or the entry around it holding it
  // with unmarked controls only (a row and its drag handle), among entries alike. Then the pieces that follow each
  // entry of its kind the same way (a row and its Appliquer / Supprimer choice): taken when every entry but the last
  // is followed by the same, and the last too.
  const sig = (e) => `${e.tagName}.${e.classList[0] ?? ''}`;
  const slotOf = (b) => {
    const kind = b.getAttribute('data-piece');
    let slot = b;
    for (let p = b.parentElement; p?.parentElement && !p.hasAttribute('data-piece');) {
      if ([...p.querySelectorAll(PIECE)].some((x) => x !== b && !b.contains(x))) break;
      const alike = [...p.parentElement.children].some(
        (c) => c !== p && sig(c) === sig(p) && c.querySelector(`[data-piece="${kind}"]`),
      );
      if (!alike) break;
      slot = p;
      p = p.parentElement;
    }
    return slot;
  };
  const groupOf = (b) => {
    const kind = b.getAttribute('data-piece');
    const slot = slotOf(b);
    const sibs = [...slot.parentElement.children];
    // Entries drawn alike only (a chip copied under a heading is not one of the boxes of chips beside it).
    const holds = (e) =>
      sig(e) === sig(slot) &&
      (e.getAttribute('data-piece') === kind || !!e.querySelector(`[data-piece="${kind}"]`));
    const starts = sibs.flatMap((e, i) => (holds(e) ? [i] : []));
    const marked = (e) => e.hasAttribute('data-piece') || !!e.querySelector(PIECE);
    const trailers = starts
      .slice(0, -1)
      .map((st, k) => sibs.slice(st + 1, starts[k + 1]).filter(marked));
    const shapes = new Set(trailers.map((t) => t.map(sig).join('|')));
    // A heading ends an entry: what follows it is another section's.
    const heading = (e) =>
      e.getAttribute('data-piece') === 'section-header' ||
      !!e.querySelector('[data-piece="section-header"]');
    if (shapes.size !== 1 || !trailers[0].length || trailers[0].some(heading)) return [slot];
    const at = sibs.indexOf(slot);
    const k = starts.indexOf(at);
    if (k < starts.length - 1) return [slot, ...trailers[k]];
    const after = sibs
      .slice(at + 1)
      .filter(marked)
      .slice(0, trailers[0].length);
    return after.map(sig).join('|') === [...shapes][0] ? [slot, ...after] : [slot];
  };

  // A row of the interface ("Ajouter un télescope", "Trier par"): its text is one of the app's own, word for word. It
  // never stands for a row of data, nor the reverse; a row whose text a pattern makes ("Nuit du 2026-10-03") is data.
  // (A fact or a title named by its key does take another's data.)
  // An item of a list of records or values (a label chip "Galaxies" beside "LRGB", a value the file would change
  // beside "observationDate"): data, whatever words it shows.
  const amongData = (x) =>
    [...(x.parentElement?.children ?? [])].some(
      (y) =>
        y !== x &&
        y.getAttribute('data-piece') === x.getAttribute('data-piece') &&
        (y.hasAttribute('data-record') || y.hasAttribute('data-value')),
    );
  const boardInterfaceRow = (x) =>
    ROWS.has(x.getAttribute('data-piece')) &&
    !amongData(x) &&
    !x.hasAttribute('data-record') &&
    !x.hasAttribute('data-value') &&
    isInterface(ownLeaves(x)[0]?.textContent.trim() ?? '');
  const appInterfaceRow = (x) =>
    ROWS.has(x.kind) && x.record === null && x.value === null && isInterface(x.leaves?.[0] ?? '');

  // redrawn: the holder is drawn another way than in the app (stars where the app writes a figure); its pieces still
  // take the app's data, but none comes or goes.
  // The page under a sheet or a dialog may be another page than the app's (a window drawn over the plan, opened
  // from the object in the app): their interface pieces (named by a key) mostly differ. That page is a difference
  // the comparison must show: it is left as it is, only what floats over it takes the data.
  const LAYERS = new Set(['sheet', 'dialog', 'toast']);
  const inLayer = (el) =>
    !!el.closest('[data-piece=sheet], [data-piece=dialog], [data-piece=toast]');
  const pageKeysB = new Set(
    [...doc.querySelectorAll(PIECE)]
      .filter(
        (el) =>
          shown(el) &&
          !inLayer(el) &&
          el.hasAttribute('data-key') &&
          !el.hasAttribute('data-record') &&
          !el.hasAttribute('data-value'),
      )
      .map((el) => pieceIdOf(el, PIECE_KINDS, BY_PLACE)),
  );
  const pageKeysA = new Set(
    pieces
      .filter((p) => !p.layer && p.record === null && p.value === null && !LAYERS.has(p.kind))
      .map((p) => p.id),
  );
  for (const common of ['mobile.nav.back']) {
    pageKeysB.delete(common);
    pageKeysA.delete(common);
  }
  const shared = [...pageKeysB].filter((k) => pageKeysA.has(k)).length;
  const hasLayer = pieces.some((p) => LAYERS.has(p.kind));
  const otherPage =
    hasLayer &&
    pageKeysB.size >= 2 &&
    pageKeysA.size >= 2 &&
    shared < Math.min(pageKeysB.size, pageKeysA.size) / 2;
  if (otherPage)
    problems.push(
      `page sous la feuille : une autre que dans l'app (${shared} pièce(s) d'interface en commun sur ${pageKeysB.size}), laissée telle quelle`,
    );

  // The heading each piece is under (the last section header before it), '' above the first.
  const sectionsOf = (list, stepOf) => {
    const at = new Map();
    let key = '';
    for (const x of list) {
      const st = stepOf(x);
      if (st.startsWith('section-header:')) key = st;
      at.set(x, key);
    }
    return at;
  };

  const align = (holder, appHolder, redrawn = false) => {
    // On another page than the app's, only the sheet or dialog over it is aligned.
    const bs = boardKids(holder).filter(
      (x) => holder || !otherPage || LAYERS.has(x.getAttribute('data-piece')),
    );
    // A list the app shows scrolled (a picker opened on the chosen row): the board draws what is in sight, so the
    // data pieces scrolled out above it are left out.
    // Within its heading only: a form scrolled to its exposures still shows the objects of its first heading.
    // One the board draws too (the same key or record: a row under a dialog, a fact scrolled under the sheet's head)
    // stays, paired with it.
    const kidsA = appKids(appHolder);
    const headingA = sectionsOf(kidsA, ownStep);
    const as = kidsA.filter((p, i, list) => {
      if (!appHolder && otherPage && !LAYERS.has(p.kind)) return false;
      if (!p.out || !DATA_KINDS.has(p.kind)) return true;
      if (!ownStep(p).endsWith(':?') && bs.some((x) => step(x) === ownStep(p))) return true;
      const alike = (q) => q.kind === p.kind && !q.out && headingA.get(q) === headingA.get(p);
      return !list.slice(i + 1).some(alike) || list.slice(0, i).some(alike);
    });
    const pairs = [];
    const freeB = new Set(bs);
    const freeA = new Set(as);
    // A line is named by its place: one whose pieces are named otherwise than its neighbours' (the capture field
    // "Gain", "Offset") is first paired with the line of the same look holding the same pieces, so a line the app does
    // not show goes whole. Lines alike (exposures) keep their order.
    const look = (id) => id.replace(/-\d+$/, '');
    // Its fields only: its buttons follow the app's (followInside), its badges are data.
    const holds = (kind) => !INSIDE_BUTTONS.has(kind) && !DATA_KINDS.has(kind);
    const insideB = (x) =>
      boardKids(x)
        .filter((k) => holds(k.getAttribute('data-piece')))
        .map(step)
        .sort()
        .join('|');
    const insideA = (a) =>
      appKids(a)
        .filter((k) => holds(k.kind))
        .map(ownStep)
        .sort()
        .join('|');
    for (const a of as.filter((p) => p.kind === 'line')) {
      const b = bs.find(
        (x) =>
          freeB.has(x) &&
          x.getAttribute('data-piece') === 'line' &&
          look(pieceIdOf(x, PIECE_KINDS, BY_PLACE)) === look(a.id) &&
          insideB(x) === insideA(a),
      );
      if (b) {
        pairs.push([b, a]);
        freeB.delete(b);
        freeA.delete(a);
      }
    }
    for (const a of as) {
      if (!freeA.has(a)) continue;
      const b = bs.find((x) => freeB.has(x) && step(x) === ownStep(a));
      if (b) {
        pairs.push([b, a]);
        freeB.delete(b);
        freeA.delete(a);
      }
    }
    // A board piece that can stand for an app piece: any, but a badge only one of its value (or, unmarked, of its
    // text): a warning badge is not a mosaic one.
    const fits = (b, x) => {
      const kind = b.getAttribute('data-piece');
      if (!VALUE_DRAWN.has(kind)) return true;
      // A badge showing a record (a filter): its words are data; one the board draws without a value is it.
      if (x.record && !b.hasAttribute('data-value')) return true;
      return b.hasAttribute('data-value')
        ? b.getAttribute('data-value') === x.value
        : b.textContent.trim() === x.leaves.join(' ');
    };
    // A piece the board names by nothing or by data (a sheet titled with an object's name, its record another
    // object), alone of its kind on both sides: the same piece.
    const kindsLeft = new Set([...freeB].map((x) => x.getAttribute('data-piece')));
    for (const kind of kindsLeft) {
      const lb = [...freeB].filter((x) => x.getAttribute('data-piece') === kind);
      const la = [...freeA].filter((x) => x.kind === kind);
      if (
        lb.length === 1 &&
        la.length === 1 &&
        (!pieceIdOf(lb[0], PIECE_KINDS, BY_PLACE) ||
          (lb[0].hasAttribute('data-record') && !DATA_KINDS.has(kind))) &&
        fits(lb[0], la[0])
      ) {
        pairs.push([lb[0], la[0]]);
        freeB.delete(lb[0]);
        freeA.delete(la[0]);
      }
    }
    const bSection = sectionsOf(bs, step);
    const aSection = sectionsOf(as, ownStep);
    // The board piece a new one is copied from: of the same kind, under the same heading if there is one, of the same
    // value (a warning badge is not drawn like a mosaic badge); none when the board has no piece of that value.
    const modelFor = (kind, key, a) => {
      const all = bs.filter(
        (x) => x.isConnected && x.getAttribute('data-piece') === kind && !boardInterfaceRow(x),
      );
      const here = all.filter((x) => bSection.get(x) === key);
      // Under a heading the board draws with none of its kind (no point of interest chip): none, for a chip of
      // another heading (a label) would give it a look the board never drew. The comparison shows it missing.
      if (!here.length && key !== '' && bs.some((x) => x.isConnected && step(x) === key))
        return null;
      const pool = here.length ? here : all;
      // Only a badge is drawn by its value; another piece's value is its own (a setup's id), no model has it.
      if (a.value === null || !VALUE_DRAWN.has(kind)) return pool.at(-1);
      const same = (list) => list.filter((x) => x.getAttribute('data-value') === a.value).at(-1);
      return same(pool) ?? same(all) ?? null;
    };
    // Data pieces of another record or value: paired in order, kind by kind.
    for (const kind of DATA_KINDS) {
      // Rows of the interface stay out of the pairing of data (boardInterfaceRow).
      const lb = bs.filter(
        (x) => freeB.has(x) && x.getAttribute('data-piece') === kind && !boardInterfaceRow(x),
      );
      const la = as.filter((x) => freeA.has(x) && x.kind === kind && !appInterfaceRow(x));
      // Drawn another way on the board (other pieces inside: a line of magnitude where the app has facts): a design
      // question, not data. The board's pieces of that kind stay as they are.
      // Buttons aside: one that some rows have and others not (a delete button on the user's own gear) follows each
      // row's app piece (followInside).
      const inner = (list, kidsOf) =>
        [...new Set(list.flatMap(kidsOf).filter((k) => !INSIDE_BUTTONS.has(k)))].sort().join(',');
      const boardInner = inner(
        bs.filter((x) => x.getAttribute('data-piece') === kind),
        (x) => boardKids(x).map((k) => k.getAttribute('data-piece')),
      );
      const appInner = inner(
        as.filter((x) => x.kind === kind),
        (x) => appKids(x).map((k) => k.kind),
      );
      if (lb.length && la.length && boardInner !== appInner) {
        problems.push(
          `${kind} : dessinés autrement que dans l'app (planche : ${boardInner || 'rien'} ; app : ${appInner || 'rien'}), laissés tels quels`,
        );
        for (const x of lb) freeB.delete(x);
        for (const x of la) freeA.delete(x);
        continue;
      }
      // More on the board: they go. More in the app: copies of a board piece of that kind.
      // Only data comes and goes: a piece with a record or a value, one inside such a piece (a fact of an
      // object's row), or one the board names by nothing but its data (a region of made-up name). A row of the
      // interface ("Trier par") the app does not show here stays, and is listed.
      // Unnamed, it is data only when it shows no text of the app's interface: a fact labelled "Équipement" whose
      // name the marking could not settle is a piece of the design the app may lack, and stays to be compared.
      const ownTexts = (x) =>
        [...x.querySelectorAll('*')]
          .filter((e) => !e.children.length)
          .map((e) => e.textContent.trim())
          .filter(Boolean);
      const isData = (x) =>
        // A line is one item's (an exposure): named by its place, data all the same.
        x.getAttribute('data-piece') === 'line' ||
        amongData(x) ||
        (!pieceIdOf(x, PIECE_KINDS, BY_PLACE) && !ownTexts(x).some(isInterface)) ||
        x.hasAttribute('data-record') ||
        x.hasAttribute('data-value') ||
        !!x.parentElement?.closest('[data-record], [data-value]');
      // A list cut by headings ("Hors de vos critères"): pieces are paired, removed and added within their heading.
      const keys = [
        ...new Set([...lb.map((x) => bSection.get(x)), ...la.map((x) => aSection.get(x))]),
      ];
      for (const key of keys) {
        const sb = lb.filter((x) => bSection.get(x) === key);
        const sa = la.filter((x) => aSection.get(x) === key);
        // In order; a badge only with one of its value (or, unmarked, of its text).
        const usedB = new Set();
        const usedA = new Set();
        for (const x of sa) {
          const b = sb.find((y) => !usedB.has(y) && fits(y, x));
          if (!b) continue;
          usedB.add(b);
          usedA.add(x);
          pairs.push([b, x]);
          freeB.delete(b);
          freeA.delete(x);
        }
        const restB = sb.filter((y) => !usedB.has(y));
        const restA = sa.filter((x) => !usedA.has(x));
        // The app shows none of this kind here: its list is drawn another way (rows it does not mark), not empty of
        // data. The board's stay, and the comparison shows them.
        const appHasKind = as.some((x) => x.kind === kind);
        for (const b of restB) {
          // Taken away already with what held it (a badge of a line that went).
          if (!b.isConnected || redrawn || !isData(b) || ONE_OF.has(kind) || !appHasKind) continue;
          changes.push(`${step(b)} : retiré`);
          // With what belongs to it: the entry around it, the pieces that follow each of its kind alike.
          for (const e of groupOf(b)) e.remove();
          freeB.delete(b);
        }
        for (const a of restA) {
          freeA.delete(a);
          // What the app has out of sight (further down its list) is not drawn on the board; but a heading the app
          // shows wholly out of sight (a form scrolled to its exposures) and the board draws keeps all its data.
          const wholeOut =
            key !== '' &&
            bs.some((x) => step(x) === key) &&
            !as.some((x) => x.kind === kind && !x.out && aSection.get(x) === key);
          if (redrawn || (a.out && !wholeOut) || ONE_OF.has(kind)) continue;
          const model = modelFor(kind, key, a);
          if (!model) {
            problems.push(
              `${a.path} : dans l'app, aucune pièce « ${kind} »${a.value === null ? '' : ` de valeur ${a.value}`} à copier sur la planche`,
            );
            continue;
          }
          // The model with what belongs to it (its entry, the pieces that follow it), copied whole.
          const group = groupOf(model);
          const clones = group.map((e) => e.cloneNode(true));
          const slot = group[0];
          const copy =
            slot === model
              ? clones[0]
              : clones[0].querySelectorAll('*')[[...slot.querySelectorAll('*')].indexOf(model)];
          // After the last of its kind under its heading, else just under the heading; in the app's order (below).
          const last = bs
            .filter(
              (x) =>
                x.isConnected && x.getAttribute('data-piece') === kind && bSection.get(x) === key,
            )
            .at(-1);
          const heading = bs.find((x) => step(x) === key);
          if (last)
            groupOf(last)
              .at(-1)
              .after(...clones);
          else if (heading) heading.after(...clones);
          else slot.parentElement.append(...clones);
          bs.push(copy);
          bSection.set(copy, key);
          pairs.push([copy, a]);
          changes.push(`${a.path} : ajouté (copie de ${step(model)})`);
        }
      }
      // A board that draws its list pinned to the bottom (scrolled to its end) while the app shows its top: unpinned.
      if (as.some((x) => x.kind === kind) && !as.find((x) => x.kind === kind).out)
        for (const x of bs)
          if (x.isConnected && x.getAttribute('data-piece') === kind) {
            const pin = x.closest('.dso-end');
            if (pin) {
              pin.classList.remove('dso-end');
              changes.push(`liste de ${kind} montrée depuis son début`);
            }
          }
    }
    for (const b of freeB) problems.push(`${step(b)} : sur la planche, pas dans l'app`);
    for (const a of freeA) if (!a.out) problems.push(`${a.path} : dans l'app, pas sur la planche`);
    // The data pieces of one parent element follow the app's order.
    // Each moves with what belongs to it (groupOf), all measured before anything moves.
    const byParent = new Map();
    for (const [b, a] of pairs) {
      // A piece taken away with what held it (a chip of a line the app shows fewer of) has no place to keep.
      if (!DATA_KINDS.has(a.kind) || !b.isConnected) continue;
      const group = groupOf(b);
      const parent = group[0].parentElement;
      if (!byParent.has(parent)) byParent.set(parent, []);
      byParent.get(parent).push([group, as.indexOf(a)]);
    }
    for (const [parent, list] of byParent) {
      const slots = list
        .map(([g]) => g[0])
        .sort((x, y) => (x.compareDocumentPosition(y) & 4 ? -1 : 1));
      const anchors = slots.map((s) => {
        const mark = doc.createComment('slot');
        parent.insertBefore(mark, s);
        return mark;
      });
      const ordered = [...list].sort((x, y) => x[1] - y[1]).map(([g]) => g);
      ordered.forEach((g, i) => anchors[i].replaceWith(...g));
    }
    for (const [b, a] of pairs) {
      if (DATA_KINDS.has(a.kind)) followInside(b, a);
      align(b, a, !setPiece(b, a));
    }
  };

  // The interface pieces inside a data piece follow its app piece: a row of the app with no delete button loses the
  // board's, one with a button the board's row lacks gets a copy of that button from another row of the board.
  // Every interface piece inside a data piece, as the board draws it before anything changes: where it sits (its
  // parent and next sibling, by tag and class) and a copy, so a row can take the button another row has lost.
  const like = (e, f) => !!e && !!f && e.tagName === f.tagName && e.className === f.className;
  const insideModels = [...doc.querySelectorAll(PIECE)]
    .filter(
      (m) =>
        shown(m) &&
        !DATA_KINDS.has(m.getAttribute('data-piece')) &&
        DATA_KINDS.has(holderOf(m)?.getAttribute('data-piece')),
    )
    .map((m) => ({
      step: step(m),
      holderKind: holderOf(m).getAttribute('data-piece'),
      parent: m.parentElement === holderOf(m) ? null : m.parentElement.cloneNode(false),
      next: m.nextElementSibling?.cloneNode(false) ?? null,
      copy: m.cloneNode(true),
    }));
  const followInside = (b, a) => {
    // Buttons only; one the app has out of sight (behind a sheet) is still there.
    const appSteps = appKids(a).filter((k) => INSIDE_BUTTONS.has(k.kind));
    const kids = boardKids(b).filter((k) => INSIDE_BUTTONS.has(k.getAttribute('data-piece')));
    for (const k of kids)
      if (!appSteps.some((x) => ownStep(x) === step(k))) {
        changes.push(`${step(b)} / ${step(k)} : retiré`);
        k.remove();
      }
    for (const x of appSteps.filter((k) => !k.out)) {
      if (boardKids(b).some((k) => step(k) === ownStep(x))) continue;
      // The same button in another piece of the same kind, and where it sits there.
      const model = insideModels.find(
        (m) => m.step === ownStep(x) && m.holderKind === b.getAttribute('data-piece'),
      );
      if (!model) {
        problems.push(`${x.path} : dans l'app, aucune pièce « ${x.kind} » à copier sur la planche`);
        continue;
      }
      const parent = model.parent
        ? ([...b.querySelectorAll('*')].find((e) => like(e, model.parent)) ?? b)
        : b;
      const before = [...parent.children].find((e) => like(e, model.next)) ?? null;
      parent.insertBefore(model.copy.cloneNode(true), before);
      changes.push(`${step(b)} / ${ownStep(x)} : ajouté (copie)`);
    }
  };
  align(null, null);
  alignPager(doc, app, shown, changes);

  // The texts outside every piece (an object's catalogue line): the app's, in order, when both have as many.
  const screen = app.find((p) => p.kind === 'screen');
  if (screen && !otherPage) {
    const loose = [];
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) {
          if (child.textContent.trim()) loose.push(child);
        } else if (child.nodeType === 1) {
          if (child.hasAttribute('data-piece') || child.getAttribute('aria-hidden') === 'true')
            continue;
          if (['STYLE', 'SCRIPT', 'TEMPLATE'].includes(child.tagName)) continue;
          walk(child);
        }
      }
    };
    walk(doc.body);
    const before = loose.map((n) => n.textContent.trim());
    if (before.length !== screen.leaves.length)
      problems.push(
        `textes hors des pièces : « ${before.join(' | ')} » sur la planche, « ${screen.leaves.join(' | ')} » dans l'app`,
      );
    else
      loose.forEach((n, i) => {
        const was = before[i];
        const now = screen.leaves[i];
        if (was === now) return;
        // An interface text (a heading, a label) is design: it is reported, never replaced by data.
        if (isInterface(was) || isInterface(now)) {
          problems.push(`texte hors des pièces : « ${was} » sur la planche, « ${now} » dans l'app`);
          return;
        }
        const old = n.textContent;
        n.textContent = `${old.match(/^\s*/)[0]}${now}${old.match(/\s*$/)[0]}`;
        changes.push(`texte hors des pièces : « ${was} » → « ${now} »`);
      });
  }

  // Only the body changes: the board's head (its styles, its fonts) stays as written.
  const open = source.search(/<body[^>]*>/i);
  const close = source.search(/<\/body>/i);
  if (open < 0 || close < 0) throw new Error('the board has no <body>');
  const bodyStart = source.indexOf('>', open) + 1;
  const out = source.slice(0, bodyStart) + doc.body.innerHTML + source.slice(close);
  return { source: changes.length ? out : source, changes, problems };
}

function main() {
  const args = process.argv.slice(2);
  const option = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const canvas = args[0];
  const screensFile = option('--screens');
  const outDir = option('--out');
  const only = option('--only');
  const from = option('--from');
  if (!(canvas in CANVASES) || !screensFile || !outDir) {
    console.error(
      'node --import tsx scripts/align-boards.mjs <canvas> --screens <file> --out <folder> [--only <prefix>]',
    );
    process.exitCode = 2;
    return;
  }
  const project = path.join(BOARDS_DIR, canvas, 'project');
  const boards = JSON.parse(fs.readFileSync(path.join(project, 'canvas.json'), 'utf8')).boards;
  const fileOf = new Map(Object.entries(boards).map(([file, b]) => [b.title, file]));
  const screens = JSON.parse(fs.readFileSync(screensFile, 'utf8'));
  const done = new Set();
  let changed = 0;
  for (const [id, state] of Object.entries(screens)) {
    if (only && !id.startsWith(only)) continue;
    const file = fileOf.get(state.title);
    if (!file || done.has(file)) continue;
    done.add(file);
    // `--from`: boards to start from (just marked again) in place of the copy's.
    const fromFile = from && path.join(from, 'project', file);
    const source = fs.readFileSync(
      fromFile && fs.existsSync(fromFile) ? fromFile : path.join(project, file),
      'utf8',
    );
    const result = alignBoard(source, state.pieces);
    console.log(
      `${file} (${state.title}, état ${id}) : ${result.changes.length} changements${result.problems.length ? `, ${result.problems.length} à voir` : ''}`,
    );
    for (const c of result.changes) console.log(`  ${c}`);
    for (const p of result.problems) console.log(`  ! ${p}`);
    if (result.changes.length) {
      changed++;
      const target = path.join(outDir, 'project', file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, result.source);
    }
  }
  console.log(`${changed} planches changées dans ${outDir}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
