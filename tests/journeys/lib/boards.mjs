/* global document -- used inside the page */
// The app against its boards (`--boards <folder>` of play.mjs): each state reached is compared with the board its map
// entry names, read from a local copy of the canvas (`<folder>/canvas.json` and its `.dc.html` files). Both screens are
// read the same way: their marked pieces (readPage), each with its text, its size, its place, whether it is on
// (pressed, ticked, chosen) and whether it is greyed out. Any difference fails the state.
import fs from 'node:fs';
import path from 'node:path';
import { readScreen } from './pieces.mjs';
import { repo } from './start.mjs';
import { isDataWord, wordsOf } from './ui-texts.mjs';

/** How far a piece's size or place may differ from its board's, in pixels (half-pixel rounding of both sides). */
const NEAR = 1;

/** The local copy of a canvas: board file by title. */
export function loadCanvas(dir) {
  const file = path.join(dir, 'canvas.json');
  if (!fs.existsSync(file)) throw new Error(`No canvas copy in ${dir} (canvas.json missing)`);
  const canvas = JSON.parse(fs.readFileSync(file, 'utf8'));
  const byTitle = new Map();
  for (const [name, b] of Object.entries(canvas.boards ?? {}))
    byTitle.set(b.title, { file: name, ...b });
  return { dir, byTitle };
}

// The board's fonts are asked of Google Fonts; the app bundles the same ones (@fontsource): the board gets those.
const FONTS = [
  ['outfit', ['300', '400', '500', '600']],
  ['dm-mono', ['400', '500']],
];
function fontCss() {
  let css = '';
  for (const [family, weights] of FONTS)
    for (const w of weights) {
      const dir = path.join(repo, 'node_modules/@fontsource', family);
      css += fs
        .readFileSync(path.join(dir, `${w}.css`), 'utf8')
        .replace(/url\(\.\/files\//g, `url(http://boards.local/fonts/${family}/`);
    }
  return css;
}

/**
 * Opens a board of the canvas copy in a page of its size, with no outside request: the board's files come from the
 * copy, its fonts from the app's own.
 */
export async function openBoard(browser, canvas, board) {
  const context = await browser.newContext({
    viewport: { width: board.w, height: board.h },
    deviceScaleFactor: 1,
    locale: 'fr-FR',
  });
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === 'fonts.googleapis.com')
      return route.fulfill({ contentType: 'text/css', body: fontCss() });
    if (url.hostname !== 'boards.local') return route.abort('blockedbyclient');
    if (url.pathname.startsWith('/fonts/')) {
      const [, , family, file] = url.pathname.split('/');
      return route.fulfill({
        path: path.join(repo, 'node_modules/@fontsource', family, 'files', file),
      });
    }
    const file = path.join(canvas.dir, decodeURIComponent(url.pathname));
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ path: file });
  });
  if (!fs.existsSync(path.join(canvas.dir, board.file))) {
    await context.close();
    throw new Error(
      `la planche « ${board.title} » (${board.file}) manque dans la copie ${canvas.dir}`,
    );
  }
  const page = await context.newPage();
  await page.goto(`http://boards.local/${board.file}`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  return { page, context };
}

/** The pieces of a page (the app or a board) as the comparison reads them: their marks only (lib/pieces.mjs). */
export const readPage = (page) => readScreen(page);

const name = (p) => `${p.path}${p.text ? ` « ${p.text.slice(0, 40)} »` : ''}`;

/** `u` lies inside `v` (and is not `v`). */
const within = (u, v) =>
  u !== v && v.x <= u.x && v.y <= u.y && v.x + v.w >= u.x + u.w && v.y + v.h >= u.y + u.h;

