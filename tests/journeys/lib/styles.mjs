// The style rules of an app, and which of them a screen can show: a rule is shown where every class, id and tag of its
// selector is written in the files drawing the screen. The text of the rules is read, never a browser.
// A variable (`--a`) or an animation is shown where a rule or a file using it is. Not told: a rule whose names no file
// writes (a class set by Ionic alone).

/** Removes the comments of a style text. */
const noComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');

/** Splits on `by` outside parentheses, brackets and quotes. */
function splitOutside(text, by) {
  const out = [];
  let at = '';
  let depth = 0;
  let quote = '';
  for (const c of text) {
    if (quote) quote = c === quote ? '' : quote;
    else if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    if (c === by && !depth && !quote) {
      out.push(at);
      at = '';
    } else at += c;
  }
  out.push(at);
  return out.map((s) => s.trim()).filter(Boolean);
}

/** The end of the parenthesis opened at `from`. */
function closing(text, from) {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && !--depth) return i;
  }
  return text.length;
}

/** A selector list as single selectors: `a, b` and `:is(a, b) c` are two each. */
export function selectorsOf(list) {
  return splitOutside(list, ',').flatMap((selector) => {
    const m = /:(?:is|where)\(/.exec(selector);
    if (!m) return [selector];
    const open = m.index + m[0].length - 1;
    const end = closing(selector, open);
    return selectorsOf(selector.slice(open + 1, end)).flatMap((one) =>
      selectorsOf(selector.slice(0, m.index) + one + selector.slice(end + 1)),
    );
  });
}

/** What a selector names: its classes, ids and attributes as words, its tags as `<tag`. What it excludes is left out. */
export function namesOf(selector) {
  let s = selector;
  for (let m; (m = /:(?:not|nth-[\w-]+|part|slotted|lang|dir)\(/.exec(s));)
    s = s.slice(0, m.index) + s.slice(closing(s, m.index + m[0].length - 1) + 1);
  s = s.replace(/::?(?!has\()[\w-]+/g, '');
  const names = new Set();
  s = s.replace(/\[\s*([\w-]+)[^\]]*\]/g, (_, name) => (names.add(name), ''));
  s = s.replace(/[.#]((?:\\.|[\w-])+)/g, (_, name) => (names.add(name.replace(/\\/g, '')), ''));
  for (const [tag] of s.matchAll(/[a-z][\w-]*/gi)) if (tag !== 'has') names.add(`<${tag}`);
  return [...names];
}

/** The whole page: a rule on it is on every screen, and its variables are for all. */
const isRoot = (selector) =>
  /^(?:(?::root|html|body)(?:\[[^\]]*\]|[.:][\w-]+)*|\[data-theme[^\]]*\]|\*(?:::?[\w-]+)?)$/.test(
    selector,
  );

/**
 * The rules of a style text, one per single selector: { key, at, selector, body: [[property, value]], root, names,
 * way ('landscape', 'portrait' or null), pressed }. `at`: the `@media`… it is in.
 */
export function rulesOf(text) {
  const out = [];
  const read = (chunk, at, parent) => {
    const body = [];
    let start = 0;
    let quote = '';
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i];
      if (quote) {
        if (c === quote) quote = '';
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '(') i = closing(chunk, i);
      else if (c === ';') {
        statement(chunk.slice(start, i), body, at, parent);
        start = i + 1;
      } else if (c === '{') {
        let depth = 1;
        let end = i + 1;
        for (; end < chunk.length && depth; end++)
          if (chunk[end] === '{') depth++;
          else if (chunk[end] === '}') depth--;
        const head = chunk.slice(start, i).trim().replace(/\s+/g, ' ');
        const inner = chunk.slice(i + 1, end - 1);
        if (/^@(?:font-face|page|property)/.test(head)) add(at, head, read(inner, at, head), true);
        else if (/^@(?:-webkit-)?keyframes/.test(head))
          add(at, head, [['', inner.trim().replace(/\s+/g, ' ')]]);
        else if (head.startsWith('@')) {
          const own = read(inner, [...at, head], parent);
          if (parent && own.length) add([...at, head], parent, own);
        } else {
          const full = !parent
            ? head
            : head.includes('&')
              ? head.replaceAll('&', `:is(${parent})`)
              : `:is(${parent}) ${head}`;
          const own = read(inner, at, full);
          if (own.length) add(at, full, own);
        }
        i = end - 1;
        start = end;
      }
    }
    statement(chunk.slice(start), body, at, parent);
    return body;
  };
  const statement = (text, body, at, parent) => {
    const s = text.trim().replace(/\s+/g, ' ');
    if (!s) return;
    const colon = s.indexOf(':');
    if (parent && colon > 0) body.push([s.slice(0, colon).trim(), s.slice(colon + 1).trim()]);
    else if (s.startsWith('@')) add(at, s, [], true);
  };
  const add = (at, head, body, everywhere = false) => {
    for (const selector of head.startsWith('@') ? [head] : selectorsOf(head)) {
      const rule = { key: [...at, selector].join(' '), at, selector, body };
      rule.root = everywhere || isRoot(selector);
      rule.animation = /^@(?:-webkit-)?keyframes\s+([\w-]+)/.exec(selector)?.[1] ?? null;
      rule.names = rule.root || rule.animation ? [] : namesOf(selector);
      rule.way = /orientation:\s*(landscape|portrait)/.exec(at.join(' '))?.[1] ?? null;
      rule.pressed = /:(?:hover|active|focus-visible)\b|\.ion-(?:focused|activated)\b/.test(
        selector.replace(/:not\([^)]*\)/g, ''),
      );
      out.push(rule);
    }
  };
  read(noComments(text), [], null);
  return out;
}

