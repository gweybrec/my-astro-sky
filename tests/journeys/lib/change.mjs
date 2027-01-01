/* global document, innerWidth, innerHeight, getComputedStyle, NodeFilter -- used inside the page */
// What a change did to a screen: the same screen before and after it, piece by piece (lib/pieces.mjs). And whether the
// screen's board did the same: the two changes are compared, not the two drawings, so what already differed between the
// app and its board before the change says nothing here.

const NEAR = 1;
const round = (v) => Math.round(v * 2) / 2;
const last = (path) => path.split(' / ').at(-1);
/** A piece's own name without the place of its record: `row:3` is a row. */
export const nameOf = (path) => last(path).replace(/:\d+$/, '');

/** Whether one text is the other with some words less. */
const onlyMore = (u, v) => {
  const [few, many] = [u, v].map((x) => x.split(' ')).sort((x, y) => x.length - y.length);
  let i = 0;
  for (const w of many) if (w === few[i]) i += 1;
  return i === few.length;
};

/** The pieces by their path, the ones whose path is not theirs alone left out. */
const byPath = (pieces) => {
  const out = new Map();
  const twice = new Set();
  for (const p of pieces) {
    if (out.has(p.path)) twice.add(p.path);
    out.set(p.path, p);
  }
  for (const path of twice) out.delete(path);
  return out;
};

/** An opacity, a hair from its end (0.99) being the end of a fade. */
const tenth = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 20) / 20 : v);

const DRAWINGS = new Set(['map', 'photo', 'chart']);
/** The look of a piece, property by property. */
function lookOf(p) {
  const out = { ...(p.on ? { on: true } : {}), ...(p.off ? { off: true } : {}) };
  const { paint } = p;
  // What a map, a photo or a chart draws is data.
  if (DRAWINGS.has(p.kind)) return out;
  if (paint)
    Object.assign(out, {
      fill: paint.fills?.join(' '),
      border: paint.borders?.join(' '),
      rounding: paint.radius,
      shadow: paint.shadow,
      opacity: tenth(paint.opacity),
      icons: paint.icons?.map((i) => `${i.shape}|${i.color}|${i.w}×${i.h}`).join(' '),
      controls: JSON.stringify(paint.controls ?? []),
    });
  out.font = [...new Set((p.styles ?? []).map((s) => s.font))].join(', ');
  out.ink = [...new Set((p.styles ?? []).map((s) => `${s.color} ${tenth(s.opacity)}`))].join(', ');
  return out;
}

/**
 * What differs between two readings of a screen: [{ path, name, what, from, to }]. `what`: 'added', 'removed', 'width',
 * 'height', 'left', 'top', 'words', or a property of its look. Out of sight or cut by its list, a piece has no size nor
 * place.
 */
export function changesOf(before, after) {
  const [a, b] = [byPath(before), byPath(after)];
  const out = [];
  const add = (p, what, from, to) =>
    out.push({ path: p.path, name: nameOf(p.path), kind: p.kind, what, from, to });
  for (const [path, p] of a) if (!b.has(path)) add(p, 'removed', true, false);
  const moved = [...b].some(([path, q]) => {
    const p = a.get(path);
    return !!p?.box && !!q.box && (p.box.y !== q.box.y || p.box.h !== q.box.h);
  });
  for (const [path, q] of b) {
    const p = a.get(path);
    if (!p) {
      add(q, 'added', false, true);
      continue;
    }
    if (p.box && q.box && !p.out && !q.out) {
      // A width follows its words: those left out below say nothing either.
      const sameWords = p.text === q.text || wordsOf(p) !== wordsOf(q);
      for (const [what, k] of [
        ['width', 'w'],
        ['height', 'h'],
      ])
        if (!p.cut && !q.cut && sameWords && Math.abs(p.box[k] - q.box[k]) > NEAR / 2)
          add(q, what, round(p.box[k]), round(q.box[k]));
      for (const [what, k] of [
        ['left', 'x'],
        ['top', 'y'],
      ])
        if (Math.abs(p.box[k] - q.box[k]) > NEAR / 2)
          add(q, what, round(p.box[k]), round(q.box[k]));
    }
    // Words of the page itself that only came or went at the edge of what is in sight, the rest having moved.
    const slid = p.kind === 'screen' && moved && onlyMore(p.text, q.text);
    if (wordsOf(p) !== wordsOf(q) && !slid) add(q, 'words', p.text, q.text);
    const [was, is] = [lookOf(p), lookOf(q)];
    for (const what of new Set([...Object.keys(was), ...Object.keys(is)]))
      if (String(was[what]) !== String(is[what])) add(q, what, was[what], is[what]);
  }
  // The computer's own words (the build's date, the free space) have another width each time, and push their neighbours.
  const pushed = [...b].some(([path, q]) => {
    const p = a.get(path);
    return !!p && p.text !== q.text && wordsOf(p) === wordsOf(q);
  });
  return pushed && out.every((c) => PLACE.has(c.what)) ? [] : out;
}

