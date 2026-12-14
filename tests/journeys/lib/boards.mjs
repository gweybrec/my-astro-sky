/* global document -- used inside the page */
// The app against its boards (`--boards <folder>` of play.mjs): each state reached is compared with the board its map
// entry names, read from a local copy of the canvas (`<folder>/canvas.json` and its `.dc.html` files). Both screens are
// read the same way: their marked pieces (readScreen), each with its text, its size, its place, whether it is on
// (pressed, ticked, chosen) and whether it is greyed out. Any difference fails the state.
import fs from 'node:fs';
import path from 'node:path';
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
export const FONTS = [
  ['outfit', ['300', '400', '500', '600']],
  ['dm-mono', ['400', '400-italic', '500']],
  ['cormorant-garamond', ['300', '300-italic', '400', '400-italic', '500', '600']],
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

const name = (p) => `${p.path}${p.text ? ` « ${p.text.slice(0, 40)} »` : ''}`;

/** `u` lies inside `v` (and is not `v`). */
const within = (u, v) =>
  u !== v && v.x <= u.x && v.y <= u.y && v.x + v.w >= u.x + u.w && v.y + v.h >= u.y + u.h;

/** The heading each piece is under (the last section header before it in its holder), '' above the first; a heading
 *  `counts` refuses is passed over. */
function headingsOf(side, counts = () => true) {
  const last = new Map();
  const out = new Map();
  for (const p of side) {
    const steps = p.path.split(' / ');
    const holder = steps.slice(0, -1).join(' / ');
    if (p.kind === 'section-header' && counts(p)) last.set(holder, steps.at(-1));
    out.set(p, last.get(holder) ?? '');
  }
  return out;
}

/**
 * Records are named by their place among their kind in their holder, whatever heading they are under: one more chip
 * under "Points d'intérêt" would shift the label chip of the next heading. Where both sides have the headings, the
 * board's records take the places of the app's under the same heading, in order; one the app has not comes after all.
 * A heading the board never draws is passed over: its records follow those above it, as the board lists them.
 */
export function placedByHeading(app, board) {
  const drawn = new Set(board.filter((p) => p.kind === 'section-header').map((p) => p.path));
  const listsOf = (side) => {
    const headings = headingsOf(side, (p) => drawn.has(p.path));
    const lists = new Map();
    for (const p of side) {
      const steps = p.path.split(' / ');
      if (!p.record || !/^[\w-]+:\d+$/.test(steps.at(-1))) continue;
      const at = `${steps.slice(0, -1).join(' / ')}|${p.kind}`;
      lists.set(at, [...(lists.get(at) ?? []), [p, headings.get(p)]]);
    }
    return lists;
  };
  const headers = new Set(app.filter((p) => p.kind === 'section-header').map((p) => p.path));
  const lists = listsOf(app);
  const renamed = new Map();
  for (const [at, rows] of listsOf(board)) {
    const all = lists.get(at);
    const holder = at.slice(0, at.lastIndexOf('|'));
    const inHolder = (h) => (holder ? `${holder} / ${h}` : h);
    if (!all || !rows.every(([, h]) => h === '' || headers.has(inHolder(h)))) continue;
    const count = new Map();
    let extra = all.length;
    for (const [p, h] of rows) {
      const i = count.get(h) ?? 0;
      count.set(h, i + 1);
      const to = all.filter(([, x]) => x === h)[i]?.[0];
      const step = to ? to.path.split(' / ').at(-1) : `${p.kind}:${++extra}`;
      const path = inHolder(step);
      if (path !== p.path) renamed.set(p.path, { path, id: step.slice(p.kind.length + 1) });
    }
  }
  return rename(board, renamed);
}

/** The pieces, those of `renamed` (path → `{ path, id }`) and what they hold under their new path. */
function rename(side, renamed) {
  if (!renamed.size) return side;
  return side.map((p) => {
    for (const [was, to] of renamed) {
      if (p.path === was) return { ...p, path: to.path, id: to.id };
      if (p.path.startsWith(`${was} / `)) return { ...p, path: to.path + p.path.slice(was.length) };
    }
    return p;
  });
}

/**
 * A list the app shows scrolled, drawn on the board from its first row in sight: the board's first row is the app's
 * fourth. Records are named by their place, so the board's rows take the places of the app's rows they are: from the
 * first app row with the same words, when all those above it are scrolled out of sight and every row after it matches.
 * `above`: the paths of the app's rows above, which the board does not draw.
 */
export function placedAsScrolled(app, board) {
  const listsOf = (side) => {
    const lists = new Map();
    for (const p of side) {
      const steps = p.path.split(' / ');
      const own = steps.at(-1).match(/^([\w-]+):(\d+)$/);
      if (!own || !p.record) continue;
      const at = `${steps.slice(0, -1).join(' / ')}|${own[1]}`;
      lists.set(at, [...(lists.get(at) ?? []), p]);
    }
    return lists;
  };
  const lists = listsOf(app);
  const renamed = new Map();
  const above = new Set();
  for (const [at, rows] of listsOf(board)) {
    const all = lists.get(at) ?? [];
    const k = all.findIndex((p) => p.text && p.text === rows[0].text);
    if (k <= 0 || !all.slice(0, k).every((p) => p.out)) continue;
    if (!rows.every((r, i) => all[k + i]?.text === r.text)) continue;
    rows.forEach((r, i) => renamed.set(r.path, all[k + i]));
    for (const p of all.slice(0, k)) above.add(p.path);
  }
  return { board: rename(board, renamed), above };
}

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
  const scrolled = placedAsScrolled(app, placedByHeading(app, board));
  board = sameKeyByNeighbour(app, scrolled.board);
  // A piece is missing from a side whose page does not hold it at all (in sight, scrolled away or under a sheet).
  const allA = new Set(app.map((p) => p.path));
  const allB = new Set(board.map((p) => p.path));
  const wholeApp = app;
  const wholeBoard = board;
  // What is out of sight on either side is not compared (lib/pieces.mjs, readScreen), but for what lies out of sight by
  // its place (its list scrolled away, below the screen's edge): a list is compared whole, however far it is scrolled.
  app = app.filter((p) => !p.out || p.scrolled);
  board = board.filter((p) => !p.out || p.scrolled);
  const problems = [];
  const add = (kind, text, a = null, b = null, info = null) =>
    problems.push({ kind, text, a, b, info });
  // Colours are named by the board's design (its tokens), else the app's. A token with another value on each side
  // is named with its value: the name alone would read the same on both.
  const palettes = [app, board].map((side) => side.find((p) => p.kind === 'screen')?.palette ?? {});
  const palette = { ...palettes[0], ...palettes[1] };
  const tokens = Object.entries(palette);
  for (const [colour, token] of tokens)
    if (tokens.some(([c, t]) => t === token && c !== colour))
      palette[colour] = `${token} ${colour}`;
  const named = nameUnnamed(app, board);
  board = named.board;
  for (const [was, is] of named.renamed) {
    const a = app.find((p) => p.path === is);
    // Another record on the board (other words where the app names its piece by a record): not the same piece with
    // its name missing; its words and look are other data (fromData).
    const b = board.find((p) => p.path === is);
    if (a?.record && b?.byPlace && a.text !== b.text) continue;
    add('mark', `${name(a)} : marquée dans l'app, sans nom sur la planche (${was})`, a, null);
  }
  // Pieces of a list named by their words: one missing mark for all, the board's list marked before the app's.
  for (const [was, n] of named.byWords) {
    const at = was.slice(0, -2);
    add('mark', `${at} (${n} pièces) : marquées dans l'app, sans nom sur la planche (${was})`);
  }
  // A piece titled by data in the app, named by its title's key on the board: other data; its own words are not
  // compared again, what it holds is.
  for (const [was, is] of named.retitled) {
    const a = app.find((p) => p.path === is);
    const b = board.find((p) => p.path === is);
    if (a && b)
      add(
        'data',
        `${name(a)} : « ${b.text.slice(0, 40)} » sur la planche (nommée ${was.split(' / ').at(-1)}), un autre titre`,
        a,
        b,
      );
  }
  const retitled = new Set(named.retitled.values());
  // The page under a sheet or a dialog may be another page than the app's (a window drawn over the plan, opened from
  // the object in the app; the boards' alignment leaves it as it is, scripts/align-boards.mjs): their interface pieces
  // (named by a key) mostly differ. That is one difference, and only what floats over it is compared.
  const other = otherPage(app, board);
  if (other) {
    add('gap', other);
    const layered = (p) => !!p.layer;
    app = app.filter(layered);
    board = board.filter(layered);
  }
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
  // One piece marked otherwise on each side (a badge named by its key in the app, by its tone alone on the board):
  // one missing mark.
  const entries = [...unmarked.values()];
  const paired = new Set();
  for (const e of entries) {
    const [x, here, , holder] = e;
    if (here !== "dans l'app" || paired.has(e)) continue;
    const f = entries.find(
      ([y, there, , h]) =>
        there === 'sur la planche' && h === holder && y.kind === x.kind && y.text === x.text,
    );
    if (!f || paired.has(f)) continue;
    paired.add(e).add(f);
    const step = (p) => p.path.split(' / ').at(-1);
    add(
      'mark',
      `${name(x)} : marquée ${step(x)} dans l'app, ${step(f[0])} sur la planche`,
      x,
      f[0],
    );
  }
  for (const e of entries.filter((x) => !paired.has(x))) {
    const [x, here, there, holder] = e;
    add(
      'mark',
      `${name(x)} : une pièce ${here}, du texte de ${holder} ${there}`,
      here === "dans l'app" ? x : null,
      here === "dans l'app" ? null : x,
    );
  }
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
      !scrolled.above.has(a.path) &&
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
  const endsA = lastOfKind(wholeApp);
  const endsB = lastOfKind(wholeBoard);
  for (const p of pairs) {
    const { a, b } = p;
    // A drawing (the map): its box is compared like any piece's, its content side by side.
    // A board that draws only a stand-in for it (its caption on a fill) has no drawing to compare.
    if (DRAWN.has(a.kind)) {
      if (b.pictures !== false) add('review', `${name(a)} : dessin, à comparer côte à côte`, a, b);
      // The figures set over it (the date and hour between their + and − buttons) are texts.
      const figures = (p) => (p.leaves ?? []).filter((l) => /^\d+$/.test(l));
      const [fa, fb] = [figures(a), figures(b)];
      if (fa.length === fb.length && fa.join(' ') !== fb.join(' '))
        add(
          'data',
          `${name({ ...a, text: '' })} : « ${fa.join(' ')} » dans l'app, « ${fb.join(' ')} » sur la planche`,
          a,
          b,
        );
    }
    // A chart draws data (a library draws it): its box is compared, its content is checked on the data.
    else if (DATA_DRAWN.has(a.kind)) continue;
    else if (a.kind === 'screen') compareLoose(a, b, app, board, add);
    else if (a.text !== b.text && !sameText.has(a.path) && !retitled.has(a.path))
      add(
        'gap',
        `${name(a)} : texte « ${a.text} » dans l'app, « ${b.text} » sur la planche`,
        a,
        b,
        { what: 'text' },
      );
    if (!DRAWN.has(a.kind) && !DATA_DRAWN.has(a.kind) && a.kind !== 'screen')
      compareLook(a, b, add, palette, endsB.has(b.path) && !endsA.has(a.path));
    if (a.on !== b.on)
      add('gap', `${name(a)} : ${onWord(a.on)} dans l'app, ${onWord(b.on)} sur la planche`, a, b);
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
  comparePlaces(measured, report, height, rendering, pairs);
  const merged = mergeCauses(problems, app, board);
  // A record the app shows under a heading the board draws with none of its kind (no point of interest in the edit
  // form): how the board would draw it is not known, a difference of look and not of data.
  const headA = headingsOf(wholeApp);
  const headB = headingsOf(wholeBoard);
  const neverDrawn = (x) => {
    if (x.info?.what !== 'missing' || !x.a?.record) return false;
    const heading = headA.get(x.a);
    const holder = x.a.path.split(' / ').slice(0, -1).join(' / ');
    const sameHolder = (p) => p.path.split(' / ').slice(0, -1).join(' / ') === holder;
    return (
      !!heading &&
      wholeBoard.some((p) => sameHolder(p) && p.path.split(' / ').at(-1) === heading) &&
      !wholeBoard.some((p) => sameHolder(p) && p.kind === x.a.kind && headB.get(p) === heading)
    );
  };
  for (const x of merged) if (x.kind === 'gap' && fromData(x) && !neverDrawn(x)) x.kind = 'data';
  chosenElsewhere(merged);
  morePages(merged, wholeApp, wholeBoard);
  inOtherRecord(merged, wholeApp, wholeBoard);
  for (const x of merged)
    if (x.info?.moved) {
      const p = x.a ?? x.b;
      x.kind = 'data';
      x.text = `${p.path.split(' / ').at(-1)}${p.text ? ` « ${p.text.slice(0, 40)} »` : ''} : dans ${x.info.moved.app} dans l'app, dans ${x.info.moved.board} sur la planche`;
    }
  return detail
    ? merged
    : merged.flatMap((x) => [x.text, ...(x.follows ?? []).map((f) => `↳ ${f.text}`)]);
}

/**
 * A board piece the marking could not name (`kind:?`) that stands where the app has one piece of that kind which the
 * board has nowhere: the same piece, its name missing on the board. It takes the app's name (and so do the pieces it
 * holds), so that it is compared like any other, and the missing name is one missing mark. Several unnamed pieces, or
 * several app pieces they could be, stay as they are.
 */
// The icons of the icon set by their shapes, to name them (lib/pieces.mjs, shapeOf: the same reading of a file).
let iconNames;
const GEOMETRY = [
  'd',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'x',
  'y',
  'width',
  'height',
  'x1',
  'y1',
  'x2',
  'y2',
  'points',
];
export function shapeOfSvg(svg) {
  const attrs = (tag) => {
    const out = {};
    for (const m of tag.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) out[m[1]] = m[2];
    return out;
  };
  const root = attrs(/<svg\b[^>]*>/.exec(svg)?.[0] ?? '');
  const shapes = [
    ...svg.matchAll(/<(path|circle|rect|line|polyline|polygon|ellipse)\b[^>]*>/g),
  ].map((m) => {
    const at = attrs(m[0]);
    return (
      m[1] +
      GEOMETRY.filter((g) => g in at)
        .map((g) => ` ${g}=${at[g].replace(/\s+/g, ' ').trim()}`)
        .join('')
    );
  });
  return [`viewBox=${(root.viewBox ?? '').replace(/\s+/g, ' ').trim()}`, ...shapes.sort()].join(
    ';',
  );
}
function iconName(shape) {
  if (shape === 'spinner') return "roue d'attente";
  if (!iconNames) {
    iconNames = new Map();
    for (const dir of ['apps/mobile/src/icons', 'src/icons']) {
      const full = path.join(repo, dir);
      if (!fs.existsSync(full)) continue;
      for (const f of fs.readdirSync(full).filter((x) => x.endsWith('.svg')))
        if (!iconNames.has(shapeOfSvg(fs.readFileSync(path.join(full, f), 'utf8'))))
          iconNames.set(shapeOfSvg(fs.readFileSync(path.join(full, f), 'utf8')), f.slice(0, -4));
    }
  }
  if (iconNames.has(shape)) return iconNames.get(shape);
  // Not one of the app's icon files: a short sign of its shapes, the same for the same drawing.
  let h = 5381;
  for (const ch of shape) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return `inconnue #${h.toString(36)}`;
}

/**
 * Two colours (`rgba(r,g,b,a)`) the eye takes for one. Two colours of the design (`palette`: colour → token) under
 * different names are told apart down to what the eye cannot see (each channel within 1, the opacity within 0.005):
 * the page's and a sheet's backgrounds differ by 2. A colour the browser mixes (in no token) keeps a wider margin for
 * its rounding: each channel within 2, the opacity within 0.02.
 */
export function sameColour(u, v, palette = {}) {
  if (u === v) return true;
  if (!u || !v) return false;
  const p = (c) => c.match(/[\d.]+/g)?.map(Number) ?? [];
  const [x, y] = [p(u), p(v)];
  if (x.length !== 4 || y.length !== 4) return false;
  const tokens = palette[u] && palette[v];
  const [channel, alpha] = tokens ? [1, 0.005] : [2, 0.02];
  return (
    x.slice(0, 3).every((n, i) => Math.abs(n - y[i]) <= channel) && Math.abs(x[3] - y[3]) <= alpha
  );
}
const sameColours = (u, v, palette) =>
  u.length === v.length && u.every((c) => v.some((d) => sameColour(c, d, palette)));

const holderOfPath = (path) => path.split(' / ').slice(0, -1).join(' / ');

/** The lowest piece of each kind in each holder (the last row of a list), by its path. */
function lastOfKind(side) {
  const last = new Map();
  for (const p of side) {
    const at = `${p.layer}|${holderOfPath(p.path)}|${p.kind}`;
    if (!last.has(at) || p.y > last.get(at).y) last.set(at, p);
  }
  return new Set([...last.values()].map((p) => p.path));
}

/**
 * The board, its pieces that bear one key several times in a holder (the "i" beside each field) named as the app's
 * beside the same neighbours. Their number is their place: with one more or one less on a side, the others would be
 * compared with the button of another field.
 */
export function sameKeyByNeighbour(app, board) {
  const groupsOf = (side) => {
    const groups = new Map();
    for (const p of side) {
      if (p.record || p.kind === 'screen') continue;
      const base = p.path.replace(/#\d+$/, '');
      groups.set(base, [...(groups.get(base) ?? []), p]);
    }
    return groups;
  };
  const groupsA = groupsOf(app);
  const groupsB = groupsOf(board);
  const shared = new Set(board.map((p) => p.path));
  const both = new Set(app.filter((p) => shared.has(p.path)).map((p) => p.path));
  const renamed = new Map();
  for (const [base, mine] of groupsB) {
    const theirs = groupsA.get(base) ?? [];
    if (mine.length === theirs.length || Math.max(mine.length, theirs.length) < 2) continue;
    if (!theirs.length) continue;
    // The nearest pieces above and below it that both sides hold, with their distance.
    const neighbours = (p, side) => {
      const near = side.filter(
        (q) =>
          q !== p &&
          q.kind !== 'screen' &&
          q.layer === p.layer &&
          both.has(q.path) &&
          q.path.replace(/#\d+$/, '') !== base &&
          !p.path.startsWith(`${q.path} / `),
      );
      const mid = p.y + p.h / 2;
      const up = near.filter((q) => q.y + q.h <= mid).sort((u, v) => v.y + v.h - u.y - u.h)[0];
      const down = near.filter((q) => q.y >= mid).sort((u, v) => u.y - v.y)[0];
      return { up, down, dUp: up ? mid - up.y - up.h : 0, dDown: down ? down.y - mid : 0 };
    };
    const links = [];
    for (const b of mine) {
      const nb = neighbours(b, board);
      for (const a of theirs) {
        const na = neighbours(a, app);
        const up = !!nb.up && nb.up.path === na.up?.path;
        const down = !!nb.down && nb.down.path === na.down?.path;
        if (!up && !down) continue;
        const off = Math.min(
          up ? Math.abs(na.dUp - nb.dUp) : Infinity,
          down ? Math.abs(na.dDown - nb.dDown) : Infinity,
        );
        links.push({ a, b, score: Number(up) + Number(down), off });
      }
    }
    links.sort((u, v) => v.score - u.score || u.off - v.off);
    const takenA = new Set();
    const found = new Map();
    for (const { a, b } of links) {
      if (takenA.has(a) || found.has(b)) continue;
      takenA.add(a);
      found.set(b, a.path);
    }
    // One that stands beside nothing both sides hold keeps its order among those left.
    const free = theirs.filter((a) => !takenA.has(a));
    let extra = theirs.length;
    for (const b of mine)
      if (!found.has(b)) found.set(b, free.shift()?.path ?? `${base}#${(extra += 1)}`);
    for (const [b, path] of found) if (b.path !== path) renamed.set(b.path, path);
  }
  if (!renamed.size) return board;
  return board.map((p) => {
    for (const [was, is] of renamed) {
      if (p.path === was) return { ...p, path: is };
      if (p.path.startsWith(`${was} / `)) return { ...p, path: is + p.path.slice(was.length) };
    }
    return p;
  });
}

/**
 * How a pair of pieces looks, as the browser draws it on each side: the colour, font and opacity of each of its texts,
 * the colours of its fills and borders, the rounding of its fill, its shadow, its opacity, and its icons (which one,
 * its colour, its size). Each difference is a `gap` of `what: 'style'`, keyed by what changed and from what to what:
 * the same change on many pieces is one cause (mergeCauses). `boardEnds`: the board's list stops at this row and the
 * app's goes on.
 */
function compareLook(a, b, add, palette, boardEnds = false) {
  const named = (c) => (c ? (palette[c] ?? c) : 'aucune');
  const nameAll = (list) => (list.length ? list.map((c) => palette[c] ?? c).join(', ') : 'aucun');
  // The same change twice in one piece (two red stars) is one line.
  const seen = new Set();
  const style = (prop, words, from, to) => {
    // One colour drawn in place of another is one cause, on a text, an icon or a slider.
    const key = `${['color', 'slider'].includes(prop) ? 'colour' : prop}|${from}|${to}`;
    if (seen.has(key)) return;
    seen.add(key);
    add('gap', `${name(a)} : ${words}`, a, b, { what: 'style', prop, key });
  };
  // Its texts, paired by their words (in order when both sides have the same words).
  const al = a.leaves ?? [];
  const bl = b.leaves ?? [];
  const used = new Set();
  // Numbers drawn in a look the other side gives another of its numbers (the chosen day of a calendar): which number
  // is chosen is data.
  const NUMBER = /^\d+$/;
  const looks = (leaves, styles, prop) =>
    new Set(leaves.map((t, i) => NUMBER.test(t) && styles?.[i] && styles[i][prop]).filter(Boolean));
  const looksA = { color: looks(al, a.styles, 'color'), font: looks(al, a.styles, 'font') };
  const looksB = { color: looks(bl, b.styles, 'color'), font: looks(bl, b.styles, 'font') };
  const chosen = [];
  // A number whose colour (or font) is the one the other side gives another of its numbers.
  const traded = (leaf, u, v, prop) =>
    NUMBER.test(leaf) &&
    u[prop] !== v[prop] &&
    looksA[prop].has(v[prop]) &&
    looksB[prop].has(u[prop]);
  for (const [i, leaf] of al.entries()) {
    let j = bl[i] === leaf && !used.has(i) ? i : bl.findIndex((t, k) => t === leaf && !used.has(k));
    if (j < 0) continue;
    used.add(j);
    // Words written more times on one side than the other (a unit « s » the board writes twice): which of them is this
    // one cannot be told. When every copy looks alike on each side, that one look is compared (once); else none.
    let u = a.styles?.[i];
    let v = b.styles?.[j];
    if (al.filter((t) => t === leaf).length !== bl.filter((t) => t === leaf).length) {
      const looksOf = (leaves, styles) =>
        new Set(
          leaves
            .map((t, k) => (t === leaf ? JSON.stringify(styles?.[k] ?? null) : null))
            .filter((x) => x !== null),
        );
      const lookA = looksOf(al, a.styles);
      const lookB = looksOf(bl, b.styles);
      if (lookA.size !== 1 || lookB.size !== 1 || al.indexOf(leaf) !== i) continue;
      u = JSON.parse([...lookA][0]);
      v = JSON.parse([...lookB][0]);
    }
    if (!u || !v) continue;
    const colourTraded = traded(leaf, u, v, 'color');
    const fontTraded = traded(leaf, u, v, 'font');
    if ((colourTraded || fontTraded) && !chosen.includes(`« ${leaf} »`)) chosen.push(`« ${leaf} »`);
    const w = `« ${leaf.slice(0, 30)} »`;
    if (!colourTraded && !sameColour(u.color, v.color, palette))
      style(
        'color',
        `couleur de ${w} ${named(u.color)} dans l'app, ${named(v.color)} sur la planche`,
        named(u.color),
        named(v.color),
      );
    if (!fontTraded && u.font !== v.font)
      style(
        'font',
        `police de ${w} ${u.font} dans l'app, ${v.font} sur la planche`,
        u.font,
        v.font,
      );
    if (Math.abs(u.opacity - v.opacity) > 0.02 && a.off === b.off)
      style(
        'opacity',
        `opacité de ${w} ${u.opacity} dans l'app, ${v.opacity} sur la planche`,
        u.opacity,
        v.opacity,
      );
  }
  if (chosen.length)
    add(
      'data',
      `${name(a)} : mis en avant autrement : ${chosen.join(', ')} (un autre nombre choisi sur la planche)`,
      a,
      b,
    );
  const pa = a.paint;
  const pb = b.paint;
  // Pieces it holds on one side only (a badge marked on one side) take their paint with them: already a difference.
  if (!pa || !pb || a.inner !== b.inner) return;
  // Its slider, tick box or radio button, by its colour (lib/pieces.mjs, paintOf).
  for (const [i, c] of (pa.controls ?? []).entries()) {
    const d = pb.controls?.[i];
    if (d && c.kind === d.kind && !sameColour(c.color, d.color, palette))
      style(
        'slider',
        `couleur ${c.kind} ${named(c.color)} dans l'app, ${named(d.color)} sur la planche`,
        named(c.color),
        named(d.color),
      );
    if (
      d &&
      c.kind === d.kind &&
      c.size &&
      d.size &&
      (Math.abs(c.size[0] - d.size[0]) > NEAR || Math.abs(c.size[1] - d.size[1]) > NEAR)
    )
      style(
        'control-size',
        `taille ${c.kind} ${c.size.join(' × ')} px dans l'app, ${d.size.join(' × ')} px sur la planche`,
        c.size.join('×'),
        d.size.join('×'),
      );
  }
  if (!sameColours(pa.fills, pb.fills, palette))
    style(
      'fill',
      `fond ${nameAll(pa.fills)} dans l'app, ${nameAll(pb.fills)} sur la planche`,
      nameAll(pa.fills),
      nameAll(pb.fills),
    );
  // Its swatches paint the colours of records (a filter's, a window's): another colour is other data.
  const sa = pa.swatches ?? [];
  const sb = pb.swatches ?? [];
  if (sa.length !== sb.length || sa.some((c, i) => !sameColour(c, sb[i], palette)))
    add(
      'data',
      `${name(a)} : ${sa.length + sb.length > 2 ? 'pastilles' : 'pastille'} ${nameAll(sa)} dans l'app, ${nameAll(sb)} sur la planche`,
      a,
      b,
    );
  const border = (list) =>
    list.length
      ? list.map((x) => x.replace(/rgba\([^)]*\)/, (c) => palette[c] ?? c)).join(', ')
      : 'aucune';
  const sameBorders =
    pa.borders.length === pb.borders.length &&
    pa.borders.every((x) =>
      pb.borders.some(
        (y) =>
          x.split(' ')[0] === y.split(' ')[0] &&
          sameColour(x.split(' ')[1], y.split(' ')[1], palette),
      ),
    );
  // The last row of a list has no line under it: a board that draws fewer rows ends on a row the app draws with one.
  const lineOnly =
    boardEnds &&
    pa.borders.length === pb.borders.length + 1 &&
    pb.borders.every((x) => pa.borders.includes(x)) &&
    pa.borders.some((x) => !pb.borders.includes(x) && x.startsWith('1px '));
  if (!sameBorders && !lineOnly)
    style(
      'border',
      `bordure ${border(pa.borders)} dans l'app, ${border(pb.borders)} sur la planche`,
      border(pa.borders),
      border(pb.borders),
    );
  if (Math.abs(pa.radius - pb.radius) > NEAR)
    style(
      'radius',
      `arrondi ${pa.radius}px dans l'app, ${pb.radius}px sur la planche`,
      pa.radius,
      pb.radius,
    );
  if (pa.shadow !== pb.shadow)
    style(
      'shadow',
      `${pa.shadow ? 'ombre' : 'sans ombre'} dans l'app, ${pb.shadow ? 'ombre' : 'sans ombre'} sur la planche`,
      pa.shadow,
      pb.shadow,
    );
  if (Math.abs(pa.opacity - pb.opacity) > 0.02 && a.off === b.off)
    style(
      'opacity',
      `opacité ${pa.opacity} dans l'app, ${pb.opacity} sur la planche`,
      pa.opacity,
      pb.opacity,
    );
  // Its icons, in the order they show: which ones (one line for all of them), then the colour and size of each that
  // is the same drawing on both sides.
  // A photo's card with its picture on one side, the icon of a card without one on the other: another picture, data.
  const drawnIcons = (p, q) =>
    q.picture && !p.picture ? p.icons.filter((x) => !x.standIn) : p.icons;
  const ia = drawnIcons(pa, pb);
  const ib = drawnIcons(pb, pa);
  const names = (list) => (list.length ? list.map((x) => iconName(x.shape)).join(', ') : 'aucune');
  if (ia.length !== ib.length || ia.some((x, i) => x.shape !== ib[i].shape)) {
    const one = ia.length === 1 && ib.length === 1;
    style(
      'icons',
      `${one ? 'icône' : 'icônes'} ${names(ia)} dans l'app, ${names(ib)} sur la planche`,
      names(ia),
      names(ib),
    );
  }
  if (ia.length !== ib.length) return;
  for (const [i, x] of ia.entries()) {
    const y = ib[i];
    if (x.shape !== y.shape) continue;
    const nx = iconName(x.shape);
    if (!sameColour(x.color, y.color, palette))
      style(
        'color',
        `couleur de l'icône ${nx} ${named(x.color)} dans l'app, ${named(y.color)} sur la planche`,
        named(x.color),
        named(y.color),
      );
    if (Math.abs(x.w - y.w) > NEAR || Math.abs(x.h - y.h) > NEAR)
      style(
        'icon-size',
        `icône ${nx} ${x.w}×${x.h} dans l'app, ${y.w}×${y.h} sur la planche`,
        `${x.w}×${x.h}`,
        `${y.w}×${y.h}`,
      );
  }
}

// On, off, or half on (a "Tous" box with some of its rows ticked).
const onWord = (on) => (on === 'mixed' ? 'à moitié actif' : on ? 'actif' : 'inactif');

/**
 * Whether the page under a sheet or a dialog is another page on the board than in the app: both show one, and of the
 * interface pieces of their pages (named by a key, no record or value; the back button left out) fewer than half are
 * shared. Its line, naming each page by its title, or null.
 */
function otherPage(app, board) {
  const keys = (list) =>
    new Set(
      list
        .filter(
          (p) =>
            !p.layer &&
            p.kind !== 'screen' &&
            p.record === null &&
            p.value === null &&
            !p.path.endsWith(':?') &&
            !p.path.endsWith('mobile.nav.back'),
        )
        .map((p) => p.path),
    );
  if (!app.some((p) => p.layer) || !board.some((p) => p.layer)) return null;
  const a = keys(app);
  const b = keys(board);
  const shared = [...a].filter((k) => b.has(k)).length;
  if (a.size < 2 || b.size < 2 || shared >= Math.min(a.size, b.size) / 2) return null;
  const title = (list) => {
    const t = list.find((p) => !p.layer && p.kind === 'topbar-title');
    return t ? `« ${t.text} »` : 'sans titre';
  };
  return `page sous la feuille : ${title(app)} dans l'app, ${title(board)} sur la planche (une autre page, seule la feuille est comparée)`;
}

function nameUnnamed(app, board) {
  const segs = (p) => p.split(' / ');
  const prefixes = (list) =>
    new Set(list.flatMap((p) => segs(p.path).map((_, i, s) => s.slice(0, i + 1).join(' / '))));
  const inBoard = prefixes(board);
  const inApp = [...prefixes(app)];
  const unnamed = [...inBoard].filter(
    (k) =>
      k.endsWith(':?') &&
      !segs(k)
        .slice(0, -1)
        .some((s) => s.endsWith(':?')),
  );
  const renamed = new Map();
  // Pieces named one by one (several with one path): piece → the app path it takes.
  const each = new Map();
  const taken = new Set();
  // Unnamed paths whose pieces were named by their words: how many.
  const byWords = new Map();
  const wordNamed = new Set();
  for (const k of unnamed) {
    const parent = segs(k).slice(0, -1).join(' / ');
    const kind = segs(k).at(-1).slice(0, -2);
    const alike = unnamed.filter(
      (u) =>
        segs(u).slice(0, -1).join(' / ') === parent &&
        u.startsWith(`${parent ? `${parent} / ` : ''}${kind}:`),
    );
    const could = inApp.filter((p) => {
      const s = segs(p);
      return (
        s.length === segs(k).length &&
        s.slice(0, -1).join(' / ') === parent &&
        s.at(-1).startsWith(`${kind}:`) &&
        !s.at(-1).endsWith(':?') &&
        !inBoard.has(p)
      );
    });
    if (alike.length === 1 && could.length === 1 && !taken.has(could[0])) {
      renamed.set(k, could[0]);
      taken.add(could[0]);
    } else if (alike.length === 1 && could.length > 1) {
      // As many unnamed pieces, holding nothing, as the app has of that kind there (the − and + of a stepper): each
      // takes the name of the app's piece in the same order along the line.
      const mine = board.filter((p) => p.path === k);
      const holds = board.some((p) => p.path.startsWith(`${k} / `));
      const theirsAll = could.map((c) => app.find((p) => p.path === c)).filter(Boolean);
      // Another count on each side (a list of records the board draws in part): an unnamed piece takes the name of
      // the one app piece with the same words, when no other piece on either side has them. One missing mark for all.
      if (mine.length !== could.length && !holds) {
        const once = (list, text) => list.filter((p) => p.text === text).length === 1;
        const found = [];
        for (const p of mine) {
          const match = theirsAll.find((q) => q.text === p.text);
          if (!p.text || !match || taken.has(match.path)) continue;
          if (!once(mine, p.text) || !once(theirsAll, p.text)) continue;
          each.set(p, match.path);
          taken.add(match.path);
          wordNamed.add(p);
          found.push(p);
        }
        if (found.length) byWords.set(k, found.length);
      }
      if (mine.length === could.length && !holds && could.every((c) => !taken.has(c))) {
        const at = (p) => [p.y, p.x];
        const order = (u, v) =>
          at(u)[0] - at(v)[0] > 4 ? 1 : at(v)[0] - at(u)[0] > 4 ? -1 : u.x - v.x;
        const theirs = [...theirsAll];
        if (theirs.length === mine.length) {
          theirs.sort(order);
          [...mine].sort(order).forEach((p, i) => {
            each.set(p, theirs[i].path);
            taken.add(theirs[i].path);
          });
        }
      }
    }
  }
  // The other way round: an app piece without a name (a sheet titled by a plan's name) where the board names its
  // one piece of that kind by a text's key (its title read as a default name): the same piece, titled by other data.
  const appSet = new Set(inApp);
  const retitled = new Map();
  const appUnnamed = inApp.filter(
    (k) =>
      k.endsWith(':?') &&
      !segs(k)
        .slice(0, -1)
        .some((s) => s.endsWith(':?')),
  );
  for (const k of appUnnamed) {
    const parent = segs(k).slice(0, -1).join(' / ');
    const kind = segs(k).at(-1).slice(0, -2);
    const sameLevel = (p) => {
      const s = segs(p);
      return (
        s.length === segs(k).length &&
        s.slice(0, -1).join(' / ') === parent &&
        s.at(-1).startsWith(`${kind}:`)
      );
    };
    const could = [...inBoard].filter((p) => sameLevel(p) && !p.endsWith(':?') && !appSet.has(p));
    if (appUnnamed.filter(sameLevel).length === 1 && could.length === 1 && !inBoard.has(k))
      retitled.set(could[0], k);
  }
  const reports = [
    ...renamed,
    ...[...each].filter(([p]) => !wordNamed.has(p)).map(([p, is]) => [p.path, is]),
  ];
  const named = [...byWords];
  if (!reports.length && !retitled.size && !named.length)
    return { board, renamed: reports, retitled, byWords: named };
  const rename = (path) => {
    for (const [was, is] of [...renamed, ...retitled])
      if (path === was || path.startsWith(`${was} / `)) return is + path.slice(was.length);
    return path;
  };
  return {
    board: board.map((p) => {
      const path = each.get(p) ?? rename(p.path);
      // Named by its place alone (not by its words): what it shows may be another record than the app's.
      const byPlace = (each.has(p) && !wordNamed.has(p)) || renamed.has(p.path);
      return path === p.path
        ? p
        : {
            ...p,
            path,
            layer: p.layer && rename(p.layer),
            id: path.split(':').at(-1),
            ...(byPlace ? { byPlace: true } : {}),
          };
    }),
    renamed: reports,
    retitled,
    byWords: named,
  };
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
 * - a place or a width follows a piece on one side only between it and its neighbour, or on its line;
 * - a page's title on one line more makes its bar taller: the bar's buttons, and the piece under it, follow;
 * - pieces of one kind in one list, each as wide as the others on both sides: one cause.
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

  // One piece in another record on each side (a « Date passée » badge on another plan's row): which record holds it
  // is data, one line.
  const lastStep = (x) => pathOf(x).split(' / ').at(-1);
  for (const m of missing) {
    if (up.has(m) || m.info.moved) continue;
    const parent = parentOf(pathOf(m));
    const n = missing.find(
      (o) =>
        o !== m &&
        !up.has(o) &&
        !o.info.moved &&
        sideOf(o) !== sideOf(m) &&
        lastStep(o) === lastStep(m) &&
        boxOf(o).text === boxOf(m).text &&
        parentOf(pathOf(o)) !== parent &&
        pieceOn(sideOf(m), parent)?.record &&
        pieceOn(sideOf(o), parentOf(pathOf(o)))?.record,
    );
    if (!n) continue;
    const [inApp, onBoard] = sideOf(m) === 'a' ? [m, n] : [n, m];
    m.info.moved = { app: parentOf(pathOf(inApp)), board: parentOf(pathOf(onBoard)) };
    follow(n, m);
  }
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
    // A place from the top that moves by half its size: a piece centred on the screen (a dialog) keeps its middle.
    if (
      low?.info.ref === 'edge' &&
      low.info.axis === 'y' &&
      !low.info.holder &&
      near(low.info.dA - low.info.dB, -(s.a.h - s.b.h) / 2)
    )
      follow(low, s);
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
    // A piece it holds on one side only, the only piece it holds (a badge in a row of texts): it grows with it.
    else if ((!pa || !pb) && content.info.what === 'missing') follow(s, content);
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
  // A title on one line more: what is centred in its bar moves, and the page under the bar loses what the bar takes.
  const title = sizes.find((x) => x.a.kind === 'topbar-title' && !near(x.a.h, x.b.h));
  if (title) {
    const taller = Math.abs(title.a.h - title.b.h);
    const inBar = (path) => /^topbar-/.test(path.split(' / ').at(-1));
    for (const pl of places)
      if (
        pl.info.axis === 'y' &&
        (inBar(pathOf(pl)) || inBar(pl.info.ref)) &&
        Math.abs(pl.info.dA - pl.info.dB) <= taller
      )
        follow(pl, title);
    for (const s of sizes)
      if (
        s !== title &&
        near(s.a.w, s.b.w) &&
        near(s.a.y - s.b.y, s.b.h - s.a.h) &&
        Math.abs(s.a.h - s.b.h) <= taller
      )
        follow(s, title);
  }
  // A list narrower as a whole (the room of its scroll bar): each of its rows.
  for (const [i, s] of sizes.entries())
    follow(
      s,
      sizes
        .slice(0, i)
        .find(
          (o) =>
            o.a.kind === s.a.kind &&
            parentOf(pathOf(o)) === parentOf(pathOf(s)) &&
            near(o.a.w, s.a.w) &&
            near(o.b.w, s.b.w) &&
            near(o.a.h, o.b.h) &&
            near(s.a.h, s.b.h) &&
            near(o.a.x, s.a.x),
        ),
    );
  // The same difference on each item of a list (the filter of every exposure line drawn otherwise, a chevron at the end
  // of every row): the first one's. Same place in the item, same words but for the item's own figures.
  const perItem = (x) => {
    const at = pathOf(x)
      .split(' / ')
      .map((step) => step.replace(/^((?:line|row|check-row|photo-tile):(?:[\w-]*-)?)\d+$/, '$1n'))
      .join(' / ');
    if (at === pathOf(x)) return null;
    const said = x.text.slice(x.text.indexOf(' : ')).replace(/\d+(?:h\d*|min)?/g, '#');
    return `${at}|${x.info.what}|${x.a ? 'a' : ''}${x.b ? 'b' : ''}|${said}`;
  };
  const firstOf = new Map();
  for (const x of gaps) {
    const key = ['size', 'place'].includes(x.info.what) ? null : perItem(x);
    if (!key) continue;
    if (firstOf.has(key)) follow(x, firstOf.get(key));
    else firstOf.set(key, x);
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
        // By the room it takes in its holder (swipe dots drawn in the middle of a whole-width row).
        const room = box.box ?? box;
        return (
          !!ref && overlapX(room, me) && room.y >= ref.y + ref.h - 2 && room.y + room.h <= me.y + 2
        );
      }
      // Along a line: a piece more or less on that line shares it otherwise.
      return parentOf(pathOf(m)) === parentOf(pathOf(x)) && overlapY(box, me);
    });
  for (const x of [...places, ...sizes]) follow(x, between(x));

  // The same change of look on several pieces (a colour of the design): one cause.
  const styles = gaps.filter((x) => x.info.what === 'style');
  for (const [i, x] of styles.entries())
    follow(
      x,
      styles.slice(0, i).find((y) => y.info.key === x.info.key),
    );
  // A piece whose font differs is drawn at another size.
  for (const s of sizes)
    follow(
      s,
      styles.find((x) => pathOf(x) === pathOf(s) && x.info.prop === 'font'),
    );

  // A few pixels of text width (`review`): pieces of one kind on one line, each a few pixels narrower (or each wider),
  // are one cause, their words drawn otherwise; the gap between two centred ones moves by half their two changes.
  const reviews = problems.filter((x) => x.kind === 'review' && x.info && x.a && x.b);
  const reviewSizes = reviews.filter((x) => x.info.what === 'size');
  // A few pixels of width from a font drawn otherwise (its letter spacing): that font is the cause.
  for (const s of reviewSizes)
    follow(
      s,
      styles.find((x) => pathOf(x) === pathOf(s) && x.info.prop === 'font'),
    );
  const kindOf = (x) => x.a.kind;
  const dw = (x) => x.a.w - x.b.w;
  for (const [i, x] of reviewSizes.entries()) {
    const first = reviewSizes
      .slice(0, i)
      .find(
        (y) =>
          parentOf(pathOf(y)) === parentOf(pathOf(x)) &&
          kindOf(y) === kindOf(x) &&
          overlapY(x.a, y.a) &&
          Math.sign(dw(y)) === Math.sign(dw(x)),
      );
    follow(x, first);
  }
  const widthChange = (path) => {
    const s = reviewSizes.find((x) => pathOf(x) === path);
    if (s) return dw(s);
    const a = pieceOn('a', path);
    const b = pieceOn('b', path);
    return a && b ? a.w - b.w : null;
  };
  for (const pl of reviews.filter((x) => x.info.what === 'place' && x.info.axis === 'x')) {
    const own = reviewSizes.find((x) => pathOf(x) === pathOf(pl));
    const ref = widthChange(pl.info.ref);
    if (ref === null) continue;
    const mine = own ? dw(own) : (widthChange(pathOf(pl)) ?? 0);
    if (near(pl.info.dA - pl.info.dB, -(ref + mine) / 2))
      follow(pl, own ?? reviewSizes.find((x) => pathOf(x) === pl.info.ref));
  }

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
 * The same icon on one row of a list of records in the app and on another row of that list on the board (the check of
 * the chosen filter): another item chosen, which is data. Both lines become data.
 */
export function chosenElsewhere(lines) {
  const icons = lines.filter(
    (x) => x.kind === 'gap' && x.info?.what === 'style' && x.info.prop === 'icons' && x.a?.record,
  );
  const list = (x) => x.a.path.split(' / ').slice(0, -1).join(' / ');
  const names = (s) => (s === 'aucune' ? [] : s.split(', '));
  // The icon a line's app side has more (+) or less (−) than its board side, when that is its only difference.
  const extra = (x) => {
    const [, from, to] = x.info.key.split('|');
    const a = names(from);
    const b = names(to);
    if (a.length === b.length + 1 && b.every((n) => a.includes(n)))
      return [
        '+',
        a.find(
          (n) =>
            !b.includes(n) || a.filter((m) => m === n).length > b.filter((m) => m === n).length,
        ),
      ];
    if (b.length === a.length + 1 && a.every((n) => b.includes(n)))
      return [
        '-',
        b.find(
          (n) =>
            !a.includes(n) || b.filter((m) => m === n).length > a.filter((m) => m === n).length,
        ),
      ];
    return null;
  };
  for (const x of icons) {
    const ex = extra(x);
    if (!ex) continue;
    const y = icons.find((z) => {
      const ez = extra(z);
      return z !== x && ez && ez[0] !== ex[0] && ez[1] === ex[1] && list(z) === list(x);
    });
    if (y) {
      x.kind = 'data';
      y.kind = 'data';
    }
  }
}

/**
 * A piece on one side only inside a record (a row of an object, a supernova) the other side does not show at all: the
 * board shows other data.
 */
export function inOtherRecord(lines, app, board) {
  for (const x of lines) {
    if (x.kind !== 'gap' || x.info?.what !== 'missing') continue;
    const [here, there] = x.a ? [app, board] : [board, app];
    const steps = (x.a ?? x.b).path.split(' / ');
    for (let i = 1; i < steps.length; i++) {
      const path = steps.slice(0, i).join(' / ');
      if (here.find((p) => p.path === path)?.record && !there.some((p) => p.path === path)) {
        x.kind = 'data';
        break;
      }
    }
  }
}

/**
 * Swipe dots on one side only, where the two sides show another number of records in that place (in sight or on
 * another page): the board shows other data, so one page where the app has more. What follows from it follows it.
 */
export function morePages(lines, app, board) {
  const records = (side, holder) =>
    side.filter(
      (p) =>
        p.record &&
        p.path.startsWith(`${holder} / `) &&
        !p.path.slice(holder.length + 3).includes(' / '),
    ).length;
  for (const x of lines) {
    const p = x.a ?? x.b;
    if (x.kind !== 'gap' || x.info?.what !== 'missing' || p?.kind !== 'pager-dots') continue;
    const holder = p.path.split(' / ').slice(0, -1).join(' / ');
    const n = records(app, holder);
    const m = records(board, holder);
    if (n !== m) {
      x.kind = 'data';
      x.text += ` (${n} éléments dans l'app, ${m} sur la planche)`;
    }
  }
}

/**
 * Whether a difference comes from the data the board shows, not from its look: a piece of a record (an object, a
 * photo) on one side only, or a text whose differing words are all data (numbers, or words no text of the app uses:
 * a month, a name). What follows from it follows it.
 */
function fromData(x) {
  // A handle is a control of the row it moves, named by it: without its handle the row is drawn another way.
  // A group of a list (a constellation) is as many as the data holds, like the records under it.
  if (x.info?.what === 'missing')
    return (
      (x.a ?? x.b).kind === 'group-row' ||
      (!!(x.a ?? x.b).record && (x.a ?? x.b).kind !== 'drag-handle')
    );
  // A record of the app (a filter's badge) where the board has an unnamed piece, named by its place: other words on
  // the board are another record, and so is the look that comes with it (the filter's colour).
  if (
    ['text', 'style'].includes(x.info?.what) &&
    x.a?.record &&
    x.b?.byPlace &&
    x.a.text !== x.b.text
  )
    return true;
  if (x.info?.what !== 'text') return false;
  // A photo's card the board draws without any of the app's chips: an older card, drawn another way.
  const chips = (p) => (p.looks ?? []).some((l) => l.includes('mob-tag--'));
  if (x.a.kind === 'photo-tile' && chips(x.a) && !chips(x.b)) return false;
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

/** Pieces that are drawings (the sky map, a photo and its markers): their content is compared side by side. */
const DRAWN = new Set(['map', 'photo']);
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
      // Below the other side's screen, which shows less of the page: there, out of sight.
      if ((side === 'planche' ? a : b).below?.includes(t)) continue;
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
function comparePlaces(pairs, report, height, rendering, all = pairs) {
  const overlapX = (u, v) => u.x < v.x + v.w && v.x < u.x + u.w;
  // Pieces paired but not measured (cut by their list's edge, drawing nothing): no distance is measured across one,
  // on either side; it would be measured from a piece far above, past rows out of sight.
  const measuredPaths = new Set(pairs.map((q) => q.a.path));
  const unmeasured = all.filter((q) => !measuredPaths.has(q.a.path));
  const across = (p, from, side) =>
    unmeasured.some(
      (q) =>
        q.b.layer === p.b.layer &&
        !p.a.path.startsWith(`${q.a.path} / `) &&
        !q.a.path.startsWith(`${p.a.path} / `) &&
        overlapX(q[side], p[side]) &&
        q[side].y >= from[side] - 2 &&
        q[side].y + q[side].h <= p[side].y + 2,
    );
  const overlapY = (u, v) => u.y < v.y + v.h && v.y < u.y + u.h;
  // The heading a piece is under on one side: the nearest section header above it in its layer.
  const headingOf = (side, p) =>
    pairs
      .filter(
        (q) =>
          q.a.kind === 'section-header' &&
          q.b.layer === p.b.layer &&
          q[side].y + q[side].h <= p[side].y + 2,
      )
      .sort((u, v) => v[side].y - u[side].y)[0] ?? null;
  // A record under another heading on each side (a filter among the recent ones on the board, among all in the app):
  // where data falls is data. The gaps that follow from it are data too.
  const regrouped = new Set(
    pairs.filter((p) => p.a.record && headingOf('a', p) !== headingOf('b', p)),
  );
  const between = (r, u, p, side) =>
    r[side].y >= u[side].y + u[side].h - 2 && r[side].y + r[side].h <= p[side].y + 2;
  const afterRegrouped = (u, p) =>
    regrouped.has(u) ||
    [...regrouped].some((r) => r !== p && (between(r, u, p, 'a') || between(r, u, p, 'b')));
  for (const p of pairs) {
    const { a, b } = p;
    const layer = pairs.filter((q) => q !== p && q.b.layer === b.layer);
    // What holds it: the smallest piece around it. A drawing (the map, a photo) holds none: a board that draws the
    // photo under its bars does not place the bars in the photo.
    const holder = layer
      .filter((q) => within(b, q.b) && !DRAWN.has(q.a.kind))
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
    if (regrouped.has(p)) {
      const title = (q) => (q ? q.a.path : 'aucun en-tête');
      report(
        p,
        `sous ${title(headingOf('a', p))} dans l'app, sous ${title(headingOf('b', p))} sur la planche`,
        'data',
        place('y', 'heading', 0, 0),
      );
      continue;
    }
    const atBottom = place('y', 'bottom', bottomGap(a), bottomGap(b));
    if (b.kind === 'sheet' && !holder) {
      if (Math.abs(bottomGap(a) - bottomGap(b)) > NEAR)
        report(
          p,
          `à ${bottomGap(a)} px du bas dans l'app, ${bottomGap(b)} sur la planche`,
          'gap',
          atBottom,
        );
      // Near the bottom of the screen and not in a list that scrolls (a footer): a row of a list is placed among its
      // rows, measured as if the list were at its top.
    } else if (!b.layer && !holder && bottomGap(b) < 120 && !a.inList && !b.inList) {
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
      const fromA = upper ? upper.a.y + upper.a.h : holder ? holder.a.y : 0;
      const fromB = upper ? upper.b.y + upper.b.h : holder ? holder.b.y : 0;
      if (across(p, { a: fromA, b: fromB }, 'a') || across(p, { a: fromA, b: fromB }, 'b')) {
        // Nothing measured just above it: its place is not compared.
      } else if (upper) {
        const gapA = a.y - (upper.a.y + upper.a.h);
        const gapB = b.y - (upper.b.y + upper.b.h);
        if (Math.abs(gapA - gapB) > NEAR)
          report(
            p,
            `${gapA} px sous ${upper.a.path} dans l'app, ${gapB} sur la planche`,
            afterRegrouped(upper, p) ? 'data' : shifted(gapA, gapB, upper),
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
    // Beside it on its line: two pieces whose edges overlap by a pixel or two are on two lines, one under the other.
    const shared = (q) => Math.min(q.b.y + q.b.h, b.y + b.h) - Math.max(q.b.y, b.y);
    const left = others
      .filter((q) => shared(q) > 2 && q.b.x + q.b.w <= b.x + 2)
      .sort((u, v) => v.b.x + v.b.w - (u.b.x + u.b.w))[0];
    if (left) {
      const gapA = a.x - (left.a.x + left.a.w);
      const gapB = b.x - (left.b.x + left.b.w);
      // In the app it may have gone to another line (chips that wrap): no distance along a line then.
      if (!overlapY(left.a, a))
        report(
          p,
          `sur une autre ligne que ${left.a.path} dans l'app, à ${gapB} px à sa droite sur la planche`,
          'gap',
          place('x', left.a.path, gapA, gapB),
        );
      else if (Math.abs(gapA - gapB) > NEAR)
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
