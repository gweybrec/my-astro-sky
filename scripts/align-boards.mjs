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
import { DESK_PIECE_KINDS } from '../src/piece-kinds.ts';
import { filterCssKey } from '../packages/core/src/filter-keys.ts';
import { BOARDS_DIR, CANVASES } from './boards-copy.mjs';
import { frenchTexts } from './mark-boards.mjs';
import { sameButTime, withBoardCodes } from '../tests/journeys/lib/live.mjs';

// The app's French interface texts (its translations), read once.
let interfaceTexts;
const isInterface = (text) => (interfaceTexts ??= frenchTexts().exact).has(text);

/** Kinds whose pieces are data: as many as the app shows, each with the app's record or value. */
const PHONE_DATA_KINDS = new Set([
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

/** A row's warning named by its text's key (« Date passée »): it follows the row's record, as its buttons do. */
const isWarning = (kind, id) => kind === 'badge' && /^[\w]+(\.[\w]+)+=/.test(id ?? '');

/** The kinds of rows: one named by a translation is part of the interface, never data. */
const PHONE_ROWS = new Set(['row', 'choice-row', 'check-row']);

/**
 * Each canvas's own list of kinds (the phone's and the desktop's are never mixed), its data kinds, its rows and what
 * floats over its page. The desktop's rows are a frame of the frames panel and a target of a plan.
 */
const BY_CANVAS = {
  phone: {
    kinds: PIECE_KINDS,
    data: PHONE_DATA_KINDS,
    rows: PHONE_ROWS,
    layers: ['sheet', 'dialog', 'toast'],
  },
  desktop: {
    kinds: DESK_PIECE_KINDS,
    data: new Set(['frame-row', 'target-card', 'fact', 'badge', 'rating', 'line']),
    rows: new Set(['frame-row', 'target-card']),
    layers: ['dialog', 'popover', 'toast'],
  },
};
let KINDS = PIECE_KINDS;
let DATA_KINDS = PHONE_DATA_KINDS;
let ROWS = PHONE_ROWS;
let LAYER_KINDS = BY_CANVAS.phone.layers;

/** Data kinds there is one of where they are (a page's title): given the app's data, never added or taken away. */
const ONE_OF = new Set(['topbar-title']);

/** Kinds a board draws by their value (a warning badge in orange, a mosaic badge in purple). */
const VALUE_DRAWN = new Set(['badge']);

/** A catalogue's name of an object (M51, NGC7000, Sh2-101). */
const DESIGNATION = /^[A-Z][A-Za-z]*\d*[ -]?\d+[A-Za-z]?$/;

const PIECE = '[data-piece]';
// Records named by their place, as the app's screens are read (lib/pieces.mjs, readScreen): never by their data.
const BY_PLACE = { records: 'position' };
const step = (el) => `${el.getAttribute('data-piece')}:${pieceIdOf(el, KINDS, BY_PLACE) || '?'}`;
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

const FIGURE = /^\d+$/;

/** The texts of a drawing that are a figure alone, outside the pieces over it. */
function figuresOver(el) {
  const out = [];
  for (const child of el.childNodes)
    if (child.nodeType === 3) {
      if (FIGURE.test(child.textContent.trim())) out.push(child);
    } else if (child.nodeType === 1 && !child.hasAttribute('data-piece') && child.tagName !== 'svg')
      out.push(...figuresOver(child));
  return out;
}

/** The app's lines in the board's order when both say the same ones, figures aside, else null. */
function sameLines(leaves, appLeaves) {
  const shape = (t) => t.trim().replace(/\d+/g, '#');
  const own = leaves.map((n) => shape(n.textContent));
  const lines = appLeaves.flatMap((t) => t.split('\n')).map((t) => t.trim());
  if (own.length !== lines.length || new Set(own).size !== own.length) return null;
  const found = own.map((t) => lines.find((l) => shape(l) === t));
  return found.every((t) => t !== undefined) ? found : null;
}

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
// A box ticked for part of what it stands for ("Tous" with some of its rows ticked): `mixed`, as the journeys read it.
const isOn = (el) =>
  ownElements(el).some(
    (e) =>
      e.getAttribute('aria-checked') === 'mixed' ||
      (e.matches('input[type=checkbox]') && e.hasAttribute('data-indeterminate')),
  )
    ? 'mixed'
    : ownElements(el).some(
        (e) =>
          ON_ATTRS.some((a) => e.getAttribute(a) === 'true') ||
          (e.matches('input[type=checkbox], input[type=radio]') && e.hasAttribute('checked')),
      );

/** A text without its numbers and plurals: the same for one photo and for four. */
const countless = (text) =>
  text
    .replace(/\d+/g, '')
    .replace(/s(?=\s|$)/g, '')
    .replace(/\s+/g, ' ')
    .trim();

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

const MONTHS =
  'janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre'.split('|');

/**
 * The month of a calendar (the library's own on the phone, drawn cell by cell on the board): the app's month, its
 * days under their weekday, and its chosen day, which the app writes in another colour than the others.
 */
function alignCalendar(doc, app, shown, changes) {
  const boards = [...doc.querySelectorAll('.mob-date-calendar')].filter(shown);
  const isMonth = (t) => MONTHS.includes(t.split(' ')[0]) && /^\S+ \d{4}$/.test(t);
  const holders = app.filter(
    (p) => p.leaves?.some(isMonth) && p.leaves.filter((t) => /^\d{1,2}$/.test(t)).length >= 28,
  );
  if (boards.length !== 1 || holders.length !== 1) return;
  const { leaves, styles } = holders[0];
  const title = leaves.find(isMonth);
  const days = leaves.flatMap((t, i) => (/^\d{1,2}$/.test(t) ? [[t, styles?.[i]?.color]] : []));
  const colours = days.map(([, c]) => c);
  const common = [...new Set(colours)].sort(
    (x, y) => colours.filter((c) => c === y).length - colours.filter((c) => c === x).length,
  )[0];
  const chosen = days.filter(([, c]) => c !== common).map(([t]) => t);
  const label = ownLeaves(boards[0]).find((n) => isMonth(n.textContent.trim()));
  const grid = boards[0].lastElementChild;
  const cells = [...(grid?.children ?? [])];
  const blank = cells.find((c) => !c.textContent.trim());
  const on = cells.find((c) => c.querySelector('[aria-current="date"]'));
  const off = cells.find((c) => c.textContent.trim() && c !== on);
  if (!label || !on || !off || chosen.length !== 1) return;
  const was = `${label.textContent.trim()}, ${on.textContent.trim()}`;
  const now = `${title}, ${chosen[0]}`;
  if (was === now) return;
  const [month, year] = title.split(' ');
  // The week starts on Monday.
  const before = (new Date(Date.UTC(Number(year), MONTHS.indexOf(month), 1)).getUTCDay() + 6) % 7;
  const empty = blank ?? off.cloneNode(false);
  const day = (t) => {
    const cell = (t === chosen[0] ? on : off).cloneNode(true);
    ownLeaves(cell)[0].textContent = t;
    return cell;
  };
  grid.replaceChildren(
    ...Array.from({ length: before }, () => empty.cloneNode(true)),
    ...days.map(([t]) => day(t)),
  );
  label.textContent = title;
  changes.push(`calendrier : « ${was} » → « ${now} »`);
}

// The figures of an object's row, told by their shape: an hour, a height in degrees, a magnitude after its word.
const FIGURES = [
  /(?<![\d:])\d{1,2}:\d{2}(?![\d:])/,
  /-?\d+(?=°)/,
  /(?<=\bMag\p{L}* )-?\d+(?:\.\d+)?/u,
];

/**
 * The texts of a board row drawn another way than the app's (its magnitude in a line of text where the app has facts),
 * with the app's data: its names first, then each figure, found by its shape in what the app's row shows. Null when a
 * text cannot be told: the row is then left whole, for half of one object and half of another would be no data at all.
 * A text to take away is null.
 */
function rowTexts(words, names, shownByApp) {
  const all = shownByApp.join(' | ').replace(/\u2212/g, '-');
  let figures = 0;
  let named = 0;
  const out = [];
  for (const word of words) {
    const inside = FIGURES.filter((f) => f.test(word.replace(/\u2212/g, '-')));
    if (!inside.length) {
      if (isInterface(word)) return null;
      out.push(names[named++] ?? null);
      continue;
    }
    let now = word;
    for (const f of inside) {
      const found = all.match(new RegExp(f.source, `g${f.flags}`)) ?? [];
      if (found.length !== 1) return null;
      now = now.replace(f, found[0]);
      figures++;
    }
    out.push(now);
  }
  return figures && named >= names.length ? out : null;
}

/**
 * `tokens`: the design system's filter colours, as `[['--filter-ha-text', '#f99'], …]` (filterTokens).
 * `live`: the screen shows a running clock, whose times stay as drawn (tests/journeys/lib/live.mjs).
 */
export function alignBoard(source, app, { tokens = [], live = false, canvas = 'phone' } = {}) {
  const own = BY_CANVAS[canvas === 'desktop' ? 'desktop' : 'phone'];
  [KINDS, DATA_KINDS, ROWS, LAYER_KINDS] = [own.kinds, own.data, own.rows, own.layers];
  const window = new Window();
  const doc = new window.DOMParser().parseFromString(source, 'text/html');
  const changes = [];
  const problems = [];
  // On the desktop, what a closed fold hides (a plan folded) is out of sight, as the app reads it: never aligned.
  const folded = (el) =>
    canvas === 'desktop' && !!el.closest('details:not([open]) > :not(summary)');
  const shown = (el) => !el.closest('[aria-hidden="true"]') && !folded(el);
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

  // The board's texts for a row drawn another way than the app's (rowTexts), or null: not a row, or not to be told.
  const otherwise = (b, a) => {
    if (!ROWS.has(a.kind)) return null;
    const under = [];
    for (let i = pieces.indexOf(a) + 1; i < pieces.length && depth(pieces[i]) > depth(a); i++)
      under.push((pieces[i].leaves ?? []).join(' '));
    return rowTexts(
      ownLeaves(b).map((n) => n.textContent.trim()),
      a.leaves ?? [],
      under,
    );
  };

  // A text the board shows in an attribute too (an aria-label "Équipement : Équipement 1") follows its leaf.
  const isCount = (t) => /^\d+$/.test(t);
  const renameIn = (e, from, to) => {
    for (const attr of ['aria-label', 'title', 'placeholder', 'alt'])
      if (e.getAttribute(attr)?.includes(from))
        e.setAttribute(attr, e.getAttribute(attr).split(from).join(to));
  };
  const replaceInAttributes = (el, from, to) => {
    if (!from || from === to) return;
    for (const e of ownElements(el)) renameIn(e, from, to);
  };

  // Warnings the app shows on one of its rows here: one the app has nowhere is the board's design, left to compare.
  const warnings = new Set(pieces.filter((p) => isWarning(p.kind, p.id)).map(ownStep));
  // What a board piece holds, but for a warning the app shows nowhere on this screen (« Ajusté » on a position the
  // user moved): one more piece on the board, not another drawing of the row.
  const drawnKids = (b) =>
    boardKids(b).filter(
      (k) =>
        !isWarning(k.getAttribute('data-piece'), pieceIdOf(k, KINDS, BY_PLACE)) ||
        warnings.has(step(k)),
    );

  // A photo's card: each text of the app's goes to its own place (its state over the picture, its name, its chips by
  // kind), wherever the board's card has fewer or others. False when the app's texts do not say what they are.
  // A point of interest keeps the board's icon and colour (read now: its card may take another's data).
  const poi = doc.querySelector('.mob-tag--poi')?.cloneNode(true);
  const setTile = (b, a, where) => {
    const parts = (a.leaves ?? []).map((text, i) => ({
      text,
      is: (cls) => (a.looks?.[i] ?? '').split(' ').includes(cls),
    }));
    const name = parts.find((p) => p.is('mob-photo-card-name'));
    const nameOnBoard = b.querySelector('.mob-photo-card-name, .mob-photo-name');
    if (!name || !nameOnBoard) return false;
    const before = b.textContent.trim();
    const was = nameOnBoard.textContent.trim();
    const make = (cls) => {
      const e = doc.createElement('span');
      e.setAttribute('class', cls);
      return e;
    };
    nameOnBoard.textContent = name.text;
    const state = parts.find((p) => p.is('mob-photo-state'));
    // A state in words the app has nowhere ("Non terminée" where it writes "En cours") is the board's wording, not
    // another photo's state: left for the comparison.
    const stateWas = b.querySelector('.mob-photo-state')?.textContent.trim();
    if (state && stateWas && stateWas !== state.text && !isInterface(stateWas)) {
      problems.push(
        `${where} : état « ${stateWas} » sur la planche, « ${state.text} » dans l'app, laissé tel quel`,
      );
      state.text = stateWas;
    }
    // The older card is marked with the object written under it: the button it holds is its picture.
    const tile = b.querySelector('.mob-photo-tile') ?? b;
    const picture = b.querySelector('.mob-photo-card-picture') ?? tile;
    b.querySelector('.mob-photo-state')?.remove();
    tile.classList.remove('mob-photo-tile--state');
    if (state) {
      const busy = state.is('mob-photo-state--busy');
      const drawn = make(`mob-photo-state m-caption${busy ? ' mob-photo-state--busy' : ''}`);
      if (busy) {
        drawn.append(make('auto-solve-spinner'));
        drawn.firstElementChild.setAttribute('aria-hidden', 'true');
      }
      drawn.append(state.text);
      picture.append(drawn);
      if (tile.classList.contains('mob-photo-tile')) tile.classList.add('mob-photo-tile--state');
    }
    const label = state ? `${name.text} : ${state.text}` : name.text;
    if (tile.hasAttribute('aria-label')) tile.setAttribute('aria-label', label);
    const chips = parts.flatMap((p) => {
      const kind = ['setup', 'poi', 'label', 'dso', 'more'].find((k) => p.is(`mob-tag--${k}`));
      return kind ? [{ kind, text: p.text }] : [];
    });
    const caption = b.querySelector('.mob-photo-card-caption');
    if (caption) {
      caption.querySelector('.mob-tags')?.remove();
      if (chips.length) {
        const list = make('mob-tags');
        for (const { kind, text } of chips) {
          const chip = make(`mob-tag${kind === 'dso' ? '' : ` mob-tag--${kind}`} m-caption`);
          if (kind === 'poi' && poi) {
            chip.setAttribute('style', poi.getAttribute('style') ?? '');
            chip.append(...[...poi.querySelectorAll('svg')].map((svg) => svg.cloneNode(true)));
          }
          if (kind === 'more') chip.setAttribute('aria-label', `${text.replace('+', '')} de plus`);
          chip.append(text);
          list.append(chip);
        }
        caption.append(list);
      }
    }
    // The older card writes its object under the picture.
    const object = (tile === b ? b.parentElement : b)?.querySelector('.mob-photo-id');
    if (object) object.textContent = chips.find((c) => c.kind === 'dso')?.text ?? '';
    if (b.textContent.trim() !== before) changes.push(`${where} : photo « ${was} » → « ${label} »`);
    return true;
  };

  // A row whose title is the interface's in the app ("En attente", no star chosen yet), data on the board ("Deneb",
  // chosen) or a field: the same row at another step, drawn its own way. It stays, for the comparison.
  const otherStep = (b, a) => {
    if (a.kind !== 'row' || !a.record) return false;
    const titleOf = (texts) => texts.find((x) => /\p{L}/u.test(x)) ?? '';
    const now = titleOf(a.leaves ?? []);
    const was = titleOf(ownLeaves(b).map((n) => n.textContent.trim()));
    const field = b.querySelector('input:not([type=checkbox], [type=radio])');
    // Numbered otherwise too ("3" the second of the rows left, the point 2 being placed above them).
    const lead = ownLeaves(b).find((n) => n.parentElement.matches('.mob-row-lead'));
    const moved =
      !!lead && /^\d+$/.test(a.leaves?.[0] ?? '') && lead.textContent.trim() !== a.leaves[0];
    // A window with no filter takes the interface's words for a title ("Fenêtre d'observation"): the same step when its
    // other texts are written alike ("22:30 – 00:00", "30 × 180 s"). A number alone ("2") says nothing of it.
    const figures = (texts) =>
      texts
        .filter((x) => /\d\D+\d/.test(x))
        .map((x) => x.replace(/\d+/g, '#'))
        .join('|');
    const written = figures(a.leaves ?? []);
    if (!moved && written && written === figures(ownLeaves(b).map((n) => n.textContent.trim())))
      return false;
    // An acronym ("UTC") is the interface's and data alike: never a step.
    if (!moved && (!/\p{Ll}/u.test(now) || !isInterface(now) || (was ? isInterface(was) : !field)))
      return false;
    return true;
  };

  // A record's row with another number of texts than the app's (an object without a name of its own, where the board
  // draws one that has a name) is drawn as another row of its look that has that number, so that each text of the app
  // falls in its own place. With no such row it stays, and is told of.
  const rowDrawings = [];
  const likeTexts = () => {
    const pathOf = (el) => {
      const steps = [];
      for (let at = el; at; at = at.parentElement?.closest(PIECE)) steps.unshift(step(at));
      return steps.join(' / ');
    };
    const rows = [...doc.querySelectorAll('[data-piece="row"][data-record]')];
    rowDrawings.push(...rows.map((b) => [b, ownLeaves(b).length, b.innerHTML]));
    for (const [b, count] of rowDrawings) {
      const a = app.find((p) => p.kind === 'row' && p.record && p.path === pathOf(b));
      if (!a?.leaves?.length || a.leaves.length === count || otherStep(b, a)) continue;
      const model = rowDrawings.find(
        ([m, n]) =>
          n === a.leaves.length && m.parentElement === b.parentElement && sig(m) === sig(b),
      );
      if (model) b.innerHTML = model[2];
    }
  };

  const setPiece = (b, a) => {
    const where = step(b);
    // Named otherwise than the app's piece (another page's title, a dialog the marking could not name): another piece.
    const otherPiece = pieceIdOf(b, KINDS, BY_PLACE) !== a.id;
    for (const [attr, v] of [
      ['data-record', a.record],
      ['data-value', a.value],
    ])
      if ((b.getAttribute(attr) ?? null) !== (v ?? null) && (v !== null || b.hasAttribute(attr))) {
        if (v === null) b.removeAttribute(attr);
        else b.setAttribute(attr, v);
      }
    if (a.kind === 'photo-tile' && setTile(b, a, where)) return true;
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
      pieceIdOf(b, KINDS, BY_PLACE) !== a.id &&
      KINDS[a.kind]?.id.includes('key') &&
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
    // The map and a photo are drawings too, compared side by side: never aligned, but for the figures set over it (the
    // date and hour between their + and − buttons), when both have as many.
    if (a.kind === 'map') {
      const figures = figuresOver(b);
      const theirs = (a.leaves ?? []).filter((l) => FIGURE.test(l));
      if (figures.length === theirs.length)
        figures.forEach((n, i) => {
          const was = n.textContent.trim();
          if (was === theirs[i]) return;
          n.textContent = n.textContent.replace(was, () => theirs[i]);
          changes.push(`${where} : « ${was} » → « ${theirs[i]} »`);
        });
    }
    if (['chart', 'map', 'photo'].includes(a.kind)) return true;
    // A dialog that says the same lines in another order (its warning last, the app's first) keeps its order and its
    // looks: each line takes the figures of the app's same one.
    const inOrder = a.kind === 'dialog' ? sameLines(ownLeaves(b), a.leaves ?? []) : null;
    // A message the board writes in several runs (a date kept on one line), the app in one: one text.
    if (!inOrder && a.kind === 'dialog' && ownLeaves(b).length > (a.leaves ?? []).length)
      for (const p of [...b.querySelectorAll('p')].filter((x) => x.closest(PIECE) === b))
        if (p.children.length && !p.querySelector(PIECE))
          p.textContent = p.textContent.replace(/\s+/g, ' ').trim();
    // A value the app shows none of: a button's ("Filtre", no filter chosen) and the count worked out beside a field
    // ("57 ×", no exposure typed) are emptied, the button keeping its name.
    const appWords = a.leaves ?? [];
    const count = [...b.querySelectorAll('.mob-input-row-derived')].find(
      (e) => e.closest(PIECE) === b,
    );
    if (
      count?.textContent.trim() &&
      ownLeaves(b).length > appWords.length &&
      !appWords.some(isCount)
    ) {
      changes.push(`${where} : « ${count.textContent} × » retiré`);
      // Emptied, not removed: the row keeps its columns, as in the app.
      if (count.nextElementSibling?.textContent.trim() === '×')
        count.nextElementSibling.textContent = '';
      count.textContent = '';
    }
    const value = b.querySelector('.mob-btn-value');
    const words = ownLeaves(b).map((n) => n.textContent.trim());
    if (
      a.kind === 'button' &&
      value?.textContent.trim() &&
      appWords.length === 1 &&
      words.length === 2 &&
      words[0] === appWords[0]
    ) {
      changes.push(`${where} : valeur « ${words[1]} » retirée`);
      for (const n of ownLeaves(b).slice(1)) n.remove();
      renameIn(b, ` : ${words[1]}`, '');
    }
    const kindsInside = (list) => [...new Set(list)].sort().join(',');
    // A warning of the app's the board draws nowhere ("Date passée") is missing on it, not another drawing of the row:
    // the row takes its data, the comparison shows the warning missing.
    const drawable = (k) =>
      !ROWS.has(a.kind) ||
      !isWarning(k.kind, k.id) ||
      insideModels.some((m) => m.step === ownStep(k));
    const sameInside =
      kindsInside(drawnKids(b).map((k) => k.getAttribute('data-piece'))) ===
      kindsInside(
        appKids(a)
          .filter(drawable)
          .map((k) => k.kind),
      );
    let leaves = ownLeaves(b);
    let appLeaves = a.leaves ?? [];
    if (inOrder) appLeaves = inOrder;
    // Lines the app writes after bullets in one text ("• La photo…"), where the board draws a list: one item a line,
    // the bullets themselves left for the comparison.
    const items = [...b.querySelectorAll('li')].filter((li) => li.closest('[data-piece]') === b);
    const lines = appLeaves.flatMap((t) => t.split(/\n•\s*/));
    if (items.length && lines.length > appLeaves.length) {
      const was = leaves.length;
      const fixed = leaves.length - items.length;
      for (const li of items.slice(Math.max(1, lines.length - fixed))) li.remove();
      for (let k = items.length; k < lines.length - fixed; k++)
        items[0].parentElement.append(items[0].cloneNode(true));
      leaves = ownLeaves(b);
      if (leaves.length === lines.length) {
        appLeaves = lines;
        if (was !== lines.length)
          changes.push(
            `${where} : ${lines.length - fixed} ligne(s) de liste, comme les puces de l'app`,
          );
      }
    }
    // A sentence in several runs (names in bold), the same one in the app with fewer: the extra ones were the names of
    // what this data has not (a horizon the observatory has none of).
    const sentence =
      a.kind === 'helper' &&
      appLeaves.length > 1 &&
      appLeaves.length < leaves.length &&
      leaves[0].textContent.trim() === appLeaves[0] &&
      leaves.slice(appLeaves.length).every((n) => !isInterface(n.textContent.trim()));
    // Only a data piece loses or gains texts; an interface piece (a sheet holding a calendar the app draws out of
    // reach) keeps those the app does not give.
    const keepOwn = !sameInside || !(DATA_KINDS.has(a.kind) || sentence);
    // A row drawn another way whose every text can be told takes the app's data in the board's own drawing.
    const told = sameInside ? null : otherwise(b, a);
    // A data piece drawn another way (an exposure line with its filter as a field where the app shows a badge), or
    // with another number of texts: which board text stands for which app text cannot be told, even when there are as
    // many. All stay as drawn, so the comparison shows the difference whole.
    const reshaped =
      !told &&
      keepOwn &&
      (appLeaves.length !== leaves.length || (DATA_KINDS.has(a.kind) && !sameInside));
    // Any piece with another number of texts keeps them all: a dialog listing other warnings (another file's) must not
    // mix the app's first lines with the board's last ones.
    // But a line's figure ("= 2h00") is the app's one of the same writing, when each has just one: its fields take the
    // app's values, and the total goes with them.
    const figure = (t) => (/\d/.test(t) ? t.trim().replace(/\d+/g, '#') : null);
    const figureOf = (t) => {
      const same = (list) => list.filter((x) => figure(x) === figure(t));
      const own = leaves.map((n) => n.textContent);
      if (a.kind !== 'line' || !figure(t) || same(own).length !== 1) return t;
      return same(appLeaves).length === 1 ? same(appLeaves)[0] : t;
    };
    // Exposures the board writes in one text ("Ha 40 × 300 s · OIII 32 × 300 s"), the app each beside its filter's
    // badge: the app's figures in order, when the text names the same filters and has as many.
    const inOneText = (t) => {
      const figures = appLeaves.filter(figure);
      const filters = appKids(a).flatMap((k) => (k.kind === 'badge' ? (k.leaves ?? []) : []));
      if (a.kind !== 'fact' || figures.length < 2 || filters.length !== figures.length) return t;
      if (new Set(figures.map(figure)).size !== 1) return t;
      const parts = t.split(' · ');
      const shape = figure(figures[0]);
      if (parts.length !== figures.length) return t;
      if (!parts.every((x, i) => x.startsWith(`${filters[i]} `))) return t;
      if (!parts.every((x, i) => figure(x.slice(filters[i].length + 1)) === shape)) return t;
      return parts.map((_, i) => `${filters[i]} ${figures[i]}`).join(' · ');
    };
    const want = told
      ? told.filter((t) => t !== null)
      : reshaped && (DATA_KINDS.has(a.kind) || appLeaves.length !== leaves.length)
        ? leaves.map((n) => inOneText(figureOf(n.textContent.trim())))
        : keepOwn
          ? leaves.map((n, k) => (k < appLeaves.length ? appLeaves[k] : n.textContent.trim()))
          : appLeaves;
    if (reshaped)
      problems.push(`${where} : dessiné autrement que dans l'app, textes laissés tels quels`);
    const before = leaves.map((n) => n.textContent.trim());
    if (told) {
      for (const n of leaves.filter((_, i) => told[i] === null)) {
        const parent = n.parentElement;
        if (parent !== b && !parent.children.length) parent.remove();
        else n.remove();
      }
      leaves = leaves.filter((_, i) => told[i] !== null);
    }
    for (let i = 0; i < Math.min(leaves.length, want.length); i++) {
      const old = leaves[i].textContent;
      const lead = old.match(/^\s*/)[0];
      const trail = old.match(/\s*$/)[0];
      // How far a work under way is (its bar's "42 %"): another figure on every run.
      const running =
        a.kind === 'progress-row' && [old.trim(), want[i]].every((t) => /^\d{1,3}\s%$/.test(t));
      let now =
        running || sameButTime(old.trim(), want[i], live)
          ? old.trim()
          : inBoardWriting(old.trim(), withBoardCodes(want[i], old));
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
      // Nor does a text written in full by the app, with no data in it, replace the board's own wording of a message, a
      // title or a button (a field button shows a value: data). The same words for another number are the same text
      // ("Importer 4 photos", "Importer 1 photo").
      if (
        (['toast', 'section-header'].includes(a.kind) ||
          (a.kind === 'topbar-title' && a.record === null) ||
          (a.kind === 'button' &&
            !b.matches('.mob-btn--field, .mob-select, :has(.mob-btn-caret)'))) &&
        old.trim() !== now &&
        isInterface(now) &&
        countless(old) !== countless(now)
      ) {
        problems.push(
          `${where} : texte « ${old.trim()} » sur la planche, « ${now} » dans l'app, laissé tel quel`,
        );
        now = old.trim();
      }
      // Nor the name of a progress bar (a catalogue's), which its key names: only its count is data.
      if (
        a.kind === 'progress-row' &&
        i === 0 &&
        a.id &&
        old.trim() !== now &&
        /\p{L}/u.test(now)
      ) {
        problems.push(
          `${where} : texte « ${old.trim()} » sur la planche, « ${now} » dans l'app, laissé tel quel`,
        );
        now = old.trim();
      }
      // Nor a page's title on which the app also writes what the page is about ("Identifier les étoiles — M13"): a board that leaves
      // the name out is a difference of design.
      if (a.kind === 'topbar-title' && a.record === null && now.startsWith(`${old.trim()} — `)) {
        problems.push(
          `${where} : texte « ${old.trim()} » sur la planche, « ${now} » dans l'app, laissé tel quel`,
        );
        now = old.trim();
      }
      // Nor the sentence that explains a row of the interface ("Touchez 3 étoiles…"); a short state is data.
      if (
        a.kind === 'row' &&
        a.record === null &&
        leaves[i].parentElement.closest('.mob-row-sub') &&
        old.trim().split(/\s+/).length >= 5 &&
        old.trim() !== now &&
        isInterface(now) &&
        countless(old) !== countless(now)
      ) {
        problems.push(
          `${where} : texte « ${old.trim()} » sur la planche, « ${now} » dans l'app, laissé tel quel`,
        );
        now = old.trim();
      }
      if (old.trim() !== now) {
        leaves[i].textContent = `${lead}${now}${trail}`;
        replaceInAttributes(b, old.trim(), now);
        // The drag handle beside a row names it too ("Déplacer M29.jpg").
        for (const e of ROWS.has(a.kind) ? (b.parentElement?.children ?? []) : [])
          if (e.matches('.mob-drag')) renameIn(e, old.trim(), now);
      }
    }
    for (const n of leaves.slice(want.length)) {
      const parent = n.parentElement;
      if (parent !== b && parent.textContent.trim() === n.textContent.trim()) parent.remove();
      else n.remove();
    }
    // Desktop: the same part drawn with as many texts in another piece of this kind on the board (another card's title,
    // with its catalogue number): its drawing is taken, the app's texts written in it.
    const fuller = (model) => {
      if (canvas !== 'desktop' || !model?.className) return null;
      const room = ownLeaves(model).length + want.length - leaves.length;
      for (const other of doc.querySelectorAll(`[data-piece="${a.kind}"]`)) {
        if (other === b || !shown(other)) continue;
        const same = [...other.querySelectorAll('*')].find(
          (e) => e.className === model.className && e.closest(PIECE) === other,
        );
        if (same && ownLeaves(same).length === room) return same;
      }
      return null;
    };
    const lastParent = leaves.at(-1)?.parentElement;
    const drawn = lastParent && lastParent !== b ? fuller(lastParent) : null;
    if (want.length > leaves.length && drawn) {
      const first = leaves.indexOf(ownLeaves(lastParent)[0]);
      lastParent.innerHTML = drawn.innerHTML;
      ownLeaves(lastParent).forEach((n, j) => {
        const old = n.textContent;
        n.textContent = `${old.match(/^\s*/)[0]}${want[first + j]}${old.match(/\s*$/)[0]}`;
      });
    } else if (want.length > leaves.length) {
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
    // A bar drawn for a count ("46 / 270") is as long as its count says.
    const share = a.kind === 'progress-row' && after.join(' ').match(/(\d+) \/ (\d+)$/);
    if (share && before.join('|') !== after.join('|'))
      for (const bar of b.querySelectorAll('[style*="height: 100%"], .mob-progress-fill'))
        if (/width:\s*[\d.]+%/.test(bar.getAttribute('style') ?? ''))
          bar.setAttribute(
            'style',
            bar
              .getAttribute('style')
              .replace(
                /width:\s*[\d.]+%/,
                `width: ${Math.round((100 * Number(share[1])) / (Number(share[2]) || 1))}%`,
              ),
          );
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
    // The colour of a record (a region's, a filter's): data, on the swatch the board paints it on.
    const painted = a.paint?.swatches ?? [];
    const swatches = ownElements(b).filter(
      (e) => e.classList.contains('mob-swatch') && e.style.getPropertyValue('background'),
    );
    if (painted.length && painted.length === swatches.length)
      swatches.forEach((e, i) => {
        const rgb = painted[i].match(/^rgba\((\d+),(\d+),(\d+),1\)$/);
        const was = e.style.getPropertyValue('background').trim();
        const token = was.match(/^var\((--[\w-]+)\)$/)?.[1];
        if (!rgb || (!token && !/^#[0-9a-f]{6}$/i.test(was))) return;
        const now = `#${rgb
          .slice(1)
          .map((n) => Number(n).toString(16).padStart(2, '0'))
          .join('')}`;
        // A filter's colour is written with the design system's token, as the board writes it.
        const same = tokens.filter(([, hex]) => hex === now).map(([name]) => name);
        if (was.toLowerCase() === now || same.includes(token)) return;
        const written = token && same.length ? `var(${same[0]})` : now;
        e.setAttribute('style', e.getAttribute('style').replace(was, written));
        changes.push(`${where} : pastille ${was} → ${written}`);
      });
    // On or off: the attribute the board uses for it. A suggestion the board highlights is how the list is drawn.
    if (a.on !== isOn(b) && b.getAttribute('role') !== 'option') {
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
          if (a.on === 'mixed') e.setAttribute('data-indeterminate', '');
          else e.removeAttribute('data-indeterminate');
        }
      }
      if (holders.length) changes.push(`${where} : ${a.on ? 'activé' : 'désactivé'}`);
    }
    // Greyed out or available ("Valider" with two stars named out of three): the board's own state, never changed. It is design, or
    // test data to complete in the scenario. Rows are not read: the app's greyed rows do not say so (Ionic drops `aria-disabled`
    // on an item that is not clickable).
    if (typeof a.off === 'boolean' && a.off !== isOff(b) && !ROWS.has(a.kind))
      problems.push(
        `${where} : ${a.off ? 'grisé' : 'disponible'} dans l'app, pas sur la planche, laissé tel quel`,
      );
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
      // A drag handle goes with its row, in the same entry.
      const others = [...p.querySelectorAll(PIECE)].filter(
        (x) => x !== b && !b.contains(x) && x.getAttribute('data-piece') !== 'drag-handle',
      );
      if (others.length) break;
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
  const LAYERS = new Set(LAYER_KINDS);
  const inLayer = (el) => !!el.closest(LAYER_KINDS.map((k) => `[data-piece=${k}]`).join(', '));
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
      .map((el) => pieceIdOf(el, KINDS, BY_PLACE)),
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
  // Also a sheet the board opens over one page where the app has a page of its own, titled otherwise.
  const titleB = doc.querySelector('[data-piece="topbar-title"]')?.textContent.trim();
  const titleA = app.find((p) => p.kind === 'topbar-title' && p.record === null)?.leaves?.[0];
  const ownPage =
    !hasLayer &&
    !!doc.querySelector('[data-piece="sheet"], [data-piece="dialog"]') &&
    !!titleA &&
    !!titleB &&
    countless(titleA) !== countless(titleB);
  const otherPage =
    ownPage ||
    (hasLayer &&
      pageKeysB.size >= 2 &&
      pageKeysA.size >= 2 &&
      shared < Math.min(pageKeysB.size, pageKeysA.size) / 2);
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

  // Whether a board piece is the app's piece `a`, before anything is aligned. A record's place says nothing of what it
  // is (two objects at one place, a label chip and a point of interest of two headings, a list the app shows scrolled):
  // it is the same when it has the record's name (given by this script) or, on a board already marked by places, the
  // same words. Records left are paired in order, under their heading. Anything else goes by its kind and id.
  const standsFor = (b, a) => {
    if (!a.record || !DATA_KINDS.has(a.kind) || ONE_OF.has(a.kind))
      return !ownStep(a).endsWith(':?') && step(b) === ownStep(a);
    if (b.getAttribute('data-piece') !== a.kind || !b.hasAttribute('data-record')) return false;
    if (b.getAttribute('data-record') === a.record) return true;
    const words = ownLeaves(b).map((n) => n.textContent.trim());
    return words.length > 0 && words.join('|') === (a.leaves ?? []).join('|');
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
    const headingB = sectionsOf(bs, step);
    const recordsDrawn = (p) => {
      const key = headingA.get(p);
      const under = key === '' || bs.some((x) => step(x) === key);
      return bs.filter(
        (x) =>
          x.getAttribute('data-piece') === p.kind &&
          !boardInterfaceRow(x) &&
          (!under || headingB.get(x) === key),
      ).length;
    };
    const as = kidsA.filter((p, i, list) => {
      if (!appHolder && otherPage && !LAYERS.has(p.kind)) return false;
      if (!p.out || !DATA_KINDS.has(p.kind)) return true;
      if (bs.some((x) => standsFor(x, p))) return true;
      // A list's first rows under a sheet (held sideways, it stands over the middle of the page): covered, not scrolled.
      if (ROWS.has(p.kind) && p.record && !p.scrolled) return true;
      // The board draws the whole list (as many records as the app has, those scrolled away counted): from its top.
      const listed = (q) => q.kind === p.kind && q.record && headingA.get(q) === headingA.get(p);
      if (ROWS.has(p.kind) && p.record && recordsDrawn(p) >= list.filter(listed).length)
        return true;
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
          look(pieceIdOf(x, KINDS, BY_PLACE)) === look(a.id) &&
          insideB(x) === insideA(a),
      );
      if (b) {
        pairs.push([b, a]);
        freeB.delete(b);
        freeA.delete(a);
      }
    }
    // The kinds of pieces inside a list's items, buttons aside: one that some rows have and others not (a delete button
    // on the user's own gear) follows each row's app piece (followInside).
    const inner = (list, kidsOf) =>
      [...new Set(list.flatMap(kidsOf).filter((k) => !INSIDE_BUTTONS.has(k)))].sort().join(',');
    const boardInner = (kind) =>
      inner(
        bs.filter((x) => x.getAttribute('data-piece') === kind),
        (x) => drawnKids(x).map((k) => k.getAttribute('data-piece')),
      );
    const appInner = (kind) =>
      inner(
        as.filter((x) => x.kind === kind),
        (x) => appKids(x).map((k) => k.kind),
      );
    const bSection = sectionsOf(bs, step);
    const aSection = sectionsOf(as, ownStep);
    // A board draws a list from its first rows: as many of the app's as it has, or as many as the app shows. One
    // further down, out of sight, stands for none of the board's, even the same object.
    const beyond = (a) => {
      if (!a.out || !a.record || !DATA_KINDS.has(a.kind) || ONE_OF.has(a.kind)) return false;
      const key = aSection.get(a);
      const under = bs.some((x) => step(x) === key) || key === '';
      const drawn = bs.filter(
        (x) =>
          x.getAttribute('data-piece') === a.kind &&
          !boardInterfaceRow(x) &&
          (!under || bSection.get(x) === key),
      ).length;
      const list = as.filter((x) => x.kind === a.kind && x.record && aSection.get(x) === key);
      return list.indexOf(a) >= drawn;
    };
    for (const a of as) {
      if (!freeA.has(a) || beyond(a)) continue;
      // The same record under another heading both sides have (a filter among the recent ones on the board, among all
      // in the app) is drawn at another place: not this one.
      const elsewhere = (x) =>
        a.record &&
        bSection.get(x) !== aSection.get(a) &&
        bs.some((y) => step(y) === aSection.get(a)) &&
        as.some((y) => ownStep(y) === bSection.get(x));
      const b = bs.find((x) => freeB.has(x) && standsFor(x, a) && !elsewhere(x));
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
        (!pieceIdOf(lb[0], KINDS, BY_PLACE) ||
          (lb[0].hasAttribute('data-record') && !DATA_KINDS.has(kind))) &&
        fits(lb[0], la[0])
      ) {
        pairs.push([lb[0], la[0]]);
        freeB.delete(lb[0]);
        freeA.delete(la[0]);
      }
    }
    // The board piece a new one is copied from: of the same kind, under the same heading if there is one, of the same
    // value (a warning badge is not drawn like a mosaic badge); none when the board has no piece of that value.
    const oneList = (x, a) => {
      const list = (id) => (id ?? '').replace(/#\d+$/, '');
      return a.record === null && !!a.id && list(pieceIdOf(x, KINDS, BY_PLACE)) === list(a.id);
    };
    const modelFor = (kind, key, a) => {
      const all = bs.filter(
        (x) => x.isConnected && x.getAttribute('data-piece') === kind && !boardInterfaceRow(x),
      );
      const here = all.filter((x) => bSection.get(x) === key);
      // Under a heading the board draws with none of its kind (no point of interest chip): none, for a chip of
      // another heading (a label) would give it a look the board never drew. The comparison shows it missing.
      if (!here.length && key !== '' && bs.some((x) => x.isConnected && step(x) === key))
        return null;
      let pool = here.length ? here : all;
      // One of several rows of one text's key (a list of suggestions, `key#5`): a copy of another of them.
      const ofList = pool.filter((x) => oneList(x, a));
      if (ofList.length) pool = ofList;
      // Only a badge is drawn by its value; another piece's value is its own (a setup's id), no model has it.
      if (kind === 'row' && a.record && a.leaves?.length) {
        const alike = pool.filter((x) => ownLeaves(x).length === a.leaves.length);
        if (alike.length) pool = alike;
      }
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
      const insideB = boardInner(kind);
      const insideA = appInner(kind);
      // Rows whose every text can be told all the same (rowTexts) take the app's data, in the board's drawing.
      const told = () =>
        ROWS.has(kind) &&
        [...new Set(la.map((x) => aSection.get(x)))].every((key) => {
          const sb = lb.filter((x) => bSection.get(x) === key);
          const sa = la.filter((x) => aSection.get(x) === key);
          return (
            sa.every((x, i) => x.out || i < sb.length) &&
            sb.every((x, i) => !sa[i] || otherwise(x, sa[i]) !== null)
          );
        });
      if (lb.length && la.length && insideB !== insideA && !told()) {
        problems.push(
          `${kind} : dessinés autrement que dans l'app (planche : ${insideB || 'rien'} ; app : ${insideA || 'rien'}), laissés tels quels`,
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
        (!pieceIdOf(x, KINDS, BY_PLACE) && !ownTexts(x).some(isInterface)) ||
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
          const free = sb.filter((y) => !usedB.has(y) && fits(y, x));
          // Fewer in the app than on the board: the row the board draws in the app's state ("Échec de la résolution"),
          // which may be drawn otherwise than the first (a chevron, a second line).
          const states = (x.leaves ?? []).filter(isInterface);
          const alike = (y) =>
            states.filter((s) => ownLeaves(y).some((n) => n.textContent.trim() === s)).length;
          const b =
            kind === 'row' && sa.length < sb.length && states.length
              ? free.reduce((u, v) => (alike(v) > alike(u) ? v : u), free[0])
              : free[0];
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
        // Nor is a row of a menu data (the settings' "Connexion à l'ordinateur"): every other row of its list is the interface's.
        const menu =
          ROWS.has(kind) &&
          as
            .filter((x) => x.kind === kind)
            .every((x) => x.record == null && x.value == null && x.id?.includes('.'));
        for (const b of restB) {
          if (menu && !b.hasAttribute('data-record')) continue;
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
          const drawing =
            kind === 'row' &&
            a.record &&
            a.leaves?.length &&
            ownLeaves(copy).length !== a.leaves.length &&
            rowDrawings.find(([m, n]) => n === a.leaves.length && sig(m) === sig(copy));
          if (drawing) copy.innerHTML = drawing[2];
          // An entry drawn in a state of its own (lifted over the list while it is dragged): the copy is a plain one.
          if (slot !== model) {
            const own = (e) => e.classList.length + (e.hasAttribute('style') ? 1 : 0);
            const plain = [...slot.parentElement.children]
              .filter((e) => sig(e) === sig(slot) && !clones.includes(e))
              .reduce((x, y) => (own(y) < own(x) ? y : x), slot);
            for (const attr of ['class', 'style'])
              if (plain.hasAttribute(attr)) clones[0].setAttribute(attr, plain.getAttribute(attr));
              else clones[0].removeAttribute(attr);
          }
          // After the last of its kind under its heading, else just under the heading; in the app's order (below).
          const last = oneList(model, a)
            ? model
            : bs
                .filter(
                  (x) =>
                    x.isConnected &&
                    x.getAttribute('data-piece') === kind &&
                    bSection.get(x) === key,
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
    const elsewhere = new Set(pairs.filter(([b, a]) => otherStep(b, a)).map(([b]) => b));
    // The data pieces of one parent element follow the app's order.
    // Each moves with what belongs to it (groupOf), all measured before anything moves.
    const byParent = new Map();
    for (const [b, a] of pairs) {
      // A piece taken away with what held it (a chip of a line the app shows fewer of) has no place to keep.
      if (!DATA_KINDS.has(a.kind) || !b.isConnected || elsewhere.has(b)) continue;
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
    moveTick(pairs);
    for (const [b, a] of pairs) {
      if (elsewhere.has(b)) {
        problems.push(
          `${step(b)} : « ${ownLeaves(b)
            .map((n) => n.textContent.trim())
            .join(
              ' ',
            )} » sur la planche, « ${(a.leaves ?? []).join(' ')} » dans l'app, une autre étape, laissé tel quel`,
        );
        continue;
      }
      if (DATA_KINDS.has(a.kind)) followInside(b, a);
      align(b, a, !setPiece(b, a));
    }
  };

  // The tick of the chosen row, where no attribute says which row is chosen (a filter's list): it goes to the row the
  // app ticks, drawn as the board draws it.
  const TICK = '20 6 9 17 4 12';
  const moveTick = (pairs) => {
    const rows = pairs.filter(([b, a]) => ROWS.has(a.kind) && a.record && b.isConnected);
    const tickOf = (b) =>
      [...b.querySelectorAll('svg')].find(
        (e) =>
          e.closest(PIECE) === b && e.querySelector('polyline')?.getAttribute('points') === TICK,
      );
    const ticked = (a) => !!a.paint?.icons?.some((i) => i.shape.includes(`points=${TICK}`));
    const had = rows.filter(([b]) => tickOf(b));
    const wants = rows.filter(([, a]) => ticked(a));
    if (!had.length || wants.length !== 1) return;
    if (had.length === 1 && had[0] === wants[0]) return;
    // With the box it is alone in (the row's trailing column). Several: rows copied from the ticked one.
    const boxes = had.map(([b]) => {
      const svg = tickOf(b);
      return svg.parentElement !== b && svg.parentElement.children.length === 1
        ? svg.parentElement
        : svg;
    });
    if (boxes.some((box, i) => box.parentElement !== had[i][0])) return;
    for (const box of boxes) box.remove();
    wants[0][0].append(boxes[0]);
    changes.push(`coche : ${had.map(([, a]) => ownStep(a)).join(', ')} → ${ownStep(wants[0][1])}`);
  };

  // The interface pieces inside a data piece follow its app piece: a row of the app with no delete button loses the
  // board's, one with a button the board's row lacks gets a copy of that button from another row of the board.
  // Every interface piece inside a data piece, as the board draws it before anything changes: where it sits (its
  // parent and next sibling, by tag and class) and a copy, so a row can take the button another row has lost.
  const like = (e, f) => !!e && !!f && e.tagName === f.tagName && e.className === f.className;
  // A badge comes and goes with the box it is alone in (the line of a row's badges).
  const boxOfBadge = (m) => {
    let box = m;
    if (m.getAttribute('data-piece') === 'badge')
      while (box.parentElement !== holderOf(m) && box.parentElement.childNodes.length === 1)
        box = box.parentElement;
    return box;
  };
  const insideModels = [...doc.querySelectorAll(PIECE)]
    .filter(
      (m) =>
        shown(m) &&
        (!DATA_KINDS.has(m.getAttribute('data-piece')) ||
          isWarning(m.getAttribute('data-piece'), pieceIdOf(m, KINDS, BY_PLACE))) &&
        DATA_KINDS.has(holderOf(m)?.getAttribute('data-piece')),
    )
    .map((m) => {
      const box = boxOfBadge(m);
      return {
        step: step(m),
        holderKind: holderOf(m).getAttribute('data-piece'),
        parent: box.parentElement === holderOf(m) ? null : box.parentElement.cloneNode(false),
        next: box.nextElementSibling?.cloneNode(false) ?? null,
        copy: box.cloneNode(true),
      };
    });
  const followInside = (b, a) => {
    // Buttons and warnings only; one the app has out of sight (behind a sheet) is still there.
    const follows = (kind, at, id) =>
      INSIDE_BUTTONS.has(kind) || (ROWS.has(a.kind) && isWarning(kind, id) && warnings.has(at));
    const appSteps = appKids(a).filter((k) => follows(k.kind, ownStep(k), k.id));
    const kids = boardKids(b).filter((k) =>
      follows(k.getAttribute('data-piece'), step(k), pieceIdOf(k, KINDS, BY_PLACE)),
    );
    for (const k of kids)
      if (!appSteps.some((x) => ownStep(x) === step(k))) {
        changes.push(`${step(b)} / ${step(k)} : retiré`);
        boxOfBadge(k).remove();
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
  alignCalendar(doc, app, shown, changes);
  likeTexts();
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
    // The catalogue name of the page's object, the only one on the board: the app's, or, when a sheet covers it there,
    // its title's object.
    const theirs = screen.leaves.filter((l) => DESIGNATION.test(l));
    const object = screen.leaves.length
      ? theirs.length === 1
        ? theirs[0]
        : ''
      : (app.find((p) => p.kind === 'topbar-title')?.record ?? '');
    const named = loose.filter((n) => DESIGNATION.test(n.textContent.trim()));
    if (DESIGNATION.test(object) && named.length === 1) {
      const was = named[0].textContent.trim();
      if (was !== object) {
        named[0].textContent = named[0].textContent.replace(was, () => object);
        changes.push(`texte hors des pièces : « ${was} » → « ${object} »`);
      }
    }
    const before = loose.map((n) => n.textContent.trim());
    if (before.length !== screen.leaves.length)
      problems.push(
        `textes hors des pièces : « ${before.join(' | ')} » sur la planche, « ${screen.leaves.join(' | ')} » dans l'app`,
      );
    else
      loose.forEach((n, i) => {
        const was = before[i];
        const now = screen.leaves[i];
        if (was === now || sameButTime(was, now, live)) return;
        // An interface text (a heading, a label) is design: it is reported, never replaced by data.
        // So is the number of the step shown.
        if (isInterface(was) || isInterface(now) || n.parentElement.matches('.mob-row-lead')) {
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

/** The filter colours of a canvas's design system, by name; one written in several themes keeps each of its values. */
export function filterTokens(dir) {
  const out = [];
  const read = (at) => {
    for (const e of fs.readdirSync(at, { withFileTypes: true })) {
      const file = path.join(at, e.name);
      if (e.isDirectory()) read(file);
      else if (e.name.endsWith('.css'))
        for (const [, name, hex] of fs
          .readFileSync(file, 'utf8')
          .matchAll(/(--filter-[\w-]+-text):\s*(#[0-9a-f]{3}(?:[0-9a-f]{3})?)\s*;/gi)) {
          const long = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex;
          if (!out.some(([n, h]) => n === name && h === long.toLowerCase()))
            out.push([name, long.toLowerCase()]);
        }
    }
  };
  if (fs.existsSync(dir)) read(dir);
  return out;
}

/**
 * The texts outside the pieces of a page under a sheet or a dialog, which the app's reading leaves out: those of the
 * same page (its title and record) read with nothing over it in another state. Returns the pieces with them.
 */
export function withTextsUnder(pieces, screens) {
  const title = pieces.find((p) => p.kind === 'topbar-title');
  const screen = pieces.find((p) => p.kind === 'screen');
  const covers = (list) => list.some((p) => p.kind === 'sheet' || p.kind === 'dialog');
  if (!title?.record || !screen || screen.leaves.length || !covers(pieces)) return pieces;
  const found = new Map();
  for (const other of Object.values(screens)) {
    if (covers(other.pieces)) continue;
    const same = other.pieces.find((p) => p.kind === 'topbar-title');
    const leaves = other.pieces.find((p) => p.kind === 'screen')?.leaves ?? [];
    if (same?.record !== title.record || same.leaves.join() !== title.leaves.join()) continue;
    if (leaves.length) found.set(JSON.stringify(leaves), leaves);
  }
  // Two pages of one title that differ: which one is under cannot be told.
  if (found.size !== 1) return pieces;
  const [leaves] = found.values();
  return pieces.map((p) => (p === screen ? { ...p, leaves } : p));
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
  const tokens = filterTokens(path.join(project, 'ds'));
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
    const result = alignBoard(source, withTextsUnder(state.pieces, screens), {
      tokens,
      live: state.live,
      canvas,
    });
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
