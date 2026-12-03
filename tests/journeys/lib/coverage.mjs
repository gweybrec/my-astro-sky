/* global window -- used inside the page, by page.evaluate */
// What a journey run has not explored:
//   - controls: every control seen on screen in a reached state, and whether any step used it (a button no journey
//     ever pressed is a path the map does not follow);
//   - code: the lines of src/ and packages/ that never ran in Chrome during the run (hover tooltips, conditions, error
//     branches that no visible control reveals), from Chrome's precise coverage and the build's source maps.
import fs from 'node:fs';
import path from 'node:path';

// ── Controls ────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Installed in every page (addInitScript): `window.__journeys.controls()` lists the visible controls with a stable key,
 * `window.__journeys.keyOf(element)` gives the key of the control an element belongs to.
 * The key is "<layer> | <kind> | <name>": the layer is the dialog (its title), the tooltip, or the part of the window
 * (side panel, map, gallery, plans). A control named by one of the app's own texts (`uiTexts`, lib/ui-texts.mjs) keeps
 * its name; one named by data (a photo's or an object's name) inside a list shares one key with its row's siblings.
 */
export const controlsScript = (uiTexts) => `(() => {
  const UI = new Set(${JSON.stringify(uiTexts)});
  // An interface text, also with a count or an arrow after it ("Ciels (2) ▾"), or a symbol alone ("⚙", "✕").
  const isUi = (name) => {
    const bare = name.replace(/[▾▸▴▲▼›‹»«✕×]/g, '').replace(/\\s*\\(#\\)\\s*$/, '').replace(/^[+✕×]\\s*/, '').trim();
    return UI.has(name) || UI.has(bare) || !/[\\p{L}\\d]/u.test(bare);
  };
  // The phone's Ionic controls count by their host element: their own button or field is inside a shadow root.
  const CLICKABLE = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=menuitem], [role=option], [role=checkbox], [role=switch], [role=radio], [role=link], ion-button, ion-tab-button, ion-item[button], ion-segment-button, ion-toggle, ion-checkbox, ion-radio, ion-select, ion-searchbar, ion-back-button, ion-range';
  const PARTS = { 'side-panel': 'panneau latéral', 'map-container': 'carte', 'gallery-container': 'galerie', 'plans-container': 'plans', 'view-tabs': 'onglets' };
  // \`anywhere\`: also a control scrolled out of view (the toggle sweep: a fold that only moves the controls below it
  // into view reveals nothing).
  const shown = (el, anywhere = false) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    if (!anywhere && (r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight)) return false;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) < 0.05) return false;
    }
    return true;
  };
  // As normalizeText of lib/ui-texts.mjs.
  const norm = (s) => (s || '').replace(/\\{[^}]*\\}/g, '#').replace(/\\s+/g, ' ').trim().replace(/\\d+([.,]\\d+)?/g, '#').slice(0, 50);
  const layerOf = (el) => {
    const modal = el.closest('.modal, [role=dialog]');
    if (modal) {
      const h = modal.querySelector('.modal-header h2, .modal-header h3, h2, h3');
      return 'fenêtre « ' + norm(h ? h.textContent : '?') + ' »';
    }
    if (el.closest('#tooltip')) return 'infobulle de la carte';
    // The panel, popup or card the control is in, so that the same button in two panels (an object's, a star's)
    // counts twice: the first class of the nearest such block that is not the window's part itself.
    let block = '';
    for (let n = el.parentElement; n && !block; n = n.parentElement) {
      if (n.id && PARTS[n.id]) break;
      const cls = typeof n.className === 'string' ? n.className.split(/\\s+/).find((c) => BLOCK.test(c)) : null;
      if (cls) block = ' › ' + cls;
    }
    for (let n = el; n; n = n.parentElement) if (n.id && PARTS[n.id]) return PARTS[n.id] + block;
    return 'page' + block;
  };
  // A row of a list: one of 3 or more siblings of the same tag and class, within 4 levels above the control.
  // Classes that only say a row's state (an Ionic checkbox's "checkbox-checked") do not make it another kind of row.
  // Sorted: Ionic adds its classes before or after the app's, depending on when the row was drawn.
  const rowClass = (n) => String(n.className).split(/\\s+/).filter((c) => c && !/checked|selected|activated|focused|indeterminate|disabled/.test(c)).sort().join(' ');
  const listItemOf = (el) => {
    let n = el;
    for (let i = 0; i < 5 && n && n.parentElement; i++, n = n.parentElement) {
      if (!n.className || typeof n.className !== 'string') continue;
      const same = [...n.parentElement.children].filter((c) => c.tagName === n.tagName && rowClass(c) === rowClass(n));
      if (same.length >= 3) return n;
    }
    return null;
  };
  const nameOf = (el) => {
    const own = el.getAttribute('aria-label') || el.getAttribute('title');
    if (own) return own;
    // An Ionic host hands its aria-label to the native control in its shadow root.
    const inner = el.shadowRoot && el.shadowRoot.querySelector('[aria-label]');
    if (inner && inner.getAttribute('aria-label')) return inner.getAttribute('aria-label');
    if (el.matches('input, select, textarea')) {
      const label = el.id && document.querySelector('label[for="' + el.id + '"]');
      return el.getAttribute('placeholder') || (label && label.textContent) || (el.closest('label') && el.closest('label').textContent) || el.type || el.tagName;
    }
    return el.textContent;
  };
  const BLOCK = /(panel|popup|popover|card|menu|dropdown|picker|sheet|overlay|bar|ribbon|section)$/i;
  const kindOf = (el) => el.getAttribute('role') || (el.tagName === 'INPUT' ? 'input ' + el.type : el.tagName.toLowerCase());
  const isDisabled = (el) => el.disabled === true || el.getAttribute('aria-disabled') === 'true';
  const controlOf = (el) => {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (n.matches(CLICKABLE)) return n;
      if (getComputedStyle(n).cursor === 'pointer' && (!n.parentElement || getComputedStyle(n.parentElement).cursor !== 'pointer')) return n;
    }
    return el;
  };
  const keyOf = (target) => {
    // A step may find the native control inside an Ionic host's shadow root: count it as the host, as controls() does.
    for (let root = target.getRootNode(); root instanceof ShadowRoot; root = target.getRootNode()) target = root.host;
    const el = controlOf(target);
    const own = norm(nameOf(el));
    const item = isUi(own) ? null : listItemOf(el);
    // The row's own class names it: Ionic adds its classes ("md", "hydrated") in front once the row is drawn again.
    const classes = rowClass(item || el).split(' ');
    const rowName = classes.find((c) => /^mob-/.test(c)) || String((item || el).className).split(' ')[0];
    const name = item ? '[ligne de liste .' + rowName + '] ' + kindOf(el) : own;
    return { key: layerOf(el) + ' | ' + kindOf(el) + ' | ' + name, layer: layerOf(el), kind: kindOf(el), name, disabled: isDisabled(el) };
  };
  // A toggle: a checkbox, a radio, a switch, or a button that shows a pressed state.
  // (A radio is left out: clicking it again does not undo it, so it needs a step like any choice.)
  const isToggle = (el) => el.matches('input[type=checkbox], [role=switch], [role=checkbox], [aria-pressed], ion-toggle, ion-checkbox');
  const controls = (anywhere = false) => {
    const found = new Map();
    const add = (el) => {
      if (!shown(el, anywhere) || el.matches('canvas, label')) return;
      const k = keyOf(el);
      if (!found.has(k.key)) found.set(k.key, k);
    };
    document.querySelectorAll(CLICKABLE).forEach(add);
    // Clickable things that are not marked as controls (a card, a row, a name): their pointer cursor shows it.
    for (const el of document.querySelectorAll('body *')) {
      if (el.matches(CLICKABLE) || el.closest(CLICKABLE) || el.querySelector(CLICKABLE)) continue;
      const s = getComputedStyle(el);
      if (s.cursor !== 'pointer' || (el.parentElement && getComputedStyle(el.parentElement).cursor === 'pointer')) continue;
      add(el);
    }
    return [...found.values()];
  };
  // The screen as the toggle sweep compares it: each control by its key without counts ("Équipements (2)" and
  // "Équipements" are one control, a label that only shows a count is no change), whether it is greyed out, and
  // whether it is a window's confirm button or a menu's own action button ("✕ Effacer" of a filter menu): its greying
  // is a condition of the form or the menu, not a state.
  const base = (key) => key.replace(/\\s*\\([^)]*#[^)]*\\)/g, '').replace(/\\s+#.*$/, '').trim();
  const isMenuAction = (el) => el.matches('button:not([aria-pressed])') && Boolean(el.closest('.dropdown-panel'));
  const signature = () =>
    controls(true).map((c) => {
      const el = [...document.querySelectorAll(CLICKABLE)].find((e) => keyOf(e).key === c.key);
      const confirm = Boolean(
        el &&
          (el.closest('.modal-footer, .dialog-buttons') ||
            el.matches('.btn-confirm, .btn-danger, .btn-action') ||
            isMenuAction(el)),
      );
      return { key: base(c.key), disabled: c.disabled, confirm };
    });
  // The visible, enabled toggles not in a list row, by key (the first element of each key).
  const toggles = () => {
    const out = new Map();
    for (const el of document.querySelectorAll(CLICKABLE)) {
      if (!isToggle(el) || !shown(el) || isDisabled(el)) continue;
      const k = keyOf(el);
      if (!k.name.startsWith('[ligne de liste') && !out.has(k.key)) out.set(k.key, el);
    }
    return out;
  };
  const clickToggle = (key) => {
    const el = toggles().get(key);
    if (!el) return false;
    el.click();
    return true;
  };
  // The visible, enabled buttons that close a window or a panel (✕, Annuler, Fermer), by key; only those on top (not
  // under another window), as a user could press them.
  const CLOSE = /^(✕|×|Annuler|Fermer)$/;
  const onTop = (el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return Boolean(hit && (hit === el || el.contains(hit)));
  };
  const closers = () => {
    const out = new Map();
    for (const el of document.querySelectorAll('button, [role=button]')) {
      if (!shown(el) || isDisabled(el) || !onTop(el)) continue;
      // A "×" that removes a chip or a line is not a close button.
      if (el.closest('.tag-chip') || /remove|delete|clear/i.test(String(el.className))) continue;
      const k = keyOf(el);
      if (CLOSE.test(k.name) && !out.has(k.key)) out.set(k.key, el);
    }
    return out;
  };
  const clickCloser = (key) => {
    const el = closers().get(key);
    if (!el) return false;
    el.click();
    return true;
  };
  window.__journeys = {
    controls,
    keyOf,
    signature,
    base,
    toggleKeys: () => [...toggles().keys()],
    clickToggle,
    closerKeys: () => [...closers().keys()],
    clickCloser,
  };
})();`;