/**
 * The differences between the app's screen and its board's, in words. Pieces are matched by their place among the
 * pieces (`path`: kinds and ids, never texts or classes); a piece on one side only is a difference. Of a matched pair:
 * its text, whether it is on, whether it is greyed out, its size, and its place (the gap to the piece above it and to
 * the piece on its left, else to the piece that holds it, else to the screen's edge), each within `NEAR` (1 px). A
 * piece cut by its list's edge is compared for its text and states only. A piece whose size differs already says it:
 * the places of what sits inside it are not reported again (a sheet's size follows its rows: inside it, they are).
 * When the texts differ, the width is not compared (it follows the text).
 *
 * Each difference has a kind: `gap` (the app and its board differ), `review` (a script cannot tell: a drawing, the map
 * or a chart, whose content is compared side by side by a person or an agent; a text a few pixels wider or narrower
 * with the same words and height, which may be the same font rendered slightly differently), or `mark` (a text that a
 * piece holds on one side is loose on the other: a mark is missing), or `data` (the board shows other data than the
 * app's test data: another object in a list, another date or number; its look is not in question). With `detail`, the differences are returned as
 * `{ kind, text, a, b }` (`a`, `b`: the pieces of the app and the board, when there are); else as their texts.
 */
export function compareScreens(app, board, { height = 915, detail = false } = {}) {
  // A piece is missing from a side whose page does not hold it at all (in sight, scrolled away or under a sheet).
  const allA = new Set(app.map((p) => p.path));
  const allB = new Set(board.map((p) => p.path));
  // What is out of sight on either side is not compared (lib/pieces.mjs, readScreen), but for what lies out of sight by
  // its place (its list scrolled away, below the screen's edge): a list is compared whole, however far it is scrolled.
  app = app.filter((p) => !p.out || p.scrolled);
  board = board.filter((p) => !p.out || p.scrolled);
  const problems = [];
  const add = (kind, text, a = null, b = null, info = null) =>
    problems.push({ kind, text, a, b, info });
  const byPath = (list) => {
    const m = new Map();
    for (const p of list) {
      let k = p.path;
      for (let n = 2; m.has(k); n++) k = `${p.path} #${n}`;
      m.set(k, p);
    }
    return m;
  };
  const A = byPath(app);
  const B = byPath(board);
  const pairs = [];
  // A piece on one side only is one difference: the pieces inside it are not reported again.
  const onlyB = [...B.keys()].filter((k) => !A.has(k));
  const onlyA = [...A.keys()].filter((k) => !B.has(k));
  const inside = (k, list) => list.some((q) => k.startsWith(`${q} / `));
  // The app holds the whole of its lists, scrolled away or not: what the board has and the app has not is missing from
  // the app. A board may stop at the bottom of its screen: what the app has further down (scrolled away) is missing
  // from the board only when the board shows that sheet (or screen) whole, nothing of it cut or scrolled away.
  const hiddenB = new Set(board.filter((p) => p.scrolled || p.cut).map((p) => p.layer));
  const layersB = new Set(board.map((p) => p.layer));
  const wholeB = (layer) => layersB.has(layer) && !hiddenB.has(layer);
  // Words one side marks as a piece of their own and the other writes in the text of a piece holding them, however
  // deep (a star drawn as a rating piece beside « 1 » on one side, « 1 ★ » written whole on the other): one missing
  // mark, neither a missing piece nor another text.
  const { unmarked, sameText } = marksAsText(A, B);
  for (const [x, here, there, holder] of unmarked.values())
    add(
      'mark',
      `${name(x)} : une pièce ${here}, du texte de ${holder} ${there}`,
      here === "dans l'app" ? x : null,
      here === "dans l'app" ? null : x,
    );
  for (const [k, b] of B) {
    const a = A.get(k);
    if (a) pairs.push({ a, b });
    else if (!inside(k, onlyB) && !allA.has(b.path) && !unmarked.has(b.path))
      add('gap', `${name(b)} : sur la planche, pas dans l'app`, null, b, { what: 'missing' });
  }
  for (const [k, a] of A)
    if (
      !B.has(k) &&
      !inside(k, onlyA) &&
      !allB.has(a.path) &&
      !unmarked.has(a.path) &&
      (!a.scrolled || wholeB(a.layer))
    )
      add('gap', `${name(a)} : dans l'app, pas sur la planche`, a, null, { what: 'missing' });
  // Measured by what each side draws (readScreen); a piece that draws nothing (an empty box) has no size or place. A
  // piece whose box is painted on one side only (a row's fill in the app, no separator under the last row of a board)
  // is measured by its box on both sides: the eye sees the row, not the width of its text.
  const byBox = (p) => ({ ...p, x: p.box.x, y: p.box.y, w: p.box.w, h: p.box.h });
  const measured = pairs
    .filter((p) => !p.a.cut && !p.b.cut && p.a.drawn !== false && p.b.drawn !== false)
    .map((p) =>
      p.a.box && p.b.box && p.a.fills !== undefined && p.a.fills !== p.b.fills
        ? { a: byBox(p.a), b: byBox(p.b) }
        : p,
    );
  const sizeDiffers = ({ a, b }) =>
    Math.abs(a.h - b.h) > NEAR || (a.text === b.text && Math.abs(a.w - b.w) > NEAR);
  // Inside a resized piece by the marks (what it holds), never by the place: a sheet floats over the map, the map does
  // not hold it.
  const resized = measured.filter((p) => p.a.kind !== 'sheet' && sizeDiffers(p)).map((p) => p.a);
  const report = (p, words, kind = 'gap', info = { what: 'size' }) => {
    if (!resized.some((r) => p.a.path.startsWith(`${r.path} / `)))
      add(kind, `${name(p.a)} : ${words}`, p.a, p.b, info);
  };
  for (const p of pairs) {
    const { a, b } = p;
    // A drawing (the map): its box is compared like any piece's, its content side by side.
    if (DRAWN.has(a.kind)) add('review', `${name(a)} : dessin, à comparer côte à côte`, a, b);
    // A chart draws data (a library draws it): its box is compared, its content is checked on the data.
    else if (DATA_DRAWN.has(a.kind)) continue;
    else if (a.kind === 'screen') compareLoose(a, b, app, board, add);
    else if (a.text !== b.text && !sameText.has(a.path))
      add(
        'gap',
        `${name(a)} : texte « ${a.text} » dans l'app, « ${b.text} » sur la planche`,
        a,
        b,
        { what: 'text' },
      );
    if (a.on !== b.on)
      add(
        'gap',
        `${name(a)} : ${a.on ? 'actif' : 'inactif'} dans l'app, ${b.on ? 'actif' : 'inactif'} sur la planche`,
        a,
        b,
      );
    if (a.off !== b.off)
      add(
        'gap',
        `${name(a)} : ${a.off ? 'grisé' : 'disponible'} dans l'app, ${b.off ? 'grisé' : 'disponible'} sur la planche`,
        a,
        b,
      );
  }
  // The same words a few pixels wider or narrower, at the same height: maybe the same font drawn slightly otherwise.
  const rendering = ({ a, b }) =>
    a.text === b.text &&
    !!a.text &&
    Math.abs(a.h - b.h) <= NEAR &&
    Math.abs(a.w - b.w) <= RENDERING;
  for (const p of measured)
    if (sizeDiffers(p))
      report(
        p,
        `${p.a.w}×${p.a.h} dans l'app, ${p.b.w}×${p.b.h} sur la planche`,
        rendering(p) ? 'review' : 'gap',
      );
  comparePlaces(measured, report, height, rendering);
  const merged = mergeCauses(problems, app, board);
  for (const x of merged) if (x.kind === 'gap' && fromData(x)) x.kind = 'data';
  return detail
    ? merged
    : merged.flatMap((x) => [x.text, ...(x.follows ?? []).map((f) => `↳ ${f.text}`)]);
}

