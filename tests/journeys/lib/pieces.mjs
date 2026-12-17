/* global document, innerWidth, innerHeight, getComputedStyle, NodeFilter, CSS -- used inside the page */
// The marks of the design system's pieces (`data-piece`, `data-piece-id`; packages/core/src/piece-kinds.ts) on the
// screen a journey reached. The comparison with the boards reads only these marks, so a control without one, a kind
// that is not in the list, a piece without an id or two pieces of one holder with the same id is a fault of the
// screen, reported before any comparison.
import { PIECE_KINDS, pieceIdOf } from '../../../packages/core/src/piece-kinds.ts';
import { pieceTexts } from './piece-label.mjs';

// Kinds that hold other pieces: a control inside one of them still needs its own mark. A control inside any other
// piece (the tick box of a row, the field of a search) is part of that piece; one drawn on the photo (a marker) is part
// of the drawing.
const HOLDERS = ['tab-bar', 'context-bar', 'sheet', 'sheet-footer', 'dialog', 'facts', 'line'];

// What a user can press or type in, in the page's own markup (Ionic's inner shadow parts are left out: the
// component's host carries the mark).
const CONTROLS = [
  'button',
  'a[href]',
  'input:not([type=hidden])',
  'select',
  'textarea',
  'ion-button',
  'ion-item[button]',
  'ion-checkbox',
  'ion-toggle',
  'ion-radio',
  'ion-input',
  'ion-searchbar',
  'ion-chip',
  'ion-tab-button',
  'ion-fab-button',
  // No control, but a piece a page opens by code: a message without its mark would be read nowhere.
  'ion-toast',
  '[role=button]',
  '[role=radio]',
  '[role=switch]',
  '[role=checkbox]',
].join(',');