/**
 * What a toggle changed, between two signatures of the screen (window.__journeys.signature()), the toggle itself left
 * out. `kind`:
 *   'state'      other controls appeared, disappeared, or were greyed out or made active (not a confirm button nor a
 *                menu's own action button): the toggle opens a state of its own, to add to the map;
 *   'condition'  only a window's confirm button ("Supprimer" once a box is ticked) or a menu's own action button
 *                ("✕ Effacer" once a filter is ticked) turned active or greyed: a condition to write in the state's
 *                "when" and on its board; the toggle is covered;
 *   'none'       nothing but labels (counts) changed: the toggle is covered.
 */
export function classifyToggleChange(before, after, ownBase) {
  const index = (list) => new Map(list.filter((c) => c.key !== ownBase).map((c) => [c.key, c]));
  const b = index(before);
  const a = index(after);
  const shown = [...a.keys()].filter((k) => !b.has(k));
  const gone = [...b.keys()].filter((k) => !a.has(k));
  const toggled = [...a.keys()].filter((k) => b.has(k) && b.get(k).disabled !== a.get(k).disabled);
  const describe = (k) => `${k} ${a.get(k).disabled ? 'grisé' : 'actif'}`;
  const greyed = toggled.filter((k) => !a.get(k).confirm).map(describe);
  const conditions = toggled.filter((k) => a.get(k).confirm).map(describe);
  const kind =
    shown.length || gone.length || greyed.length
      ? 'state'
      : conditions.length
        ? 'condition'
        : 'none';
  return { kind, shown, gone, greyed, conditions };
}

