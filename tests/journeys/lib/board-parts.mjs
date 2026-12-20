// What a changed board touches on the others. A board is read as its marked pieces (`data-piece`): the part changed is
// the piece whose own drawing differs from the board's previous version, what it holds left out, and the other boards
// concerned are those drawing the same piece, on the three canvases. A text is the same piece wherever its key is; a
// piece with no key (a tick, a list's row) is the same where its kind, its holder's kind and its classes are. Words
// that are only test data never make a part changed. What differs outside any marked piece is returned in `untold`.
import fs from 'node:fs';
import path from 'node:path';
import { differing, namesOf, rulesOf } from './styles.mjs';

const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/;
// What an element carries without drawing it: marks, names for screen readers, test hooks, the test data's pictures.
const UNDRAWN = /^(?:data-|aria-|on)|^(?:id|for|title|alt|src|srcset|name|href|role|tabindex)$/;

/** A board's elements: { tag, attrs, children (elements and strings), parent }, from its `<body>`; its styles apart. */
export function parseBoard(html) {
  const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
  const body = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(style|script|helmet)\b[^>]*>[\s\S]*?<\/\1>/g, '')
    .replace(/^[\s\S]*?<body[^>]*>/, '');
  const root = { tag: 'body', attrs: new Map(), children: [], parent: null };
  let at = root;
  const tags = /<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/g;
  let end = 0;
  for (let m; (m = tags.exec(body)); end = tags.lastIndex) {
    const text = body.slice(end, m.index).replace(/\s+/g, ' ');
    if (text.trim()) at.children.push(text.trim());
    const tag = m[2].toLowerCase();
    if (m[1]) {
      let up = at;
      while (up && up.tag !== tag) up = up.parent;
      if (up?.parent) at = up.parent;
      continue;
    }
    const attrs = new Map();
    for (const a of m[3].matchAll(/([^\s=/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g))
      attrs.set(a[1].toLowerCase(), a[2] ?? a[3] ?? a[4] ?? '');
    const el = { tag, attrs, children: [], parent: at };
    at.children.push(el);
    if (!/\/\s*$/.test(m[3]) && !VOID.test(tag)) at = el;
  }
  return { root, styles };
}

const classesOf = (el) => (el.attrs.get('class') ?? '').split(/\s+/).filter(Boolean).sort();

/** The key an element is named by: its own, else the first inside it that belongs to no other piece. */
function keyOf(el) {
  if (el.attrs.get('data-key')) return el.attrs.get('data-key');
  for (const c of el.children) {
    if (typeof c === 'string' || c.attrs.has('data-piece')) continue;
    const key = keyOf(c);
    if (key) return key;
  }
  return null;
}

/**
 * A board's pieces, the whole board first (`screen`): { id, kind, key, holder (a piece), classes, look (what draws it,
 * without its words nor the pieces it holds), words, holds (their ids, in order) }.
 */
export function piecesOf({ root }) {
  const out = [];
  const visit = (el, holder) => {
    const kind = el.attrs.get('data-piece') ?? 'screen';
    const key = holder ? keyOf(el) : null;
    const value = el.attrs.get('data-value');
    const piece = { kind, key, holder, el, classes: classesOf(el).join(' '), holds: [] };
    piece.id =
      `${kind}${key ? `:${key}` : ''}${value ? `=${value}` : ''}` +
      (key || value || !holder ? '' : ` in ${holder.kind}`);
    out.push(piece);
    const words = [];
    const draw = (at) => {
      if (typeof at === 'string') {
        words.push(at);
        return '"';
      }
      if (at !== el && at.attrs.has('data-piece')) {
        piece.holds.push(visit(at, piece).id);
        return '';
      }
      const attrs = [...at.attrs]
        .filter(([name]) => !UNDRAWN.test(name))
        .map(([name, v]) => `${name}=${name === 'class' ? classesOf(at).join(' ') : v}`)
        .sort();
      return `<${at.tag} ${attrs.join(' ')}>${at.children.map(draw).join('')}</>`;
    };
    piece.look = draw(el);
    piece.words = words.join(' ');
    return piece;
  };
  visit(root, null);
  return out;
}

const byId = (pieces) => {
  const out = new Map();
  for (const p of pieces) out.set(p.id, [...(out.get(p.id) ?? []), p]);
  return out;
};
const first = (list) => [...new Set(list)];

/**
 * What changed between two versions of a board: `parts` [{ what: 'added' | 'removed' | 'changed' | 'order' | 'words',
 * id, kind, key, holder (its id), classes, looks: { before, after } }], and `untold`, what no mark names.
 */
export function partsChanged(before, after) {
  const [old, now] = [parseBoard(before), parseBoard(after)];
  const [a, b] = [byId(piecesOf(old)), byId(piecesOf(now))];
  const parts = [];
  const untold = [];
  const part = (what, id) => {
    const [was, is] = [a.get(id) ?? [], b.get(id) ?? []];
    const { kind, key, holder } = (is[0] ?? was[0]) || {};
    parts.push({
      what,
      id,
      kind,
      key,
      holder: holder?.id ?? null,
      classes: first([...was, ...is].map((p) => p.classes)),
      looks: { before: first(was.map((p) => p.look)), after: first(is.map((p) => p.look)) },
    });
  };
  // A rule of the board's own styles: the pieces drawn with its names.
  const rules = (text) =>
    rulesOf(text).reduce(
      (m, r) => m.set(r.key, `${m.get(r.key) ?? ''}${JSON.stringify(r.body)}`),
      new Map(),
    );
  const styled = new Set();
  for (const key of differing(rules(old.styles), rules(now.styles))) {
    const names = namesOf(key.replace(/^(?:@[^)]*\)\s*)+/, '')).filter((n) => n[0] !== '<');
    const on = [...a.values(), ...b.values()].flat().filter((p) => names.length && draws(p, names));
    for (const p of on) if (p.holder) styled.add(p.id);
    if (!on.some((p) => p.holder)) untold.push(`the rule ${key} of the board's own styles`);
  }
  for (const id of first([...a.keys(), ...b.keys()])) {
    const [was, is] = [a.get(id), b.get(id)];
    // What a new or removed piece holds comes and goes with it.
    if (!was) {
      if (is.some((p) => !p.holder || a.has(p.holder.id))) part('added', id);
    } else if (!is) {
      if (was.some((p) => !p.holder || b.has(p.holder.id))) part('removed', id);
    } else {
      const looks = (list) => first(list.map((p) => p.look)).sort();
      // Rows of records show the test data: a look seen before is no change, whatever their number.
      const keyless = !is[0].key && id !== 'screen';
      const same = keyless
        ? is.every((p) => was.some((q) => q.look === p.look))
        : String(looks(was)) === String(looks(is));
      if (!same && id === 'screen') untold.push('something drawn outside every marked piece');
      else if (!same || styled.has(id)) part('changed', id);
      else if (!keyless && is[0].key && was[0].words !== is[0].words && /\p{L}/u.test(is[0].words))
        part('words', id);
      const common = (x, y) => first(x[0].holds).filter((h) => y[0].holds.includes(h));
      if (String(common(was, is)) !== String(common(is, was))) part('order', id);
    }
  }
  return { parts, untold };
}