/** The faults of the marks on the screen shown, one line each (empty: every piece is marked). */
export async function checkPieces(page) {
  const found = await inPage(
    page,
    ({ controls, holders, kinds }, idOf) => {
      // Seen: drawn with a size (the zero-size inputs that drive a native picker are no control of the screen).
      const shown = (el) =>
        el.getBoundingClientRect().width > 0 &&
        el.getBoundingClientRect().height > 0 &&
        el.checkVisibility({ visibilityProperty: true, opacityProperty: false }) &&
        !el.closest('[aria-hidden="true"], .ion-page-hidden, [inert]');
      const describe = (el) => {
        const name =
          el.getAttribute('aria-label') ?? el.getAttribute('placeholder') ?? el.textContent ?? '';
        return `<${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}` : ''}> « ${name.trim().replace(/\s+/g, ' ').slice(0, 40)} »`;
      };
      const unmarked = [];
      for (const el of document.querySelectorAll(controls)) {
        if (!shown(el)) continue;
        const piece = el.closest('[data-piece]');
        if (piece && (piece === el || !holders.includes(piece.dataset.piece))) continue;
        unmarked.push(describe(el));
      }
      const pieces = [...document.querySelectorAll('[data-piece]')].filter(shown).map((el) => ({
        el,
        kind: el.dataset.piece,
        id: idOf(el, kinds),
        holder: el.parentElement?.closest('[data-piece]') ?? null,
        name: describe(el),
      }));
      const holderName = (h) => (h ? `${h.dataset.piece} ${idOf(h, kinds) || '?'}` : 'écran');
      const holderIndex = new Map();
      const seen = new Set();
      const twice = [];
      // A dialog under another one at its place (each page of a run of steps holding its own): only the one on top is
      // seen, and readScreen leaves the others out (`covered`).
      const under = (el) => {
        const r = el.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        const top = at?.closest('[data-piece="dialog"]');
        return !!top && top !== el;
      };
      for (const p of pieces) {
        if (p.kind === 'dialog' && under(p.el)) continue;
        if (!holderIndex.has(p.holder)) holderIndex.set(p.holder, holderIndex.size);
        const key = `${holderIndex.get(p.holder)}|${p.kind}|${p.id}`;
        if (seen.has(key))
          twice.push(`${p.kind} « ${p.id} » deux fois dans ${holderName(p.holder)}`);
        else seen.add(key);
      }
      return {
        unmarked,
        kinds: pieces.map((p) => ({ kind: p.kind, id: p.id, name: p.name })),
        twice,
      };
    },
    { controls: CONTROLS, holders: HOLDERS, kinds: PIECE_KINDS },
  );
  const problems = [];
  for (const c of new Set(found.unmarked)) problems.push(`sans marque : ${c}`);
  for (const p of found.kinds) {
    if (!Object.prototype.hasOwnProperty.call(PIECE_KINDS, p.kind))
      problems.push(`genre inconnu « ${p.kind} » : ${p.name}`);
    else if (!p.id) problems.push(`${p.kind} sans id : ${p.name}`);
  }
  for (const t of new Set(found.twice)) problems.push(t);
  return problems;
}

/**
 * The marked pieces on the screen shown, in page order: kind, id, what names them (`data-value`, `data-record`, the
 * key of their own label: the first `data-key` inside that belongs to no other piece) and their text. Written by
 * `--pieces-dump`: the boards' marks (scripts/mark-boards.mjs) learn from it which value or record a text stands for.
 */
export function readPieces(page) {
  return inPage(
    page,
    ({ kinds }, idOf, textsOf) => {
      // The page under an open sheet counts, as in readScreen: Ionic hides it from screen readers only, and a board
      // draws it.
      const shown = (el) =>
        el.getBoundingClientRect().width > 0 &&
        el.getBoundingClientRect().height > 0 &&
        el.checkVisibility({ visibilityProperty: true, opacityProperty: false }) &&
        !el.closest('.ion-page-hidden');
      const ownKey = (el) => {
        for (const inner of el.querySelectorAll('[data-key]'))
          if (
            inner.parentElement?.closest('[data-piece]') === el &&
            !inner.hasAttribute('data-piece')
          )
            return inner.getAttribute('data-key');
        return null;
      };
      // Where it sits: the kinds of the pieces around it, outermost first (`row/facts`).
      const piecePath = (el) => {
        const kinds = [];
        for (
          let at = el.parentElement?.closest('[data-piece]');
          at;
          at = at.parentElement?.closest('[data-piece]')
        )
          if (!['map', 'photo'].includes(at.dataset.piece)) kinds.unshift(at.dataset.piece);
        return kinds.join('/');
      };
      // The piece that holds it (a drawing, the map or a photo, holds none), and its id: which line a field is in.
      const holderOf = (el) => {
        let at = el.parentElement?.closest('[data-piece]');
        while (at && ['map', 'photo'].includes(at.dataset.piece))
          at = at.parentElement?.closest('[data-piece]');
        return at ?? null;
      };
      return [...document.querySelectorAll('[data-piece]')].filter(shown).map((el) => ({
        kind: el.dataset.piece,
        id: idOf(el, kinds),
        holder: piecePath(el).split('/').at(-1) || null,
        holderId: holderOf(el) ? idOf(holderOf(el), kinds) : null,
        path: piecePath(el),
        value: el.getAttribute('data-value'),
        record: el.getAttribute('data-record'),
        key: el.getAttribute('data-key') ?? ownKey(el),
        texts: textsOf(el).map((t) => t.slice(0, 80)),
      }));
    },
    { kinds: PIECE_KINDS },
  );
}

/**
 * Runs `fn(arg, pieceIdOf, pieceTexts)` in the page: the id of a piece is read there with the same function the boards' comparison
 * uses (packages/core/src/piece-kinds.ts). Sent as source text (`__name` is the helper tsx adds to named functions).
 */
function inPage(page, fn, arg) {
  return page.evaluate(
    `(() => { const __name = (f) => f; return (${fn})(${JSON.stringify(arg)}, ${pieceIdOf}, ${pieceTexts}); })()`,
  );
}

/**
 * The marked pieces of a screen as the comparison with the boards reads them, the app and a board alike: each piece
 * by its place among the pieces (`path`: the kinds and ids of the pieces around it, then its own), with its box, its
 * own text (what it shows outside the pieces it holds, a field's value or placeholder; `leaves`: its own text nodes,
 * in order; `looks`: each leaf's look, from the design system's classes both sides draw with), whether it is on (pressed,
 * ticked, chosen, selected) and whether it is greyed out, from the marks and the attributes a user's tools read
 * (ARIA, `disabled`, `checked`), never from classes or markup of one side. A piece out of sight (off the screen,
 * scrolled out of its list, under another sheet) is read but `out` (not compared; its data still counts); one cut by
 * its list's edge is read but `cut` (its size and place are not compared).
 */
export function readScreen(page) {
  return inPage(
    page,
    ({ kinds }, pieceIdOf) => {
      // A record is named by its place, never by its data (the test data the boards copy): see pieceIdOf.
      const idOf = (el, k) => pieceIdOf(el, k, { records: 'position' });
      const PIECE = '[data-piece]';
      // Drawn: the page under an open sheet counts (Ionic hides it from screen readers only; a board draws it), a
      // page left behind by a pushed one does not.
      const shown = (el) =>
        el.getBoundingClientRect().width > 0 &&
        el.getBoundingClientRect().height > 0 &&
        el.checkVisibility({ visibilityProperty: true, opacityProperty: false }) &&
        !el.closest('.ion-page-hidden');
      const LAYER = '[data-piece=sheet], [data-piece=dialog]';
      // Covered: the point at its centre belongs to another sheet or dialog than its own (a sheet opened over another).
      // The map (and a photo) is never covered: sheets float over it and it stays in sight around them, whatever their
      // height (its centre falls under a sheet or not as the sheet grows).
      const covered = (el, b) => {
        // Nor is a message, shown over everything.
        if (['map', 'photo', 'toast'].includes(el.dataset.piece)) return false;
        const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        const over = hit?.closest(LAYER);
        return !!over && over !== el.closest(LAYER) && !el.contains(over);
      };
      // What a piece's box is cut by: the screen, and every box around it that clips (a scrolling list, a sheet).
      const clipOf = (el) => {
        let r = { l: 0, t: 0, r: innerWidth, b: innerHeight };
        for (let at = el.parentElement; at; at = at.parentElement) {
          const s = getComputedStyle(at);
          if (
            at.tagName === 'ION-CONTENT' ||
            s.overflowX !== 'visible' ||
            s.overflowY !== 'visible'
          ) {
            const b = at.getBoundingClientRect();
            r = {
              l: Math.max(r.l, b.left),
              t: Math.max(r.t, b.top),
              r: Math.min(r.r, b.right),
              b: Math.min(r.b, b.bottom),
            };
          }
        }
        return r;
      };
      // What a piece draws, as one box: its texts, its icons and pictures, and every part of it with a visible fill,
      // border or shadow (inside Ionic's own parts too: a button's fill), cut by what clips it. An empty box around
      // other things draws nothing: it is not what the eye measures. Null when the piece draws nothing.
      const clear = (c) => !c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c);
      const painted = (e) => {
        const st = getComputedStyle(e);
        if (!clear(st.backgroundColor) || st.backgroundImage !== 'none' || st.boxShadow !== 'none')
          return true;
        return ['Top', 'Right', 'Bottom', 'Left'].some(
          (k) =>
            parseFloat(st[`border${k}Width`]) > 0 &&
            st[`border${k}Style`] !== 'none' &&
            !clear(st[`border${k}Color`]),
        );
      };
      const allIn = (root) => {
        const list = [];
        for (const e of root.querySelectorAll('*')) {
          list.push(e);
          if (e.shadowRoot) list.push(...allIn(e.shadowRoot));
        }
        return list;
      };
      // The element a node shows in, through Ionic's own parts too: a row of a sheet scrolls in the content's inner part.
      const up = (e) => e.assignedSlot ?? e.parentElement ?? e.parentNode?.host ?? null;
      const scrolls = (e) => {
        const s = getComputedStyle(e);
        return (
          (/auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1) ||
          (/auto|scroll/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1)
        );
      };
      // The lists that scroll a node, nearest first, up to `until` (left out).
      const scrollersOf = (e, until = null) => {
        const list = [];
        for (let at = up(e); at && at !== until; at = up(at)) if (scrolls(at)) list.push(at);
        return list;
      };
      // A rectangle cut by the lists that scroll it inside a piece, and by the piece itself when it clips what it holds
      // (a sheet that scrolls its own rows): what is scrolled away is not drawn.
      const clips = (e) => {
        const s = getComputedStyle(e);
        return s.overflowX !== 'visible' || s.overflowY !== 'visible';
      };
      const cutByScroll = (q, e, el) => {
        let r = { left: q.left, top: q.top, right: q.right, bottom: q.bottom };
        const cutters = scrollersOf(e, el);
        if (e !== el && clips(el)) cutters.push(el);
        for (const s of cutters) {
          const v = s.getBoundingClientRect();
          r = {
            left: Math.max(r.left, v.left),
            top: Math.max(r.top, v.top),
            right: Math.min(r.right, v.right),
            bottom: Math.min(r.bottom, v.bottom),
          };
        }
        return { ...r, width: r.right - r.left, height: r.bottom - r.top };
      };
      // The card of a dialog held in an Ionic modal is drawn by the modal's own wrapper, around the marked piece.
      const cardOf = (el) =>
        el.dataset.piece === 'dialog'
          ? (el.closest('ion-modal')?.shadowRoot?.querySelector('.modal-wrapper') ?? null)
          : null;
      // The box of a piece: a message's is its drawn part, for Ionic lays its host over the whole screen.
      const boxOf = (el) =>
        (
          cardOf(el) ||
          (el.tagName === 'ION-TOAST' && el.shadowRoot?.querySelector('.toast-wrapper')) ||
          el
        ).getBoundingClientRect();
      const drawnBox = (el, c) => {
        let l = Infinity;
        let t = Infinity;
        let r = -Infinity;
        let b = -Infinity;
        const add = (q) => {
          if (q.width <= 0 || q.height <= 0) return;
          l = Math.min(l, q.left);
          t = Math.min(t, q.top);
          r = Math.max(r, q.right);
          b = Math.max(b, q.bottom);
        };
        // Whether one painted part covers the piece's whole box (a row's fill or its separator line).
        const box = boxOf(el);
        let fills = false;
        const card = cardOf(el);
        const parts = [
          ...(card ? [card] : []),
          el,
          ...(el.shadowRoot ? allIn(el.shadowRoot) : []),
          ...allIn(el),
        ];
        for (const e of parts) {
          if (!e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
          // A tick box or a choice dot the browser draws itself is drawn like a picture (its box is what it draws; a
          // slider's box is not: its track is thinner).
          if (
            e.matches('svg, img, canvas, video, input[type=checkbox], input[type=radio]') ||
            painted(e)
          ) {
            const q = cutByScroll(e.getBoundingClientRect(), e, el);
            add(q);
            if (
              painted(e) &&
              q.left <= box.left + 1 &&
              q.right >= box.right - 1 &&
              q.top <= box.top + 1 &&
              q.bottom >= box.bottom - 1
            )
              fills = true;
          }
        }
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (
            !n.textContent.trim() ||
            !n.parentElement?.checkVisibility({ visibilityProperty: true })
          )
            continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          for (const q of range.getClientRects()) add(cutByScroll(q, n.parentElement, el));
        }
        l = Math.max(l, c.l);
        t = Math.max(t, c.t);
        r = Math.min(r, c.r);
        b = Math.min(b, c.b);
        return r > l && b > t ? { x: l, y: t, w: r - l, h: b - t, fills } : null;
      };

      // How it looks, as the browser draws it, read the same way on both sides whatever the markup (an Ionic part, a
      // board's plain element): colours as `rgba(r,g,b,a)`.
      const probe = document.createElement('i');
      const colour = (c) => {
        if (!c || c === 'transparent') return null;
        let m = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(c);
        if (m) {
          const a = m[4] === undefined ? 1 : +m[4];
          return a === 0 ? null : `rgba(${+m[1]},${+m[2]},${+m[3]},${Math.round(a * 100) / 100})`;
        }
        m = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/.exec(c);
        if (m) {
          const a = m[4] === undefined ? 1 : +m[4];
          const v = (x) => Math.round(+x * 255);
          return a === 0
            ? null
            : `rgba(${v(m[1])},${v(m[2])},${v(m[3])},${Math.round(a * 100) / 100})`;
        }
        // Another notation (oklch…): the browser's own conversion, through an element.
        probe.style.color = c;
        document.body.append(probe);
        const out = getComputedStyle(probe).color;
        probe.remove();
        return out === c ? c : colour(out);
      };
      // The opacity it is drawn with: its own and that of every box around it.
      const opacityOf = (e) => {
        let o = 1;
        for (let at = e; at; at = up(at)) if (at.nodeType === 1) o *= +getComputedStyle(at).opacity;
        return Math.round(o * 100) / 100;
      };
      const fontOf = (st) =>
        [
          st.fontFamily.split(',')[0].replace(/["']/g, '').trim(),
          st.fontWeight,
          `${Math.round(parseFloat(st.fontSize) * 2) / 2}px`,
          st.fontStyle === 'normal' ? '' : st.fontStyle,
          st.textTransform === 'none' ? '' : st.textTransform,
          st.letterSpacing === 'normal' || parseFloat(st.letterSpacing) === 0
            ? ''
            : `espacement ${Math.round(parseFloat(st.letterSpacing) * 10) / 10}px`,
          st.textDecorationLine === 'none' ? '' : st.textDecorationLine,
        ]
          .filter(Boolean)
          .join(' ');
      const textStyle = (p) => {
        const st = getComputedStyle(p);
        return { color: colour(st.color), font: fontOf(st), opacity: opacityOf(p) };
      };
      // The piece an element belongs to, through Ionic's own parts (a part of a component inside a piece).
      const pieceOf = (e) => {
        for (let n = e; n; n = n.getRootNode()?.host) {
          const p = n.closest?.(PIECE);
          if (p) return p;
        }
        return null;
      };
      // An icon by its shapes (the same drawing whatever its markup's order of attributes), as the icon files write them.
      const SHAPES = 'path, circle, rect, line, polyline, polygon, ellipse';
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
      const shapeOf = (svg) =>
        [
          `viewBox=${(svg.getAttribute('viewBox') ?? '').replace(/\s+/g, ' ').trim()}`,
          // In any order: the order of its shapes does not change the drawing (one colour).
          ...[...svg.querySelectorAll(SHAPES)]
            .map(
              (sh) =>
                sh.tagName.toLowerCase() +
                GEOMETRY.filter((g) => sh.hasAttribute(g))
                  .map((g) => ` ${g}=${sh.getAttribute(g).replace(/\s+/g, ' ').trim()}`)
                  .join(''),
            )
            .sort(),
        ].join(';');
      // The design's colours by name (the custom properties of :root that hold a colour): colour → first name.
      const paletteOf = () => {
        const names = new Set();
        const walk = (rules) => {
          for (const r of rules) {
            if (r.cssRules) walk(r.cssRules);
            if (r.style && /:root/.test(r.selectorText ?? ''))
              for (const k of r.style) if (k.startsWith('--')) names.add(k);
          }
        };
        for (const sheet of document.styleSheets) {
          try {
            walk(sheet.cssRules);
          } catch {
            // a sheet of another origin: not readable
          }
        }
        const root = getComputedStyle(document.documentElement);
        const out = {};
        for (const k of names) {
          const v = root.getPropertyValue(k).trim();
          if (!v || !CSS.supports('color', v)) continue;
          const c = colour(v);
          if (c && !(c in out)) out[c] = k;
        }
        return out;
      };
      // Its own paint: the colours of its fills (its own parts, Ionic's parts and drawn ::before/::after included), its
      // borders, the rounding of its largest fill, whether it casts a shadow, its icons (shape, colour, size).
      const paintOf = (el) => {
        const fills = new Set();
        // A swatch paints the colour of a record (a filter's, a window's, a region's): data, not the design.
        const swatches = [];
        const borders = new Set();
        let shadow = false;
        let radius = 0;
        let largest = 0;
        // A slider, a tick box or a radio button is drawn by the browser on a board (`accent-color`; what it draws
        // cannot be read) and by Ionic's parts in the app: of each, its colour only (the board's `accent-color`, the
        // app's active colour).
        const NATIVE = 'input[type=range], input[type=checkbox], input[type=radio]';
        const ACTIVE = {
          'ION-RANGE': '--bar-background-active',
          'ION-RADIO': '--color-checked',
          'ION-CHECKBOX': '--checkbox-background-checked',
        };
        const controlOf = (e) => {
          for (let n = e; n; n = n.getRootNode()?.host) {
            const r = n.closest?.('ion-range');
            if (r) return r;
            const host = n.getRootNode()?.host;
            if (host?.matches('ion-radio, ion-checkbox') && n.closest('.native-wrapper'))
              return host;
            const native = n.closest?.(NATIVE);
            if (native && getComputedStyle(native).appearance !== 'none') return native;
          }
          return null;
        };
        // A spinner is Ionic's drawing in the app, a turning ring of borders on a board: one sign on both sides, of its
        // colour and its laid-out size (its box on the screen changes as it turns).
        const SPINNER = 'ion-spinner, .auto-solve-spinner, .loading-spinner, .targets-spinner';
        const spinnerOf = (e) => {
          for (let n = e; n; n = n.getRootNode()?.host) {
            const s = n.closest?.(SPINNER);
            if (s) return s;
          }
          return null;
        };
        const all = [el, ...(el.shadowRoot ? allIn(el.shadowRoot) : []), ...allIn(el)].filter(
          (e) =>
            pieceOf(e) === el &&
            e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
            !e.closest('svg') &&
            !spinnerOf(e),
        );
        const controls = [...new Set(all.map(controlOf).filter(Boolean))].map((r) => ({
          kind: /range/i.test(r.tagName + r.type)
            ? 'du curseur'
            : /radio/i.test(r.tagName + r.type)
              ? 'du bouton radio'
              : 'de la case',
          color: colour(
            r.matches('input')
              ? getComputedStyle(r).accentColor
              : getComputedStyle(r).getPropertyValue(ACTIVE[r.tagName]).trim(),
          ),
          // A tick box's or a radio button's own box (the browser's, or Ionic's drawn one): its size. A slider is drawn
          // of other parts on each side (a track and a knob in Ionic): its colour only.
          size: (() => {
            if (/range/i.test(r.tagName + r.type)) return null;
            const box = r.matches('input') ? r : r.shadowRoot?.querySelector('[part~=container]');
            const q = box?.getBoundingClientRect();
            return q ? [Math.round(q.width), Math.round(q.height)] : null;
          })(),
        }));
        // A part with no size paints nothing (a field's focus bar, scaled to nothing until it is focused), but for the
        // bar of a work under way, empty at its start.
        const parts = all.filter((e) => {
          const q = e.getBoundingClientRect();
          const bar = el.dataset.piece === 'progress-row';
          return !controlOf(e) && (q.width > 0 || bar) && q.height > 0;
        });
        const read = (st, e, pseudo) => {
          if (pseudo && (st.content === 'none' || st.content === 'normal' || st.display === 'none'))
            return;
          const bg = colour(st.backgroundColor);
          if (bg && !pseudo && e.classList?.contains('mob-swatch')) swatches.push(bg);
          else if (bg) fills.add(bg);
          for (const k of ['Top', 'Right', 'Bottom', 'Left']) {
            const w = parseFloat(st[`border${k}Width`]);
            const c = colour(st[`border${k}Color`]);
            if (w > 0 && st[`border${k}Style`] !== 'none' && c)
              borders.add(`${Math.round(w * 2) / 2}px ${c}`);
          }
          if (st.boxShadow !== 'none') shadow = true;
          if (!pseudo && (bg || st.boxShadow !== 'none')) {
            const q = e.getBoundingClientRect();
            if (q.width * q.height > largest) {
              largest = q.width * q.height;
              radius = Math.round(
                Math.max(
                  ...['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((k) =>
                    Math.min(parseFloat(st[`border${k}Radius`]) || 0, q.height / 2),
                  ),
                ),
              );
            }
          }
        };
        const card = cardOf(el);
        if (card) read(getComputedStyle(card), card, false);
        for (const e of parts) {
          read(getComputedStyle(e), e, false);
          read(getComputedStyle(e, '::before'), e, true);
          read(getComputedStyle(e, '::after'), e, true);
        }
        // A board's stand-in for the scrollbar the browser draws (in the scrollbar's colour) is not an icon.
        const thumb = colour(
          getComputedStyle(document.documentElement).getPropertyValue('--scrollbar-thumb').trim(),
        );
        // Its icons, those an Ionic component draws in its own parts included (a calendar's month arrows), but for a
        // tick box's own tick; in the order they show (top to bottom, left to right), whatever the markup.
        const box = el.getBoundingClientRect();
        const icons = [el, ...(el.shadowRoot ? allIn(el.shadowRoot) : []), ...allIn(el)]
          .filter((e) => e.matches(`svg, ${SPINNER}`))
          .filter((svg) => {
            const q = svg.getBoundingClientRect();
            const cx = q.left + q.width / 2;
            const cy = q.top + q.height / 2;
            return (
              pieceOf(svg) === el &&
              !controlOf(svg) &&
              (svg.matches(SPINNER) || !spinnerOf(svg)) &&
              !(thumb && colour(getComputedStyle(svg).color) === thumb) &&
              !svg.parentElement?.closest('svg') &&
              svg.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
              q.width > 0 &&
              cx > box.left &&
              cx < box.right &&
              cy > box.top &&
              cy < box.bottom
            );
          })
          .map((svg) => {
            const q = svg.getBoundingClientRect();
            if (svg.matches(SPINNER)) {
              const st = getComputedStyle(svg);
              return {
                shape: 'spinner',
                color: colour(svg.matches('ion-spinner') ? st.color : st.borderTopColor),
                x: q.left,
                y: q.top,
                w: svg.offsetWidth,
                h: svg.offsetHeight,
              };
            }
            return {
              shape: shapeOf(svg),
              // The icon a photo's card shows while it has no picture.
              ...(svg.closest('.mob-photo-card, .mob-photo-tile') && !svg.closest('.mob-tag')
                ? { standIn: true }
                : {}),
              color: colour(getComputedStyle(svg).color),
              x: q.left,
              y: q.top,
              w: Math.round(q.width * 2) / 2,
              h: Math.round(q.height * 2) / 2,
            };
          })
          .sort((u, v) => (Math.abs(u.y - v.y) > 4 ? u.y - v.y : u.x - v.x))
          .map(({ x, y, ...icon }) => icon);
        return {
          fills: [...fills].sort(),
          swatches,
          borders: [...borders].sort(),
          radius,
          shadow,
          controls,
          opacity: opacityOf(el),
          icons,
          // A photo's card showing its picture.
          picture: [...el.querySelectorAll('.mob-photo-picture')].some(
            (i) => i.getBoundingClientRect().width > 0,
          ),
        };
      };
      const own = (el, inner) => inner.closest(PIECE) === el;
      // The elements of a piece that are its own: not inside a piece it holds.
      const ownElements = (el) => [el, ...[...el.querySelectorAll('*')].filter((e) => own(el, e))];
      // Its text, and the lines its text takes (the tops of its text's line boxes).
      let tops;
      let leaves;
      let looks;
      let styles;
      // How a text looks, from the design system's classes on the elements between it and its piece (both sides
      // draw with them): the monospace face, the colour of a state.
      const LOOKS = ['m-mono', 'mob-status--success', 'mob-status--warn', 'mob-status--danger'];
      // What a text of a photo's card is (PhotoTile, PhoneTags): its state, its name, a chip of one kind or the count
      // of the others. scripts/align-boards.mjs puts each in its place on the board's card.
      LOOKS.push('mob-photo-state', 'mob-photo-state--busy', 'mob-photo-card-name');
      LOOKS.push(...['setup', 'poi', 'label', 'dso', 'more'].map((k) => `mob-tag--${k}`));
      const lookOf = (el, p) => {
        const found = new Set();
        for (let e = p; e && e !== el; e = e.parentElement)
          for (const c of LOOKS) if (e.classList.contains(c)) found.add(c);
        return [...found].sort().join(' ');
      };
      // The texts of a piece in the order they come, those an Ionic component draws in its shadow root included (the
      // calendar's month and days), with the element of the page that holds each (`host`).
      const textNodes = function* (root, host) {
        // A message is drawn whole in its own shadow root.
        if (root.tagName === 'ION-TOAST' && root.shadowRoot)
          yield* textNodes(root.shadowRoot, root);
        const walker = document.createTreeWalker(
          root,
          NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
        );
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (n.nodeType === 3 /* a text */) yield [n, host ?? n.parentElement];
          else if (n.matches('style, script')) continue;
          else if (n.shadowRoot) yield* textNodes(n.shadowRoot, host ?? n);
        }
      };
      // A text in a shadow root counts where it shows inside its piece (a calendar keeps the months beside the one
      // shown, scrolled out of sight).
      const inside = (n, el) => {
        const range = document.createRange();
        range.selectNodeContents(n);
        const q = range.getBoundingClientRect();
        const b = el.getBoundingClientRect();
        const cx = q.left + q.width / 2;
        const cy = q.top + q.height / 2;
        return q.width > 0 && cx > b.left && cx < b.right && cy > b.top && cy < b.bottom;
      };
      const textOf = (el) => {
        const parts = [];
        let marker = null;
        tops = new Set();
        leaves = [];
        looks = [];
        styles = [];
        for (const [n, host] of textNodes(el)) {
          const p = n.parentElement;
          if (!p || !own(el, host) || !n.textContent.trim()) continue;
          // A text area's words are its value, read with the fields below.
          if (p.tagName === 'TEXTAREA') continue;
          if (host !== p && !inside(n, el)) continue;
          if (!p.checkVisibility({ visibilityProperty: true }) || !p.getClientRects().length)
            continue;
          // Inside an Ionic component's own parts, hidden from screen readers is not hidden (the calendar's weekdays).
          // Hidden by the piece itself (an exposure line's "×") it is a decoration, also on a page Ionic hides behind
          // a sheet (that hiding is around the piece, not in it).
          const hiddenBy = host === p ? p.closest('[aria-hidden="true"]') : null;
          if (hiddenBy && el.contains(hiddenBy)) continue;
          // The round mark a list draws before each item is on screen like a typed "•": read as one.
          const item = p.closest('li');
          const marked =
            item &&
            el.contains(item) &&
            item !== marker &&
            getComputedStyle(item).display === 'list-item' &&
            getComputedStyle(item).listStyleType === 'disc';
          if (marked) {
            marker = item;
            parts.push('•');
          }
          parts.push(n.textContent);
          leaves.push(n.textContent.trim());
          looks.push(lookOf(el, host));
          styles.push(textStyle(p));
          const range = document.createRange();
          range.selectNodeContents(n);
          for (const r of range.getClientRects()) if (r.width > 0) tops.add(Math.round(r.top));
        }
        // A field drawn on screen only: the phone's own date, time or colour picker opens from an input that takes no
        // room (its value is shown elsewhere, or as a swatch).
        const drawn = (f) => {
          const q = f.getBoundingClientRect();
          return (
            q.width >= 1 &&
            q.height >= 1 &&
            f.checkVisibility({ visibilityProperty: true, opacityProperty: true })
          );
        };
        for (const f of ownElements(el).filter((e) => e.matches('input, textarea')))
          if (!['checkbox', 'radio', 'range', 'hidden'].includes(f.type) && drawn(f))
            parts.push(f.value || f.getAttribute('placeholder') || '');
        // A drop-down list shows its chosen option (a board's "Ajouter un champ…").
        for (const s of ownElements(el).filter((e) => e.matches('select') && drawn(e))) {
          const text = s.selectedOptions[0]?.textContent.trim() ?? '';
          if (!text) continue;
          parts.push(text);
          leaves.push(text);
          looks.push(lookOf(el, s));
          styles.push(textStyle(s));
        }
        return parts.join(' ').replace(/\s+/g, ' ').trim();
      };
      const ON_ATTR = ['aria-pressed', 'aria-checked', 'aria-selected'];
      // Ionic's button and item move `role` and the `aria-*` state given to them onto the native element inside their
      // shadow root (a region row's `aria-checked`): the state is read there too.
      const nativeOf = (e) =>
        e.matches('ion-button, ion-item') ? e.shadowRoot?.querySelector('[part="native"]') : null;
      const ariaOf = (e, a) => e.getAttribute(a) ?? nativeOf(e)?.getAttribute(a) ?? null;
      // A box ticked for part of what it stands for ("Tous" with some of its rows ticked) is a third state: `mixed`.
      const isMixed = (el) =>
        ownElements(el).some(
          (e) =>
            ariaOf(e, 'aria-checked') === 'mixed' ||
            (e.matches('input[type=checkbox], ion-checkbox') && e.indeterminate === true),
        );
      const isOn = (el) => (isMixed(el) ? 'mixed' : isOnOrOff(el));
      const isOnOrOff = (el) =>
        ownElements(el).some(
          (e) =>
            ON_ATTR.some((a) => ariaOf(e, a) === 'true') ||
            (e.matches('input[type=checkbox], input[type=radio]') && e.checked) ||
            (e.matches('ion-checkbox, ion-toggle, ion-radio') && e.checked === true) ||
            e.matches('ion-radio.radio-checked, ion-segment-button.segment-button-checked') ||
            e.matches('ion-tab-button.tab-selected'),
        );
      // Ionic's item and button move `aria-disabled` onto the native element inside their shadow root. A greyed row
      // that still answers a tap (its toast says why) carries the app's own `mob-row--disabled`: Ionic drops
      // `aria-disabled` from an item that is not a button.
      const isOff = (el) =>
        ownElements(el).some(
          (e) =>
            (e.hasAttribute('disabled') && e.getAttribute('disabled') !== 'false') ||
            e.getAttribute('aria-disabled') === 'true' ||
            e.matches('.item-disabled, .button-disabled, .mob-row--disabled'),
        ) || !!el.shadowRoot?.querySelector('[aria-disabled="true"]');
      const step = (el) => `${el.dataset.piece}:${idOf(el, kinds) || '?'}`;
      const out = [];
      for (const el of document.querySelectorAll(PIECE)) {
        if (!shown(el)) continue;
        const b = boxOf(el);
        const c = clipOf(el);
        // Out of sight: off the screen, scrolled out of its list, or under another sheet. Kept (its data is read),
        // but not compared.
        const unseen =
          b.right <= c.l + 1 ||
          b.left >= c.r - 1 ||
          b.bottom <= c.t + 1 ||
          b.top >= c.b - 1 ||
          covered(el, b);
        const around = [];
        let layer = '';
        for (let at = el.parentElement?.closest(PIECE); at; at = at.parentElement?.closest(PIECE)) {
          // A drawing (the map, a photo) is drawn under what floats over it (a sheet, a button): it holds no piece.
          if (['map', 'photo'].includes(at.dataset.piece)) continue;
          around.unshift(step(at));
          if (!layer && ['sheet', 'dialog'].includes(at.dataset.piece)) layer = step(at);
        }
        if (['sheet', 'dialog'].includes(el.dataset.piece)) layer = step(el);
        const round = (v) => Math.round(v * 2) / 2;
        // Measured by what it draws; its box as laid out stays in `box` (what is out of sight, cut, covered).
        const d = drawnBox(el, c);
        // Measured as if every list it scrolls in were at its top: how far a list is scrolled is not compared.
        const lists = scrollersOf(el);
        const dx = lists.reduce((n, s) => n + s.scrollLeft, 0);
        // A board draws a list scrolled by moving it up: a negative top margin (which the app never uses) on the piece,
        // on an element around it, or on one before it in the same flow (the list's first heading). Taken back the same
        // way.
        let raised = 0;
        if (!document.querySelector('ion-app'))
          for (let at = el; at && at !== document.body; at = at.parentElement)
            for (let e = at; e; e = e.previousElementSibling) {
              // Several rows' worth: a slight overlap a few pixels high is the board's design, not a scroll.
              const m = parseFloat(getComputedStyle(e).marginTop);
              if (m <= -100) raised -= m;
            }
        const dy = lists.reduce((n, s) => n + s.scrollTop, 0) + raised;
        // Out of sight only by where it lies (its list scrolled away from it, or below the screen's edge), not under
        // another sheet: still compared for its text and states.
        const scrolled = unseen && !covered(el, b);
        out.push({
          path: [...around, step(el)].join(' / '),
          kind: el.dataset.piece,
          id: idOf(el, kinds),
          record: el.getAttribute('data-record'),
          value: el.getAttribute('data-value'),
          layer,
          x: round((d ? d.x : b.left) + dx),
          y: round((d ? d.y : b.top) + dy),
          w: round(d ? d.w : b.width),
          h: round(d ? d.h : b.height),
          drawn: !!d,
          // A part of it paints its whole box: what it draws is its box.
          fills: !!d?.fills,
          box: {
            x: round(b.left + dx),
            y: round(b.top + dy),
            w: round(b.width),
            h: round(b.height),
          },
          out: unseen,
          scrolled,
          // In a list that scrolls (or that a board draws scrolled): placed among its rows, never by the screen's edge.
          inList: lists.length > 0 || raised > 0,
          cut:
            b.left < c.l - 0.5 || b.top < c.t - 0.5 || b.right > c.r + 0.5 || b.bottom > c.b + 0.5,
          text: textOf(el),
          lines: tops.size,
          leaves,
          looks,
          // How each of its texts is drawn (colour, font, opacity), in the order of `leaves`; how the piece is painted.
          styles,
          paint: paintOf(el),
          // Whether it draws a picture (the map's sky, a board's photo outlines), not only words on a fill.
          pictures: !!el.querySelector('svg:not([aria-hidden="true"]), canvas, img, video'),
          // What is typed in its own fields (a search).
          typed: ownElements(el)
            .filter((e) => e.matches('input, textarea'))
            .filter((f) => !['checkbox', 'radio', 'range', 'hidden'].includes(f.type))
            // Drawn on screen only (not the phone's own pickers' inputs, which take no room).
            .filter((f) => {
              const q = f.getBoundingClientRect();
              return q.width >= 1 && q.height >= 1;
            })
            .map((f) => f.value),
          on: isOn(el),
          off: isOff(el),
          inner: [...el.querySelectorAll(PIECE)]
            .filter((e) => e.parentElement?.closest(PIECE) === el && shown(e))
            .map((e) => e.dataset.piece)
            .sort()
            .join(','),
        });
      }
      // The texts that belong to no piece (an object's catalogue line drawn by a page), as one item: `screen`. A text a
      // board hides from screen readers is a decoration (its status bar's clock); the page Ionic hides behind a sheet is
      // not.
      const loose = [];
      const below = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const p = n.parentElement;
        if (!p || !n.textContent.trim() || p.closest(PIECE)) continue;
        // A board's keyboard is the place the phone's own keyboard takes: the system draws it, never the app.
        if (p.closest('style, script, template, .ion-page-hidden, .mob-keyboard')) continue;
        const hidden = p.closest('[aria-hidden="true"]');
        if (hidden && !hidden.tagName.startsWith('ION-') && !hidden.classList.contains('ion-page'))
          continue;
        if (!p.checkVisibility({ visibilityProperty: true }) || !p.getClientRects().length)
          continue;
        const r = p.getBoundingClientRect();
        if (r.top >= innerHeight && r.right > 0 && r.left < innerWidth)
          below.push(n.textContent.trim());
        if (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) continue;
        loose.push(n.textContent.trim());
      }
      out.push({
        path: 'screen',
        kind: 'screen',
        id: 'screen',
        record: null,
        value: null,
        layer: '',
        x: 0,
        y: 0,
        w: innerWidth,
        h: innerHeight,
        out: false,
        cut: true,
        text: loose.join(' ').replace(/\s+/g, ' '),
        lines: 0,
        leaves: loose,
        below,
        on: false,
        off: false,
        inner: '',
        palette: paletteOf(),
      });
      return out;
    },
    { kinds: PIECE_KINDS },
  );
}