/**
 * The classes UnoCSS is told to make (`shortcuts: { 'btn': '…' }`), as style rules; the rest of its configuration (its
 * colours, its sizes) is one rule on the whole page.
 */
export function unoRules(text) {
  const bare = text.replace(/^\s*\/\/.*$/gm, '');
  const start = bare.search(/^ {2}shortcuts: \{$/m);
  const end = start < 0 ? -1 : start + bare.slice(start).search(/^ {2}\},?$/m);
  const value = (s) => s.replace(/[{};"'\s]+/g, ' ').trim();
  const rest = value(end < 0 ? bare : bare.slice(0, start) + bare.slice(end));
  const out = [`:root{uno:${rest}}`];
  if (end > 0)
    for (const m of bare
      .slice(start, end)
      .matchAll(/^ {4}['"]?([\w-]+)['"]?:([\s\S]*?)(?=^ {4}['"]?[\w-]+['"]?:|$(?![\s\S]))/gm))
      out.push(`.${m[1]}{uno:${value(m[2])}}`);
  return out.join('\n');
}

/** The style text of a source: a stylesheet's, or a component's `<style>` blocks, each `scoped` or not. */
export function stylesIn(file, text) {
  if (/(^|\/)uno\.config\.ts$/.test(file))
    return text ? [{ text: unoRules(text), scoped: false }] : [];
  if (file.endsWith('.css')) return [{ text, scoped: false }];
  if (!file.endsWith('.vue')) return [];
  return [...text.matchAll(/<style([^>]*)>([\s\S]*?)<\/style>/g)].map((m) => ({
    text: m[2],
    scoped: /\bscoped\b/.test(m[1]),
  }));
}

/** A source without its style blocks. */
export const withoutStyles = (text) => text.replace(/<style[^>]*>[\s\S]*?<\/style>/g, '');

const kebab = (s) => s.replace(/([a-z\d])([A-Z])/g, '$1-$2').toLowerCase();

/** The names a source writes: its words, the tags it draws (`<tag`), and the starts it completes (`mob-tag--${kind}`). */
export function namesIn(source) {
  const words = new Set(source.match(/-{0,2}[A-Za-z_][\w-]*/g) ?? []);
  for (const [, tag] of source.matchAll(/<([A-Za-z][\w-]*)/g)) words.add(`<${kebab(tag)}`);
  for (const [, tag] of source.matchAll(/createElement(?:NS)?\([^)]*['"]([\w-]+)['"]\s*\)/g))
    words.add(`<${tag}`);
  // Ionic's dialogs and messages, opened by code: alertController draws an <ion-alert>.
  for (const [, name] of source.matchAll(/\b([a-z]\w*)Controller\b/g))
    words.add(`<ion-${kebab(name)}`);
  const starts = new Set();
  for (const [, start] of source.matchAll(/([A-Za-z][\w-]*-)(?:\$\{|['"]\s*\+)/g))
    if (start.length > 3) starts.add(start);
  return { words, starts: [...starts] };
}

const mentions = (text, name) => new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(text);

/**
 * The style rules of an app's sources. `read(f)`: a file's text; `code(f)`: the text whose names count for it (both
 * versions of a changed file). Returns:
 *   shown(files, way, on)  the rules a screen drawn by `files` (a Set) and held `way` can show: Map(name → text). A
 *                      variable is named by itself; a rule on the whole page is always shown, and so is one nobody can
 *                      place. `on(name)`: whether the screen is known to be drawn with that name (null: not known);
 *   untold             the names of those nobody can place;
 *   rules              every rule, with its file.
 */
export function createStyles({ files, read, code = read }) {
  const rules = [];
  const names = new Map();
  for (const f of files) {
    if (/\.(vue|ts|js|mjs)$/.test(f) && !/uno\.config\.ts$/.test(f))
      names.set(f, namesIn(withoutStyles(code(f) ?? '')));
    for (const { text, scoped } of stylesIn(f, read(f) ?? ''))
      for (const rule of rulesOf(text)) rules.push({ ...rule, file: f, scoped });
  }
  const label = (rule) => `${rule.key} (${rule.file.split('/').at(-1)})`;
  const writes = (of, name) =>
    of.words.has(name) || (name[0] !== '<' && of.starts.some((s) => name.startsWith(s)));
  // The names some file writes; the others (a class Ionic sets) say nothing.
  const known = new Map();
  for (const rule of rules)
    for (const name of rule.names)
      if (!known.has(name))
        known.set(
          name,
          [...names.keys()].filter((f) => writes(names.get(f), name)),
        );
  for (const rule of rules) {
    rule.label = label(rule);
    rule.needs = rule.names.filter((n) => known.get(n).length);
    rule.untold = !rule.root && !rule.animation && !rule.scoped && !rule.needs.length;
  }
  const untold = new Set(rules.filter((r) => r.untold).map((r) => r.label));
  const shown = (drawing, way = null, on = () => null) => {
    const has = new Map();
    const draws = (name) => {
      if (!has.has(name)) has.set(name, on(name) ?? known.get(name).some((f) => drawing.has(f)));
      return has.get(name);
    };
    const out = new Map();
    const add = (name, text) => out.set(name, out.has(name) ? `${out.get(name)}\n${text}` : text);
    const used = new Set();
    const uses = (text) => {
      for (const [v] of text.matchAll(/--[\w-]+/g)) used.add(v);
    };
    const bodies = [];
    const held = (rule) => !rule.way || !way || rule.way === way;
    for (const rule of rules) {
      if (rule.animation || !held(rule)) continue;
      if (rule.scoped ? !drawing.has(rule.file) : !rule.needs.every(draws)) continue;
      // The whole page's variables: only those used, below.
      const body = rule.body.filter(([p]) => !(rule.root && p.startsWith('--')));
      if (!body.length && rule.body.length) continue;
      const text = body.map(([p, v]) => `${p}:${v}`).join(';');
      add(rule.label, text);
      bodies.push(text);
      uses(text);
    }
    for (const f of drawing)
      for (const word of names.get(f)?.words ?? []) if (word.startsWith('--')) used.add(word);
    const variables = new Map();
    for (const rule of rules)
      if (rule.root && held(rule))
        for (const [p, v] of rule.body)
          if (p.startsWith('--')) variables.set(p, [...(variables.get(p) ?? []), [rule, v]]);
    // Ionic's own components use its variables, on every screen.
    for (const p of variables.keys()) if (p.startsWith('--ion-')) used.add(p);
    // One variable may be made from another: a Set goes on over what is added to it.
    for (const p of used)
      for (const [rule, v] of variables.get(p) ?? []) {
        add(`${p} (${rule.file.split('/').at(-1)})`, `${rule.key}:${v}`);
        uses(v);
      }
    for (const rule of rules)
      if (rule.animation && bodies.some((b) => mentions(b, rule.animation)))
        add(
          rule.label,
          rule.body.map(([, v]) => v),
        );
    return out;
  };
  return { rules, untold, shown };
}

/** The names that differ between two answers of `shown`, or two lists of rules by name. */
export const differing = (a, b) =>
  [...new Set([...a.keys(), ...b.keys()])].filter((k) => String(a.get(k)) !== String(b.get(k)));

/** Every rule and whole-page variable of `rules`, by name: Map(name → { text, pressed, key }). */
export function byName(rules) {
  const out = new Map();
  const add = (name, text, rule) => {
    const at = out.get(name);
    out.set(name, {
      text: at ? `${at.text}\n${text}` : text,
      pressed: rule.pressed,
      file: rule.file,
    });
  };
  for (const rule of rules) {
    const own = rule.body.filter(([p]) => !(rule.root && p.startsWith('--')));
    for (const [p, v] of rule.body)
      if (!own.some((o) => o[0] === p && o[1] === v))
        add(`${p} (${rule.file.split('/').at(-1)})`, `${rule.key}:${v}`, rule);
    if (own.length || !rule.body.length)
      add(rule.label, own.map(([p, v]) => `${p}:${v}`).join(';'), rule);
  }
  return out;
}

/** Whether the rules two versions share come in another order, which can change which one wins. */
export function reordered(before, after) {
  const keys = (rules) => [...new Set(rules.map((r) => r.key))];
  const [a, b] = [keys(before), keys(after)];
  const [inA, inB] = [new Set(a), new Set(b)];
  const left = a.filter((k) => inB.has(k));
  const right = b.filter((k) => inA.has(k));
  return left.some((k, i) => k !== right[i]);
}