/** Whether a piece, what it holds left out, is drawn with all these names. */
function draws(piece, names) {
  const own = new Set();
  const walk = (el) => {
    for (const c of classesOf(el)) own.add(c);
    for (const name of el.attrs.keys()) own.add(name);
    for (const c of el.children) if (typeof c !== 'string' && !c.attrs.has('data-piece')) walk(c);
  };
  walk(piece.el);
  if (!names.some((n) => own.has(n))) return false;
  for (let up = piece.holder; up; up = up.holder) walk(up.el);
  return names.every((n) => own.has(n));
}

/**
 * The other boards showing a changed part: `boards` [{ app, pieces, ... }] (loadBoards), less those of `same(board)`.
 * Returns [{ board, how }]: `how` is 'before' (drawn as it was), 'after' (already as it is now), 'otherwise' (drawn
 * another way), 'without' (it has what holds an added part, not the part) or 'key' (the other app, the same text).
 */
export function boardsShowing(part, app, boards, same = () => false) {
  const out = [];
  for (const board of boards) {
    if (same(board)) continue;
    if (board.app !== app) {
      if (part.key && board.pieces.some((p) => p.key === part.key)) out.push({ board, how: 'key' });
      continue;
    }
    const like = (p) => p.id === part.id && (part.key || part.classes.includes(p.classes));
    const found = board.pieces.filter(like);
    if (part.what === 'added' && !found.length) {
      if (part.holder && part.holder !== 'screen' && board.pieces.some((p) => p.id === part.holder))
        out.push({ board, how: 'without' });
      continue;
    }
    if (!found.length) continue;
    const { before, after } = part.looks;
    const all = (looks) => found.every((p) => looks.includes(p.look));
    const how =
      part.what === 'order' || part.what === 'words'
        ? 'otherwise'
        : all(after)
          ? 'after'
          : all(before)
            ? 'before'
            : 'otherwise';
    out.push({ board, how });
  }
  return out;
}