/** A piece's words, without the two that are of the computer and not of the app: its free space, the build's date. */
const wordsOf = (p) =>
  (p.text ?? '')
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<date>')
    .replace(/(Espace libre : )[\d.]+ \wB/g, '$1<size>');

/**
 * The changes seen twice, the screen recorded again before and after: a clock shows another time, a screen caught on its
 * way another place, a change of the app the same thing.
 */
export function seenTwice(first, second) {
  const key = (c) => `${c.path}|${c.what}|${c.from}|${c.to}`;
  const again = new Set(second.map(key));
  return first.filter((c) => again.has(key(c)));
}

const PLACE = new Set(['left', 'top']);
const NUMBER = new Set(['left', 'top', 'width', 'height']);

/**
 * The changes of many screens, each told once: [{ text, kind, ids }], the most screens first. `perScreen`: Map(id →
 * changesOf). What only moved is one line, the consequence of the rest.
 */
export function grouped(perScreen) {
  const lines = new Map();
  for (const [id, changes] of perScreen) {
    const holds = new Set(
      changes.flatMap((c) =>
        c.path
          .split(' / ')
          .slice(0, -1)
          .map((_, i, l) => l.slice(0, i + 1).join(' / ')),
      ),
    );
    for (const c of changes) {
      const text = PLACE.has(c.what)
        ? 'moved'
        : c.what === 'added' || c.what === 'removed'
          ? `${c.what} ${c.name}`
          : NUMBER.has(c.what)
            ? // What holds changed pieces grows or shrinks with them, from a size of its own on each screen.
              holds.has(c.path)
              ? `${c.kind} (around them): ${c.what} changed`
              : `${c.kind}: ${c.what} ${c.from} → ${c.to}`
            : c.what === 'words'
              ? `words of ${c.name}`
              : c.what === 'icons'
                ? `${c.name}: icon`
                : `${c.kind}: ${c.what} ${String(c.from).slice(0, 60)} → ${String(c.to).slice(0, 60)}`;
      const at = lines.get(text) ?? { text, ids: new Set(), names: new Set() };
      at.ids.add(id);
      at.names.add(c.name);
      lines.set(text, at);
    }
  }
  return [...lines.values()].sort((x, y) => y.ids.size - x.ids.size);
}

/**
 * Whether a board did what its screen did. `app`, `board`: changesOf each; `on`: the paths of the pieces the app's
 * screen and the board both have (a piece one of them lacks cannot be followed there), `on(path, what)`. Returns
 * [{ path, name, what, how, app, board }], `how`: 'not on the board' (the app changed, the board did not), 'not in the
 * app', 'otherwise' (both changed, not the same way). Sizes and places are compared by how much they changed.
 */
export function unfollowed(app, board, on) {
  const key = (c) => `${c.path}|${c.what}`;
  const [a, b] = [new Map(app.map((c) => [key(c), c])), new Map(board.map((c) => [key(c), c]))];
  const out = [];
  const tell = (c, how) =>
    out.push({
      path: c.path,
      name: c.name,
      kind: c.kind,
      what: c.what,
      how,
      app: a.get(key(c)),
      board: b.get(key(c)),
    });
  for (const [k, c] of a) {
    const other = b.get(k);
    const there = c.what === 'added' || c.what === 'removed' || on(c.path, c.what);
    if (!there) continue;
    if (!other) {
      if (!NUMBER.has(c.what) || Math.abs(c.to - c.from) > NEAR) tell(c, 'not on the board');
    } else if (NUMBER.has(c.what)) {
      // As much on both sides, or the same in the end.
      if (
        Math.abs(c.to - c.from - (other.to - other.from)) > NEAR &&
        Math.abs(c.to - other.to) > NEAR
      )
        tell(c, 'otherwise');
    } else if (c.what !== 'words' && c.what !== 'controls' && String(c.to) !== String(other.to))
      tell(c, 'otherwise');
  }
  for (const [k, c] of b) {
    if (a.has(k)) continue;
    const there = c.what === 'added' || c.what === 'removed' || on(c.path, c.what);
    if (there && (!NUMBER.has(c.what) || Math.abs(c.to - c.from) > NEAR)) tell(c, 'not in the app');
  }
  return out;
}