/** A width within this many pixels, with the same words and height, may be rendering: reviewed side by side. */
const RENDERING = 3;
/**
 * The differences that follow from another, each under the one it follows from (`follows`), so that one cause is
 * one line; nothing is dropped. A gap follows from another when:
 * - pieces on one side only lie side by side, or in the place of each other (other objects in a list);
 * - a piece's size follows its own text, or a place at the bottom of the screen it keeps with its size;
 * - a piece's size follows what it holds (a piece more, a row taller, another text), when its edges keep the same
 *   distance to its content on both sides;
 * - a place follows the size of the piece it is measured from, or of the piece that holds it, by the same pixels;
 * - pieces at the same distance from the bottom on both sides: one cause (the app stops above the system bar);
 * - two pieces on one line trade width (one wider by what the other lost);
 * - a place or a width follows a piece on one side only between it and its neighbour, or on its line.
 */
function mergeCauses(problems, app, board) {
  const gaps = problems.filter((x) => x.kind === 'gap' && x.info);
  const pathOf = (x) => (x.a ?? x.b).path;
  const parentOf = (path) => path.slice(0, Math.max(0, path.lastIndexOf(' / ')));
  const layerOf = (x) => (x.a ?? x.b).layer;
  const of = (path, what) => gaps.find((x) => pathOf(x) === path && x.info.what === what);
  const near = (u, v) => Math.abs(u - v) <= NEAR;
  const overlapX = (u, v) => u.x < v.x + v.w && v.x < u.x + u.w;
  const overlapY = (u, v) => u.y < v.y + v.h && v.y < u.y + u.h;
  const sides = { a: app, b: board };
  const pieceOn = (side, path) => sides[side].find((p) => p.path === path);
  const up = new Map();
  const root = (x) => {
    while (up.has(x)) x = up.get(x);
    return x;
  };
  const follow = (x, cause) => {
    if (cause && x !== cause && !up.has(x) && root(cause) !== x) up.set(x, cause);
  };
  const missing = gaps.filter((x) => x.info.what === 'missing');
  const sizes = gaps.filter((x) => x.info.what === 'size');
  const places = gaps.filter((x) => x.info.what === 'place');
  const sideOf = (m) => (m.a ? 'a' : 'b');
  const boxOf = (m) => m.a ?? m.b;

  // Pieces on one side only, side by side or in the place of each other.
  for (const [i, m] of missing.entries())
    for (const n of missing.slice(i + 1)) {
      const u = boxOf(m);
      const v = boxOf(n);
      if (parentOf(pathOf(m)) !== parentOf(pathOf(n)) || layerOf(m) !== layerOf(n)) continue;
      const touch =
        sideOf(m) === sideOf(n)
          ? (overlapX(u, v) &&
              Math.min(Math.abs(u.y + u.h - v.y), Math.abs(v.y + v.h - u.y)) <= 24) ||
            (overlapY(u, v) && Math.min(Math.abs(u.x + u.w - v.x), Math.abs(v.x + v.w - u.x)) <= 24)
          : overlapX(u, v) && overlapY(u, v);
      if (touch) follow(n, m);
    }
  for (const s of sizes) {
    const path = pathOf(s);
    // Its own text.
    follow(s, of(path, 'text'));
    // A place at the bottom it keeps with its size (its top stays).
    const low = of(path, 'place');
    if (low?.info.ref === 'bottom' && near(low.info.dA - low.info.dB, -(s.a.h - s.b.h)))
      follow(s, low);
  }
  // What it holds, its edges keeping the same distance to it.
  for (const s of sizes) {
    const path = pathOf(s);
    const content = gaps.find(
      (x) =>
        pathOf(x).startsWith(`${path} / `) && ['missing', 'size', 'text'].includes(x.info.what),
    );
    if (!content) continue;
    // By the boxes on both sides (a row without its separator draws only its text).
    const pads = (side, h) => {
      const inner = sides[side]
        .filter((p) => p.path.startsWith(`${path} / `) && !p.cut && !p.out)
        .map((p) => p.box ?? p);
      if (!inner.length) return null;
      const hb = sides[side].find((p) => p.path === path)?.box ?? h;
      const top = Math.min(...inner.map((p) => p.y)) - hb.y;
      const bottom = hb.y + hb.h - Math.max(...inner.map((p) => p.y + p.h));
      return [top, bottom];
    };
    const pa = pads('a', s.a);
    const pb = pads('b', s.b);
    if (pa && pb && near(pa[0], pb[0]) && near(pa[1], pb[1])) follow(s, content);
  }
  for (const pl of places) {
    const { axis, ref, holder, dA, dB } = pl.info;
    const extent = (x) => (axis === 'y' ? x.a.h - x.b.h : x.a.w - x.b.w);
    // The size of the piece it is measured from (its far edge moved), or of the piece that holds it.
    const from = ref !== 'bottom' && ref !== 'edge' ? of(ref, 'size') : null;
    if (from && near(dA - dB, -extent(from))) follow(pl, from);
    const around = holder ? of(holder, 'size') : null;
    if (around && near(dA - dB, extent(around))) follow(pl, around);
  }
  // The same distance from the bottom on both sides.
  const lows = places.filter((x) => x.info.ref === 'bottom');
  for (const [i, x] of lows.entries())
    follow(
      x,
      lows.slice(0, i).find((y) => y.info.dA === x.info.dA && y.info.dB === x.info.dB),
    );
  // Two pieces on one line trading width.
  for (const [i, x] of sizes.entries())
    for (const y of sizes.slice(i + 1))
      if (
        parentOf(pathOf(x)) === parentOf(pathOf(y)) &&
        overlapY(x.a, y.a) &&
        overlapY(x.b, y.b) &&
        near(x.a.h, x.b.h) &&
        near(y.a.h, y.b.h) &&
        near(x.a.w - x.b.w, -(y.a.w - y.b.w))
      )
        follow(y, x);
  // A piece on one side only between a piece and its neighbour, or on its line.
  const between = (x) =>
    missing.find((m) => {
      if (layerOf(m) !== layerOf(x)) return false;
      const side = sideOf(m);
      const me = x[side];
      const box = boxOf(m);
      const { info } = x;
      if (info.what === 'size')
        return (
          near(x.a.h, x.b.h) && parentOf(pathOf(m)) === parentOf(pathOf(x)) && overlapY(box, me)
        );
      if (info.axis === 'y') {
        const ref = info.ref !== 'bottom' && info.ref !== 'edge' ? pieceOn(side, info.ref) : null;
        return (
          !!ref && overlapX(box, me) && box.y >= ref.y + ref.h - 2 && box.y + box.h <= me.y + 2
        );
      }
      // Along a line: a piece more or less on that line shares it otherwise.
      return parentOf(pathOf(m)) === parentOf(pathOf(x)) && overlapY(box, me);
    });
  for (const x of [...places, ...sizes]) follow(x, between(x));

  for (const x of up.keys()) {
    const r = root(x);
    (r.follows ??= []).push(x);
  }
  for (const r of problems) r.follows?.sort((u, v) => problems.indexOf(u) - problems.indexOf(v));
  return problems.filter((x) => !up.has(x));
}

