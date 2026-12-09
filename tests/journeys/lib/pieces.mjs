/* global document, innerWidth, innerHeight, getComputedStyle, NodeFilter -- used inside the page */
// The marks of the design system's pieces (`data-piece`, `data-piece-id`; packages/core/src/piece-kinds.ts) on the
// screen a journey reached. The comparison with the boards reads only these marks, so a control without one, a kind
// that is not in the list, a piece without an id or two pieces of one holder with the same id is a fault of the
// screen, reported before any comparison.
import { PIECE_KINDS, pieceIdOf } from '../../../packages/core/src/piece-kinds.ts';
import { pieceTexts } from './piece-label.mjs';

// Kinds that hold other pieces: a control inside one of them still needs its own mark. A control inside any other
// piece (the tick box of a row, the field of a search) is part of that piece.
const HOLDERS = ['tab-bar', 'context-bar', 'sheet', 'sheet-footer', 'dialog', 'facts'];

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
      for (const p of pieces) {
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
      const shown = (el) =>
        el.getBoundingClientRect().width > 0 &&
        el.getBoundingClientRect().height > 0 &&
        el.checkVisibility({ visibilityProperty: true, opacityProperty: false }) &&
        !el.closest('[aria-hidden="true"], .ion-page-hidden, [inert]');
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
          if (at.dataset.piece !== 'map') kinds.unshift(at.dataset.piece);
        return kinds.join('/');
      };
      return [...document.querySelectorAll('[data-piece]')].filter(shown).map((el) => ({
        kind: el.dataset.piece,
        id: idOf(el, kinds),
        holder: piecePath(el).split('/').at(-1) || null,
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
    ({ kinds }, idOf) => {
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
      const covered = (el, b) => {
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
      // A rectangle cut by the lists that scroll it inside a piece: what is scrolled away is not drawn.
      const cutByScroll = (q, e, el) => {
        let r = { left: q.left, top: q.top, right: q.right, bottom: q.bottom };
        for (const s of scrollersOf(e, el)) {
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
        const box = el.getBoundingClientRect();
        let fills = false;
        const parts = [el, ...(el.shadowRoot ? allIn(el.shadowRoot) : []), ...allIn(el)];
        for (const e of parts) {
          if (!e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
          if (e.matches('svg, img, canvas, video') || painted(e)) {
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
      const own = (el, inner) => inner.closest(PIECE) === el;
      // The elements of a piece that are its own: not inside a piece it holds.
      const ownElements = (el) => [el, ...[...el.querySelectorAll('*')].filter((e) => own(el, e))];
      // Its text, and the lines its text takes (the tops of its text's line boxes).
      let tops;
      let leaves;
      let looks;
      // How a text looks, from the design system's classes on the elements between it and its piece (both sides
      // draw with them): the monospace face, the colour of a state.
      const LOOKS = ['m-mono', 'mob-status--success', 'mob-status--warn', 'mob-status--danger'];
      const lookOf = (el, p) => {
        const found = new Set();
        for (let e = p; e && e !== el; e = e.parentElement)
          for (const c of LOOKS) if (e.classList.contains(c)) found.add(c);
        return [...found].sort().join(' ');
      };
      // The texts of a piece in the order they come, those an Ionic component draws in its shadow root included (the
      // calendar's month and days), with the element of the page that holds each (`host`).
      const textNodes = function* (root, host) {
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
        tops = new Set();
        leaves = [];
        looks = [];
        for (const [n, host] of textNodes(el)) {
          const p = n.parentElement;
          if (!p || !own(el, host) || !n.textContent.trim()) continue;
          if (host !== p && !inside(n, el)) continue;
          if (!p.checkVisibility({ visibilityProperty: true }) || !p.getClientRects().length)
            continue;
          // Inside an Ionic component's own parts, hidden from screen readers is not hidden (the calendar's weekdays).
          if (
            host === p &&
            p.closest('[aria-hidden="true"]') &&
            !el.closest('[aria-hidden="true"]')
          )
            continue;
          parts.push(n.textContent);
          leaves.push(n.textContent.trim());
          looks.push(lookOf(el, host));
          const range = document.createRange();
          range.selectNodeContents(n);
          for (const r of range.getClientRects()) if (r.width > 0) tops.add(Math.round(r.top));
        }
        for (const f of ownElements(el).filter((e) => e.matches('input, textarea')))
          if (!['checkbox', 'radio', 'range', 'hidden'].includes(f.type))
            parts.push(f.value || f.getAttribute('placeholder') || '');
        return parts.join(' ').replace(/\s+/g, ' ').trim();
      };
      const ON_ATTR = ['aria-pressed', 'aria-checked', 'aria-selected'];
      const isOn = (el) =>
        ownElements(el).some(
          (e) =>
            ON_ATTR.some((a) => e.getAttribute(a) === 'true') ||
            (e.matches('input[type=checkbox], input[type=radio]') && e.checked) ||
            (e.matches('ion-checkbox, ion-toggle, ion-radio') && e.checked === true) ||
            e.matches('ion-radio.radio-checked, ion-segment-button.segment-button-checked') ||
            e.matches('ion-tab-button.tab-selected'),
        );
      // Ionic's item and button move `aria-disabled` onto the native element inside their shadow root.
      const isOff = (el) =>
        ownElements(el).some(
          (e) =>
            (e.hasAttribute('disabled') && e.getAttribute('disabled') !== 'false') ||
            e.getAttribute('aria-disabled') === 'true' ||
            e.matches('.item-disabled, .button-disabled'),
        ) || !!el.shadowRoot?.querySelector('[aria-disabled="true"]');
      const step = (el) => `${el.dataset.piece}:${idOf(el, kinds) || '?'}`;
      const out = [];
      for (const el of document.querySelectorAll(PIECE)) {
        if (!shown(el)) continue;
        const b = el.getBoundingClientRect();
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
          // The map is drawn under what floats over it (a sheet, a button): it holds no piece.
          if (at.dataset.piece === 'map') continue;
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
        const dy = lists.reduce((n, s) => n + s.scrollTop, 0);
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
          cut:
            b.left < c.l - 0.5 || b.top < c.t - 0.5 || b.right > c.r + 0.5 || b.bottom > c.b + 0.5,
          text: textOf(el),
          lines: tops.size,
          leaves,
          looks,
          // What is typed in its own fields (a search).
          typed: ownElements(el)
            .filter((e) => e.matches('input, textarea'))
            .filter((f) => !['checkbox', 'radio', 'range', 'hidden'].includes(f.type))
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
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const p = n.parentElement;
        if (!p || !n.textContent.trim() || p.closest(PIECE)) continue;
        if (p.closest('style, script, template, .ion-page-hidden')) continue;
        const hidden = p.closest('[aria-hidden="true"]');
        if (hidden && !hidden.tagName.startsWith('ION-') && !hidden.classList.contains('ion-page'))
          continue;
        if (!p.checkVisibility({ visibilityProperty: true }) || !p.getClientRects().length)
          continue;
        const r = p.getBoundingClientRect();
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
        on: false,
        off: false,
        inner: '',
      });
      return out;
    },
    { kinds: PIECE_KINDS },
  );
}