/**
 * Clicks each toggle of the reached state once (checkboxes, switches, pressed buttons) and clicks it again to undo it,
 * comparing the controls on screen before and after (classifyToggleChange). The sweep stops when undoing a toggle does
 * not bring the screen back (the next toggles would be tried on another screen).
 */
export async function sweepToggles(page, coverage, stateId, { settle = 300 } = {}) {
  const read = () => page.evaluate(() => window.__journeys.signature());
  const same = (x, y) =>
    JSON.stringify(x.map((c) => `${c.key}|${c.disabled}`).sort()) ===
    JSON.stringify(y.map((c) => `${c.key}|${c.disabled}`).sort());
  const before = await read();
  const keys = await page.evaluate(() => window.__journeys.toggleKeys());
  for (const key of keys) {
    if (coverage.isSwept(key)) continue;
    if (!(await page.evaluate((k) => window.__journeys.clickToggle(k), key))) continue;
    await page.waitForTimeout(settle);
    const after = await read();
    await page.evaluate((k) => window.__journeys.clickToggle(k), key);
    await page.waitForTimeout(settle);
    const restored = await read();
    const ownBase = await page.evaluate((k) => window.__journeys.base(k), key);
    coverage.swept(key, stateId, classifyToggleChange(before, after, ownBase));
    if (!same(restored, before)) break;
  }
}