/**
 * The pieces marked on one side only whose words the other side writes without their mark, in a piece holding them:
 * for each piece on both sides, from the innermost out, all the words shown inside it (its own text and the texts of
 * every piece it holds, however deep) are counted on each side; the same words on both sides, with pieces inside it
 * marked on one side only, make each of these (the outermost of them) a missing mark, and the texts of the pieces in
 * between are not compared. `unmarked`: path → [piece, where it is marked, where it is not, the holder's path];
 * `sameText`: the paths whose texts are not compared.
 */
function marksAsText(A, B) {
  const unmarked = new Map();
  const sameText = new Set();
  const depth = (k) => k.split(' / ').length;
  // What is shown between spaces, symbols included (a star).
  const words = (pieces) => {
    const m = new Map();
    for (const p of pieces)
      for (const w of (p.text ?? '').split(/\s+/).filter(Boolean)) m.set(w, (m.get(w) ?? 0) + 1);
    return [...m].sort().join('|');
  };
  const inner = (map, k) => [...map].filter(([j]) => j.startsWith(`${k} / `));
  const holders = [...A.keys()].filter((k) => B.has(k)).sort((u, v) => depth(v) - depth(u));
  for (const k of holders) {
    const inA = inner(A, k);
    const inB = inner(B, k);
    // The outermost pieces inside it marked on one side only, not yet taken by a piece inside it.
    const outermost = (mine, theirs) => {
      const one = mine.filter(([j]) => !theirs.has(j));
      return one.filter(([j]) => !one.some(([i]) => j.startsWith(`${i} / `)));
    };
    // Only what shows words: a piece without any (an icon) on one side only stays a missing piece.
    const worded = (list, map) =>
      list.filter(([j, p]) => words([p, ...inner(map, j).map(([, q]) => q)]) !== '');
    const onlyA = worded(outermost(inA, B), A);
    const onlyB = worded(outermost(inB, A), B);
    const fresh = [...onlyA, ...onlyB].filter(([j]) => !unmarked.has(j));
    if (!fresh.length) continue;
    const all = (map, list) => [map.get(k), ...list.map(([, p]) => p)];
    if (words(all(A, inA)) !== words(all(B, inB))) continue;
    for (const [j, p] of onlyA)
      if (!unmarked.has(j)) unmarked.set(j, [p, "dans l'app", 'sur la planche', k]);
    for (const [j, p] of onlyB)
      if (!unmarked.has(j)) unmarked.set(j, [p, 'sur la planche', "dans l'app", k]);
    sameText.add(k);
    for (const [j] of inA) if (B.has(j)) sameText.add(j);
  }
  return { unmarked, sameText };
}

