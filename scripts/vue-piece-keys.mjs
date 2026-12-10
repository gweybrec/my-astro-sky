// A rule of the Vue template compiler (`template.compilerOptions.nodeTransforms` of @vitejs/plugin-vue): every element
// or component whose text or label is a translation, `{{ t('targets.sort.title') }}` or `:title="t(dir.label)"`, gets
// the key it translates as a `data-key` attribute when the app is built: written out when the template writes the key,
// bound to the same expression when a variable or a condition gives it. The design system's marks (`data-piece-id`,
// apps/mobile/src/piece.ts) take their id from it, so a piece is named by its key, never by its text, and no page writes
// a key twice.
import { createSimpleExpression, processExpression } from '@vue/compiler-core';
import MagicString from 'magic-string';

const ELEMENT = 1; // NodeTypes.ELEMENT
const ATTRIBUTE = 6; // NodeTypes.ATTRIBUTE
const DIRECTIVE = 7; // NodeTypes.DIRECTIVE
const INTERPOLATION = 5; // NodeTypes.INTERPOLATION
const TEXT = 2; // NodeTypes.TEXT

// The props that name a piece, the first that holds a translation wins; then its own text.
const NAMING_PROPS = ['label', 'title', 'text', 'aria-label', 'ariaLabel', 'placeholder'];