/**
 * The board a screen had before the change, in `boards` (title → board): the one its state named then (`was`, null for a
 * new screen), since a change may give a screen another board; else the one it names now.
 */
export const boardBefore = (boards, was, state) =>
  (was && boards.get(was.title)) ?? boards.get(state.title);

/**
 * Of the differences between a screen and its board as they are now (lib/boards.mjs, compareScreens with `detail`),
 * those of the pieces this change added to both: a new piece has no before to compare with.
 */
export function ofNewPieces(differences, app, board) {
  const added = (list) => new Set(list.filter((c) => c.what === 'added').map((c) => c.path));
  const [a, b] = [added(app), added(board)];
  const isNew = (p) => !!p && a.has(p.path) && b.has(p.path);
  return differences.filter((d) => d.kind === 'gap' && (isNew(d.a) || isNew(d.b)));
}

/** Whether `what` of a piece can be told: a size or a place, only of one in sight, not cut by its list's edge. */
export const canTell = (pieces) => {
  const all = byPath(pieces);
  return (path, what) => {
    const p = all.get(path);
    if (!p) return false;
    return !NUMBER.has(what) || (!!p.box && !p.out && !(p.cut && !PLACE.has(what)));
  };
};

/** Less the places, when something else changed on the screen or its board: what it holds moved with it. */
export const withoutMoves = (list, ...changes) =>
  changes.flat().some((c) => !PLACE.has(c.what)) ? list.filter((c) => !PLACE.has(c.what)) : list;

/** How high a control answers to a finger, when it is too low. */
const LOW = /^answers to a finger on (\d+) px$/;

/** A fault in words, the same for all the pieces of a kind: it has one cause. */
export function faultOf(f) {
  const kinds = f.name.replace(/:[^ ]+/g, '');
  if (LOW.test(f.fault)) return `${kinds}: too low for a finger`;
  return /^side by side/.test(f.fault)
    ? `${kinds}: ${f.fault}${f.text ? ` (${f.text})` : ''}`
    : `${f.name}: ${f.fault}${f.text ? ` (${f.text})` : ''}`;
}

/**
 * The faults of a screen anyone would see, whatever its board: [{ fault, name, text }]. Read before and after a change,
 * only the new ones count. `touch`: how high a control must answer to a finger (the phone), 0 for a mouse.
 */