/**
 * Whether a difference comes from the data the board shows, not from its look: a piece of a record (an object, a
 * photo) on one side only, or a text whose differing words are all data (numbers, or words no text of the app uses:
 * a month, a name). What follows from it follows it.
 */
function fromData(x) {
  if (x.info?.what === 'missing') return !!(x.a ?? x.b).record;
  if (x.info?.what !== 'text') return false;
  const count = (t) => {
    const m = new Map();
    for (const w of wordsOf(t)) m.set(w, (m.get(w) ?? 0) + 1);
    return m;
  };
  const left = (u, v) =>
    [...u].flatMap(([w, n]) => Array(Math.max(0, n - (v.get(w) ?? 0))).fill(w));
  const a = count(x.a.text);
  const b = count(x.b.text);
  const differ = [...left(a, b), ...left(b, a)];
  return differ.length > 0 && differ.every(isDataWord);
}

/** Pieces that are drawings: their content is compared side by side, not by the script. */
const DRAWN = new Set(['map']);
/** Pieces that draw data through a library (a chart): their box only; what they draw is checked against the data. */
const DATA_DRAWN = new Set(['chart']);

/**
 * The texts outside every piece, one by one: a text loose on one side that a piece holds on the other is a missing
 * mark (the piece is named); the others are gaps.
 */