/**
 * Clicks one close button of the reached state not tried yet in the run (✕, Annuler, Fermer, on top) and checks with
 * `back()` that the screen it came from is shown again (its parent state's expectation). Run last on the page.
 */
export async function sweepClose(page, coverage, stateId, back) {
  const keys = await page.evaluate(() => window.__journeys.closerKeys());
  const key = keys.find((k) => !coverage.isClosed(k));
  if (!key || !(await page.evaluate((k) => window.__journeys.clickCloser(k), key))) return;
  try {
    await back();
    // The parent's check may also pass under a window that stayed open: the button itself must be gone.
    await page.waitForFunction((k) => !window.__journeys.closerKeys().includes(k), key, {
      timeout: 3_000,
    });
    coverage.closed(key, stateId, null);
  } catch (err) {
    coverage.closed(key, stateId, err.message.split('\n')[0]);
  }
}

// Controls covered once their window is mapped (the user's rule, 2026-12-01): fields (typing in them opens no new
// screen; one that does gets its state by hand) and the zoom buttons of a picture (one state shows them zoomed).
const FIELD_KINDS =
  /^(input (text|number|date|time|datetime-local|password|search|color|range|email|url|tel)|select|textarea|combobox|spinbutton|slider|searchbox|textbox|ion-range)$/;