const LITERAL = /^(['"])([\w.-]+)\1$/;

/**
 * The key an expression of the template translates: the `t(…)` call it starts with, else its only one
 * (`aria(t('mobile.targets.fieldGear'), name)`). `{ literal: 'a.b' }` for `t('a.b', { … })`, `{ expression: 'dir.label' }`
 * for `t(dir.label)`; none when the expression holds several calls and starts with none. The template's own source is
 * read: the compiler rewrites it (`_ctx.t(…)`) before this rule runs.
 */
export function keyOfExpression(source) {
  if (!source) return undefined;
  const calls = [...source.matchAll(/(^|[^\w.$])t\(/g)].map((m) => m.index + m[0].length);
  const starts = /^\s*t\(/.exec(source);
  const open = starts ? starts[0].length : calls.length === 1 ? calls[0] : -1;
  if (open < 0) return undefined;
  const { close, first } = scanCall(source, open);
  if (close < 0) return undefined;
  const argument = source.slice(open, first).trim();
  if (!argument) return undefined;
  const literal = LITERAL.exec(argument);
  // A format (`mobile.format.labelValue`: "{label} : {value}") names nothing: the translation it is given as its
  // label does, else the only one it is given.
  if (literal && /(^|\.)format\./.test(literal[2])) {
    const params = source.slice(first, close);
    const label = /\blabel\s*:\s*(t\()/.exec(params);
    if (label) return keyOfExpression(params.slice(label.index + label[0].length - 2));
    const inner = calls.filter((at) => at > first && at < close);
    if (inner.length === 1) return keyOfExpression(source.slice(inner[0] - 2, close));
  }
  if (literal) return { literal: literal[2] };
  // A call inside a larger expression may run only under a condition (`picker ? t(PICKERS[picker].title) : ''`): its
  // argument, read on its own, may then throw.
  return starts ? { expression: argument } : { expression: argument, guarded: true };
}

function keyOfNode(node) {
  for (const name of NAMING_PROPS)
    for (const prop of node.props) {
      if (prop.type !== DIRECTIVE || prop.name !== 'bind') continue;
      if (prop.arg?.content !== name || !prop.arg.isStatic) continue;
      const key = keyOfExpression(prop.exp?.loc?.source);
      if (key) return key;
    }
  // A sentence shown with its own markup (`v-html="t('observatory.skyNote', …)"`).
  for (const prop of node.props)
    if (prop.type === DIRECTIVE && prop.name === 'html') {
      const key = keyOfExpression(prop.exp?.loc?.source);
      if (key) return key;
    }
  for (const child of node.children ?? []) {
    if (child.type !== INTERPOLATION) continue;
    const key = keyOfExpression(child.content?.loc?.source);
    if (key) return key;
  }
  return undefined;
}

// Where a call's arguments end: the index of its closing parenthesis (`open` just after its opening one), and of the
// end of its first argument; -1 when the source ends first.
function scanCall(source, open) {
  let depth = 0;
  let quote = null;
  let first = -1;
  for (let i = open; i < source.length; i++) {
    const c = source[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
    } else if (c === "'" || c === '"' || c === '`') quote = c;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if ((c === ')' || c === ']' || c === '}') && depth) depth--;
    else if (c === ',' && !depth && first < 0) first = i;
    else if (c === ')' && !depth) return { close: i, first: first < 0 ? i : first };
  }
  return { close: -1, first: -1 };
}

/**
 * The same for code: after `label: t(X…)` in an object, the build adds `labelKey: X` (and `titleKey` after `title`,
 * `confirmLabelKey` after `confirmLabel`…), so a component that receives labels translated in code (`PhoneFacts`, the
 * confirmation dialog) can name each piece by its key. Only a property whose value is the call alone (followed by `,`
 * or `}`) is touched. Returns the changed code, or null when nothing changed.
 */
export function addLabelKeys(code) {
  const out = new MagicString(code);
  let changed = false;
  for (const m of code.matchAll(/\b(label|title|[a-z]\w*Label)\s*:\s*t\(/g)) {
    const open = m.index + m[0].length;
    const { close, first } = scanCall(code, open);
    if (close < 0) continue;
    const after = /^\s*([,}])/.exec(code.slice(close + 1));
    if (!after) continue;
    const argument = code.slice(open, first).trim();
    if (!argument) continue;
    out.appendLeft(close + 1, `, ${m[1]}Key: ${argument}`);
    changed = true;
  }
  return changed ? out : null;
}

/** The Vite plugin that runs `addLabelKeys` on the app's own code (`.ts` files and `.vue` files before they compile). */
export function pieceKeysInCode() {
  return {
    name: 'piece-keys-in-code',
    enforce: 'pre',
    transform(code, id) {
      if (id.includes('?') || id.includes('node_modules') || !/\.(ts|vue)$/.test(id)) return null;
      const out = addLabelKeys(code);
      return out
        ? { code: out.toString(), map: out.generateMap({ hires: true, source: id }) }
        : null;
    },
  };
}

// Adds the attribute `name` holding the key: written out, or bound to the expression that gives it.
function addKey(node, context, name, key) {
  if (key.literal) {
    node.props.push({
      type: ATTRIBUTE,
      name,
      nameLoc: node.loc,
      value: { type: TEXT, content: key.literal, loc: node.loc },
      loc: node.loc,
    });
    return;
  }
  // The compiler has already prepared this element's expressions: this one is prepared the same way (`_ctx.`, the
  // names of a `v-for` left alone).
  // A guarded key is read where the page may not be able to read it: no key then, never an error that stops the page.
  const source = key.guarded
    ? `(() => { try { return (${key.expression}); } catch { return undefined; } })()`
    : key.expression;
  let exp = createSimpleExpression(source, false, node.loc);
  if (context.prefixIdentifiers) exp = processExpression(exp, context);
  node.props.push({
    type: DIRECTIVE,
    name: 'bind',
    rawName: `:${name}`,
    arg: createSimpleExpression(name, true, node.loc),
    exp,
    modifiers: [],
    loc: node.loc,
  });
}

const kebab = (name) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * The compiler rule: adds `data-key` to an element named by a translation (one it does not already carry), and
 * `data-<prop>-key` for each other label or text it is given translated (`:button-label="t('a.b')"` →
 * `data-button-label-key`, `:empty-text` → `data-empty-text-key`),
 * which the component hands to the piece that shows that label (PhoneEmptyState's button).
 */
export function pieceKeys(node, context) {
  if (node.type !== ELEMENT) return;
  const carries = (name) =>
    node.props.some(
      (p) =>
        (p.type === ATTRIBUTE && p.name === name) ||
        (p.type === DIRECTIVE && p.name === 'bind' && p.arg?.content === name),
    );
  const labels = [];
  for (const prop of node.props) {
    if (prop.type !== DIRECTIVE || prop.name !== 'bind' || !prop.arg?.isStatic) continue;
    const name = kebab(prop.arg.content);
    if (!/.-(label|text)$/.test(name) || name === 'aria-label') continue;
    const key = keyOfExpression(prop.exp?.loc?.source);
    if (key) labels.push([`data-${name}-key`, key]);
  }
  for (const [name, key] of labels) if (!carries(name)) addKey(node, context, name, key);
  if (carries('data-key')) return;
  const key = keyOfNode(node);
  if (key) addKey(node, context, 'data-key', key);
}