function compareLoose(a, b, app, board, add) {
  const count = (list) => {
    const m = new Map();
    for (const t of list) m.set(t, (m.get(t) ?? 0) + 1);
    return m;
  };
  const left = (mine, theirs) => {
    const other = count(theirs);
    return mine.filter((t) => {
      if (!other.get(t)) return true;
      other.set(t, other.get(t) - 1);
      return false;
    });
  };
  const holderOf = (text, pieces) =>
    pieces.find((p) => p.kind !== 'screen' && (p.leaves ?? []).includes(text));
  const aLeaves = a.leaves ?? [];
  const bLeaves = b.leaves ?? [];
  for (const [mine, theirs, side, pieces] of [
    [bLeaves, aLeaves, 'planche', app],
    [aLeaves, bLeaves, 'app', board],
  ])
    for (const t of left(mine, theirs)) {
      const held = holderOf(t, pieces);
      const other = side === 'planche' ? "dans l'app" : 'sur la planche';
      const here = side === 'planche' ? 'sur la planche' : "dans l'app";
      if (held) add('mark', `« ${t} » : hors des pièces ${here}, dans ${held.path} ${other}`, a, b);
      else add('gap', `« ${t} » : hors des pièces ${here}, absent ${other}`, a, b);
    }
}

/**
 * The places of the matched pieces, each against its neighbours on the board (the same pieces in the app): the gap
 * to the nearest piece above it in its layer (the screen, or the sheet or dialog it is in), else to the top of the
 * piece that holds it, else to the screen's top; near the bottom of the screen, its distance to the bottom edge. Then
 * the same along the line: the gap to the nearest piece on its left, else to the left of its holder, else the edge.
 * A group moved by data above it keeps its gaps: only the gap where the data sits differs.
 */