export function faultsOf(page, { touch = 0, bottom = 0 } = {}) {
  return page.evaluate(
    ({ minTouch, bar }) => {
      const out = [];
      const up = (e) => e.assignedSlot ?? e.parentElement ?? e.getRootNode()?.host ?? null;
      const hidden = (e) =>
        !e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ||
        !!e.closest('.ion-page-hidden');
      const pieceOf = (e) => {
        for (let n = e; n; n = n.getRootNode()?.host) {
          const p = n.closest?.('[data-piece]');
          if (p) return p;
        }
        return null;
      };
      const nameOf = (p) =>
        p
          ? `${p.dataset.piece}${p.dataset.key ? `:${p.dataset.key}` : p.querySelector('[data-key]') ? `:${p.querySelector('[data-key]').dataset.key}` : ''}`
          : 'no piece';
      const tell = (fault, p, text = '') => out.push({ fault, name: nameOf(p), text });
      // A text cut by a box that does not scroll.
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const e = n.parentElement;
        if (!n.textContent.trim() || !e || e.closest('script, style, svg') || hidden(e)) continue;
        range.selectNodeContents(n);
        const r = range.getBoundingClientRect();
        if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight) continue;
        for (let at = e, i = 0; at && i < 6; at = up(at), i += 1) {
          const s = getComputedStyle(at);
          const c = at.getBoundingClientRect();
          const cutX =
            /hidden|clip/.test(s.overflowX) && (r.right > c.right + 2 || r.left < c.left - 2);
          const cutY =
            /hidden|clip/.test(s.overflowY) && (r.bottom > c.bottom + 2 || r.top < c.top - 2);
          if ((cutX || cutY) && c.width > 0) {
            tell(
              cutX ? 'text cut' : 'text cut in height',
              pieceOf(e),
              n.textContent.trim().slice(0, 40),
            );
            break;
          }
          if (/auto|scroll/.test(s.overflowX + s.overflowY)) break;
        }
      }
      // The controls in sight, the one on top of each point.
      const CONTROLS =
        'button, ion-button, ion-input, ion-textarea, input:not([type=hidden]), select, textarea, ion-segment-button, ion-chip, ion-fab-button, ion-tab-button, [role=button]';
      const controls = [...document.querySelectorAll(CONTROLS)].filter((e) => {
        const r = e.getBoundingClientRect();
        if (r.width < 4 || r.height < 4 || hidden(e) || e.parentElement?.closest(CONTROLS))
          return false;
        const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
        if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false;
        const hit = document.elementFromPoint(x, y);
        return !!hit && (e === hit || e.contains(hit) || hit.contains(e));
      });
      const boxes = controls.map((e) => [e, e.getBoundingClientRect()]);
      // The list that scrolls a control: what slides under a footer, or below the screen, is reached by scrolling.
      const listOf = (e) => {
        for (let n = up(e); n; n = up(n)) {
          const s = getComputedStyle(n);
          if (/auto|scroll/.test(s.overflowY) && n.scrollHeight > n.clientHeight + 1) return n;
        }
        return null;
      };
      const lists = new Map(controls.map((e) => [e, listOf(e)]));
      const goesOn = (n) => !!n && n.scrollTop + n.clientHeight < n.scrollHeight - 1;
      for (const [e, r] of boxes) {
        const p = pieceOf(e);
        if (r.right > innerWidth + 2 || r.left < -2) tell('out of the screen', p);
        if (
          bar &&
          r.bottom > innerHeight - bar + 1 &&
          r.top < innerHeight - bar &&
          !goesOn(lists.get(e))
        )
          tell('under the system bar', p);
        if (minTouch && !e.matches('input, textarea, ion-textarea')) {
          const x = r.left + r.width / 2;
          const mine = (y) => {
            const h = document.elementFromPoint(x, y);
            return !!h && (h === e || e.contains(h));
          };
          let [t, b] = [r.top + r.height / 2, r.top + r.height / 2];
          while (b - t < minTouch && mine(t - 1)) t -= 1;
          while (b - t < minTouch && mine(b + 1)) b += 1;
          // Cut by the edge of what scrolls: its whole height is not in sight.
          if (b - t < minTouch - 1 && b - t >= r.height - 3)
            tell(`answers to a finger on ${Math.round(b - t)} px`, p);
        }
      }
      // Two controls one over the other, and two on one line that are not as high.
      for (let i = 0; i < boxes.length; i += 1)
        for (let j = i + 1; j < boxes.length; j += 1) {
          const [[a, p], [b, q]] = [boxes[i], boxes[j]];
          if (a.contains(b) || b.contains(a)) continue;
          const w = Math.min(p.right, q.right) - Math.max(p.left, q.left);
          const h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
          const names = [nameOf(pieceOf(a)), nameOf(pieceOf(b))].join(' + ');
          if (w > 2 && h > 2) {
            if (lists.get(a) === lists.get(b))
              out.push({ fault: 'one over the other', name: names, text: '' });
          } else if (
            h > 0 &&
            w <= 0 &&
            w > -24 &&
            Math.abs(p.height - q.height) > 2 &&
            (up(a) === up(b) || up(up(a)) === up(b) || up(a) === up(up(b)))
          )
            out.push({
              fault: 'side by side, not the same height',
              name: names,
              text: `${Math.round(p.height)} and ${Math.round(q.height)} px`,
            });
        }
      return out;
    },
    { minTouch: touch, bar: bottom },
  );
}

/** The names a screen is drawn with, hidden parts included: classes, ids, attributes, and tags as `<tag`. */
export function namesDrawn(page) {
  return page.evaluate(() => {
    const names = new Set();
    const visit = (root) => {
      for (const e of root.querySelectorAll('*')) {
        names.add(`<${e.localName}`);
        for (const c of e.classList) names.add(c);
        for (const a of e.attributes) names.add(a.name);
        if (e.id) names.add(e.id);
        if (e.shadowRoot) visit(e.shadowRoot);
      }
    };
    visit(document);
    return [...names];
  });
}

/** The faults of the screen after that it had not before, each once. One too low already is told when it is lower. */
export function newFaults(before = [], after = []) {
  const low = (f) => Number(LOW.exec(f.fault)?.[1] ?? NaN);
  const key = (f) => `${low(f) ? 'low' : f.fault}|${f.name}|${f.text}`;
  const had = new Map(before.map((f) => [key(f), f]));
  const seen = new Set();
  return after.filter((f) => {
    const was = had.get(key(f));
    if ((was && !(low(f) < low(was) - 1)) || seen.has(key(f))) return false;
    return seen.add(key(f));
  });
}