const ZOOM_NAMES = /^(Zoomer|Dézoomer|Ajuster l'image à la vue|Taille réelle.*)$/;
export const coveredByRule = (c) => FIELD_KINDS.test(c.kind) || ZOOM_NAMES.test(c.name);

/** Gathers, over a run, the controls seen in each state and the ones the steps used or the sweep tried. */
export function createControlCoverage() {
  const seen = new Map(); // key → { layer, kind, name, states: Set }
  const used = new Set();
  const sweep = new Map(); // key → { state, shown, gone }
  const closes = new Map(); // key → { state, failure }
  return {
    use(key) {
      if (key) used.add(key);
    },
    isSwept: (key) => sweep.has(key),
    swept(key, state, change) {
      sweep.set(key, { state, ...change });
    },
    isClosed: (key) => closes.has(key),
    /** A close button tried in `state`: `failure` null when it led back to the screen it came from. */
    closed(key, state, failure) {
      closes.set(key, { state, failure });
    },
    see(stateId, controls) {
      for (const c of controls) {
        if (!seen.has(c.key)) seen.set(c.key, { ...c, states: new Set() });
        seen.get(c.key).states.add(stateId);
      }
    },
    /** Each control once, under the state nearest the app's start where it shows (`depth(id)` = number of steps). */
    summary(depth) {
      const controls = [...seen.entries()].map(([key, c]) => {
        const home = [...c.states].sort((a, b) => depth(a) - depth(b) || a.localeCompare(b))[0];
        const tried = sweep.get(key);
        // A toggle that changes other controls is not covered by the sweep: it needs a state of its own. One that only
        // turns a confirm button on or off is covered, with that condition to note.
        const changes = tried?.kind === 'state' ? tried : null;
        // A close button is covered once it led back to the screen it came from; one that did not is listed with why.
        const close = closes.get(key);
        return {
          key,
          layer: c.layer,
          kind: c.kind,
          name: c.name,
          used:
            used.has(key) ||
            Boolean(tried && !changes) ||
            coveredByRule(c) ||
            Boolean(close && !close.failure),
          closeFailure: close?.failure ? `${close.state} : ${close.failure}` : null,
          changes,
          conditions: tried?.kind === 'condition' ? tried.conditions : [],
          home,
          states: c.states.size,
        };
      });
      return { total: controls.length, used: controls.filter((c) => c.used).length, controls };
    },
  };
}

// ── Code ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Merges Chrome's precise coverage (page.coverage.stopJSCoverage()) of the app's own scripts over a run: for each
 * script, which characters ran in at least one page. A block that did not run inside a function that did is painted
 * as not run, as V8 nests them.
 */
export function createCodeCoverage(origins) {
  const scripts = new Map(); // url → { source, covered: Uint8Array }
  return {
    add(entries) {
      for (const entry of entries) {
        if (
          !origins.some((o) => entry.url.startsWith(o)) ||
          !entry.url.endsWith('.js') ||
          !entry.source
        )
          continue;
        // By the script's file name: each scenario's server has its own port, and they all serve the same build.
        const name = path.basename(new URL(entry.url).pathname);
        if (!scripts.has(name))
          scripts.set(name, {
            source: entry.source,
            covered: new Uint8Array(entry.source.length),
          });
        const ranges = entry.functions.flatMap((f) => f.ranges);
        // Outer ranges first, so that the blocks inside them paint over.
        ranges.sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
        const paint = new Uint8Array(entry.source.length);
        for (const r of ranges) paint.fill(r.count > 0 ? 1 : 0, r.startOffset, r.endOffset);
        const covered = scripts.get(name).covered;
        for (let i = 0; i < paint.length; i++) if (paint[i]) covered[i] = 1;
      }
    },
    scripts,
  };
}

/**
 * The lines of the repository's own source files that never ran: from the merged coverage and the source maps of the
 * built scripts in `distDir` (built with `--sourcemap hidden`). A script never loaded counts as never run.
 * Returns [{ file, lines, notRun: [[from, to], …] }] sorted by the number of lines not run.
 */
export async function codeNotRun(code, distDir, repo) {
  const { TraceMap, eachMapping } = await import('@jridgewell/trace-mapping');
  const assets = path.join(distDir, 'assets');
  const byUrlName = code.scripts;
  const files = new Map(); // repo-relative file → Map(line → covered?)
  for (const name of fs.readdirSync(assets).filter((f) => f.endsWith('.js'))) {
    const mapFile = path.join(assets, `${name}.map`);
    if (!fs.existsSync(mapFile)) continue;
    const source = fs.readFileSync(path.join(assets, name), 'utf8');
    const covered = byUrlName.get(name)?.covered ?? new Uint8Array(0);
    const lineStarts = [0];
    for (let i = 0; i < source.length; i++) if (source.charCodeAt(i) === 10) lineStarts.push(i + 1);
    const map = new TraceMap(fs.readFileSync(mapFile, 'utf8'), mapFile);
    eachMapping(map, (m) => {
      if (!m.source || m.originalLine == null) return;
      const resolved = m.source.startsWith('file:')
        ? new URL(m.source).pathname.replace(/^\/([A-Za-z]:)/, '$1')
        : path.resolve(assets, m.source);
      const file = path.relative(repo, resolved).replace(/\\/g, '/');
      if (!/^(src|packages)\//.test(file) || file.includes('node_modules')) return;
      const offset = lineStarts[m.generatedLine - 1] + m.generatedColumn;
      if (!files.has(file)) files.set(file, new Map());
      const lines = files.get(file);
      if (covered[offset]) lines.set(m.originalLine, true);
      else if (!lines.has(m.originalLine)) lines.set(m.originalLine, false);
    });
  }
  const result = [];
  for (const [file, lines] of files) {
    const notRunLines = [...lines.entries()]
      .filter(([, c]) => !c)
      .map(([l]) => l)
      .sort((a, b) => a - b);
    const notRun = [];
    for (const l of notRunLines) {
      const last = notRun.at(-1);
      if (last && l <= last[1] + 1) last[1] = l;
      else notRun.push([l, l]);
    }
    result.push({ file, lines: lines.size, ran: lines.size - notRunLines.length, notRun });
  }
  return result.sort((a, b) => b.lines - b.ran - (a.lines - a.ran));
}