function comparePlaces(pairs, report, height, rendering) {
  const overlapX = (u, v) => u.x < v.x + v.w && v.x < u.x + u.w;
  const overlapY = (u, v) => u.y < v.y + v.h && v.y < u.y + u.h;
  for (const p of pairs) {
    const { a, b } = p;
    const layer = pairs.filter((q) => q !== p && q.b.layer === b.layer);
    // What holds it: the smallest piece around it.
    const holder = layer
      .filter((q) => within(b, q.b))
      .sort((u, v) => u.b.w * u.b.h - v.b.w * v.b.h)[0];
    // Its neighbours: inside the same holder, neither around it nor inside it.
    const others = layer.filter(
      (q) => !within(b, q.b) && !within(q.b, b) && (holder ? within(q.b, holder.b) : true),
    );
    const bottomGap = (e) => height - (e.y + e.h);
    // A shift of a few pixels next to a piece whose text renders a few pixels wider or narrower follows from it.
    const shifted = (gapA, gapB, by) =>
      Math.abs(gapA - gapB) <= RENDERING && rendering(by) ? 'review' : 'gap';
    // A sheet rises from the bottom of the screen: its place is its bottom (its top follows its size).
    const place = (axis, ref, dA, dB) => ({
      what: 'place',
      axis,
      ref,
      holder: holder?.a.path ?? null,
      dA,
      dB,
    });
    const atBottom = place('y', 'bottom', bottomGap(a), bottomGap(b));
    if (b.kind === 'sheet' && !holder) {
      if (Math.abs(bottomGap(a) - bottomGap(b)) > NEAR)
        report(
          p,
          `à ${bottomGap(a)} px du bas dans l'app, ${bottomGap(b)} sur la planche`,
          'gap',
          atBottom,
        );
    } else if (!b.layer && !holder && bottomGap(b) < 120) {
      if (Math.abs(bottomGap(a) - bottomGap(b)) > NEAR)
        report(
          p,
          `à ${bottomGap(a)} px du bas dans l'app, ${bottomGap(b)} sur la planche`,
          'gap',
          atBottom,
        );
    } else {
      const above = others.filter((q) => q.b.y + q.b.h <= b.y + 2);
      const nearest = (list) =>
        [...list].sort(
          (u, v) =>
            v.b.y + v.b.h - (u.b.y + u.b.h) || Math.abs(u.b.x - b.x) - Math.abs(v.b.x - b.x),
        )[0];
      const upper = nearest(above.filter((q) => overlapX(q.b, b))) ?? nearest(above);
      if (upper) {
        const gapA = a.y - (upper.a.y + upper.a.h);
        const gapB = b.y - (upper.b.y + upper.b.h);
        if (Math.abs(gapA - gapB) > NEAR)
          report(
            p,
            `${gapA} px sous ${upper.a.path} dans l'app, ${gapB} sur la planche`,
            shifted(gapA, gapB, upper),
            place('y', upper.a.path, gapA, gapB),
          );
      } else {
        const topA = a.y - (holder ? holder.a.y : 0);
        const topB = b.y - (holder ? holder.b.y : 0);
        if (Math.abs(topA - topB) > NEAR)
          report(
            p,
            `à ${topA} px du haut ${holder ? `de ${holder.a.path}` : "de l'écran"} dans l'app, ${topB} sur la planche`,
            'gap',
            place('y', 'edge', topA, topB),
          );
      }
    }
    const left = others
      .filter((q) => overlapY(q.b, b) && q.b.x + q.b.w <= b.x + 2)
      .sort((u, v) => v.b.x + v.b.w - (u.b.x + u.b.w))[0];
    if (left) {
      const gapA = a.x - (left.a.x + left.a.w);
      const gapB = b.x - (left.b.x + left.b.w);
      if (Math.abs(gapA - gapB) > NEAR)
        report(
          p,
          `${gapA} px à droite de ${left.a.path} dans l'app, ${gapB} sur la planche`,
          shifted(gapA, gapB, left),
          place('x', left.a.path, gapA, gapB),
        );
    } else {
      const leftA = a.x - (holder ? holder.a.x : 0);
      const leftB = b.x - (holder ? holder.b.x : 0);
      if (Math.abs(leftA - leftB) > NEAR)
        report(
          p,
          `à ${leftA} px du bord gauche ${holder ? `de ${holder.a.path}` : "de l'écran"} dans l'app, ${leftB} sur la planche`,
          'gap',
          place('x', 'edge', leftA, leftB),
        );
    }
  }
}

/**
 * The heights of every piece met during a run, app and boards, to check that one component measures the same on
 * every screen. Pieces are grouped by kind and by the shape of their content: the kinds of the pieces they hold and
 * how many lines their own text takes (a title on two lines makes another shape). A piece cut by its list's edge is
 * left out.
 */