/**
 * The style rules that differ between two copies of a canvas, by file: [{ file, rules: [{ name, on(board) }], untold }].
 * A rule is on the boards holding a piece drawn with its names.
 */
export function stylesChanged(before, after) {
  const listed = (dir) =>
    fs
      .readdirSync(dir, { recursive: true })
      .map((f) => String(f).replaceAll('\\', '/'))
      .filter((f) => f.endsWith('.css'));
  const textOf = (dir, f) => {
    const full = path.join(dir, f);
    return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : '';
  };
  const out = [];
  // A folder with no styles of its own was prepared without them: its boards keep the canvas's.
  for (const file of listed(after)) {
    const [a, b] = [textOf(before, file), textOf(after, file)];
    if (a === b) continue;
    const rules = [];
    const untold = [];
    const [old, now] = [a, b].map((text) => {
      const m = new Map();
      for (const r of rulesOf(text)) {
        const at = m.get(r.key) ?? { names: r.names, root: r.root, text: '' };
        m.set(r.key, { ...at, text: at.text + JSON.stringify(r.body) });
      }
      return m;
    });
    const texts = (m) => new Map([...m].map(([k, v]) => [k, v.text]));
    for (const name of differing(texts(old), texts(now))) {
      const { names, root } = now.get(name) ?? old.get(name);
      if (root) untold.push(`the rule ${name}, on the whole page`);
      else if (!names.length) untold.push(`the rule ${name}`);
      else rules.push({ name, on: (board) => names.every((n) => drawnWith(board).has(n)) });
    }
    out.push({ file, rules, untold });
  }
  return out;
}
const drawnWith = (board) => (board.drawn ??= namesOn(board.html).names);

/** The boards of some canvases: [{ canvas, app, file, title, html }], from the folders given (`dirs`: by canvas). */
export function loadBoards(dirs) {
  const out = [];
  for (const [canvas, dir] of Object.entries(dirs)) {
    const list = path.join(dir, 'canvas.json');
    if (!fs.existsSync(list)) continue;
    for (const [file, b] of Object.entries(
      JSON.parse(fs.readFileSync(list, 'utf8')).boards ?? {},
    )) {
      const full = path.join(dir, file);
      if (!fs.existsSync(full)) continue;
      const board = {
        canvas,
        app: canvas === 'desktop' ? 'desktop' : 'phone',
        file,
        title: b.title,
      };
      board.html = fs.readFileSync(full, 'utf8');
      let pieces;
      Object.defineProperty(board, 'pieces', {
        get: () => (pieces ??= piecesOf(parseBoard(board.html))),
      });
      out.push(board);
    }
  }
  return out;
}

/**
 * What a board says is on the screen, for lib/affected.mjs: `names`, the classes, ids, keys and tags it is drawn with,
 * and `sheets`, how many sheets and dialogs are open on it (null: the board has no marks, it says nothing).
 */
export function namesOn(html) {
  const names = new Set();
  for (const [, , list] of html.matchAll(/\s(class|id|data-key)="([^"]*)"/g))
    for (const name of list.split(/\s+/)) if (name) names.add(name);
  for (const [, tag] of html.matchAll(/<([a-z][\w-]*)/g)) names.add(`<${tag}`);
  const marked = /\sdata-piece="/.test(html);
  return {
    names,
    sheets: marked ? (html.match(/\sdata-piece="(?:sheet|dialog)"/g) ?? []).length : null,
  };
}