export function createComponentSizes() {
  const sizes = new Map();
  return {
    add(where, side, pieces) {
      for (const c of pieces) {
        if (c.cut || c.out || ['sheet', 'dialog', 'facts', 'context-bar'].includes(c.kind))
          continue;
        const shape = `${c.inner || 'sans pièce'}, ${c.lines} ligne${c.lines > 1 ? 's' : ''}`;
        const id = `${c.kind}|${shape}`;
        if (!sizes.has(id)) sizes.set(id, { kind: c.kind, shape, heights: new Map() });
        const h = sizes.get(id).heights;
        if (!h.has(c.h)) h.set(c.h, new Set());
        h.get(c.h).add(`${side}: ${where}`);
      }
    },
    /** The components whose height differs between screens, in words. */
    report() {
      const out = [];
      for (const { kind, shape, heights } of sizes.values()) {
        const hs = [...heights.keys()].sort((x, y) => x - y);
        if (hs.length < 2 || hs.at(-1) - hs[0] <= NEAR) continue;
        out.push(
          `${kind} [${shape}] : ` +
            hs
              .map(
                (x) =>
                  `${x} px (${[...heights.get(x)].slice(0, 4).join(' ; ')}${heights.get(x).size > 4 ? ' ; …' : ''})`,
              )
              .join(' — '),
        );
      }
      return out;
    },
  };
}

/**
 * One difference to review, side by side: the app (left) and its board (right) cut around the piece (`a`, `b`: its
 * boxes on each side, one may be missing), with room around it, labelled, saved to `file`.
 */
export async function reviewPair(appPage, boardPage, a, b, file) {
  const ROOM = 24;
  const clipOf = (page, p) => {
    const { width, height } = page.viewportSize();
    const x = Math.max(0, Math.floor(p.x - ROOM));
    const y = Math.max(0, Math.floor(p.y - ROOM));
    return {
      x,
      y,
      width: Math.max(1, Math.min(width, Math.ceil(p.x + p.w + ROOM)) - x),
      height: Math.max(1, Math.min(height, Math.ceil(p.y + p.h + ROOM)) - y),
    };
  };
  const shots = await Promise.all([
    appPage.screenshot({ clip: clipOf(appPage, a ?? b) }),
    boardPage.screenshot({ clip: clipOf(boardPage, b ?? a) }),
  ]);
  const page = await boardPage.context().newPage();
  try {
    const img = (buf) => `<img src="data:image/png;base64,${buf.toString('base64')}">`;
    await page.setContent(
      `<body style="margin:0;background:#888;font:14px sans-serif;display:inline-flex;gap:24px;padding:8px">` +
        `<div><div>App</div>${img(shots[0])}</div><div><div>Planche</div>${img(shots[1])}</div></body>`,
    );
    const size = await page.evaluate(() => ({
      width: Math.ceil(document.body.getBoundingClientRect().width),
      height: Math.ceil(document.body.getBoundingClientRect().height),
    }));
    await page.setViewportSize({
      width: Math.max(size.width, 100),
      height: Math.max(size.height, 40),
    });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await page.screenshot({ path: file, fullPage: true });
  } finally {
    await page.close();
  }
}

/** The app's screen (left) and its board (right) in one picture, labelled, saved to `file`. */
export async function sideBySide(appPage, boardPage, file) {
  const [left, right] = await Promise.all([appPage.screenshot(), boardPage.screenshot()]);
  const { width, height } = appPage.viewportSize();
  const page = await boardPage.context().newPage();
  try {
    await page.setViewportSize({ width: width * 2 + 24, height: height + 28 });
    const img = (b) => `<img src="data:image/png;base64,${b.toString('base64')}">`;
    await page.setContent(
      `<body style="margin:0;background:#888;font:14px sans-serif;display:flex;gap:24px">` +
        `<div><div style="height:28px;line-height:28px">App</div>${img(left)}</div>` +
        `<div><div style="height:28px;line-height:28px">Planche</div>${img(right)}</div></body>`,
    );
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await page.screenshot({ path: file });
  } finally {
    await page.close();
  }
}
