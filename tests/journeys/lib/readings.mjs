// What the last comparison read of each screen and of its board, kept in `.boards/<canvas>/readings/` (git-ignored), and
// what each was read from: the UI files its code uses, its texts, its steps, its test data, its board's files, the code
// that reads a screen. A screen is opened again only when one of those changed; its kept reading is compared again when
// only a comparison rule did. A change of the page under a sheet does not open the sheet again: its kept reading is then
// compared without that page, which is read as a screen of its own. A part used by more screens than a run opens (a row, the theme) is looked at on a sample.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { APPS, codeFilesOf, importsOf, isUiFile, ownFilesOf } from './affected.mjs';

/** How many screens one run opens at most. */
export const MOST = 20;
/** On how many screens a part used by more than a run opens is looked at. */
export const SAMPLE = 10;

const hash = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);

// Marks name a piece and draw nothing.
const MARKS =
  /\s(?::?data-(?:piece|key|record|value)|v-piece(?:\.[\w.]+)?)(?:=(?:"[^"]*"|'[^']*'))?(?=[\s/>])/g;

/** A source's text without its comments and layout: the same text, the same screen. With `marks: false`, without its marks. */
export function drawnBy(text, { marks = true } = {}) {
  let out = text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^\s*\/\*[\s\S]*?\*\/\s*$/gm, '')
    .replace(/^\s*\/\/.*$/gm, '');
  if (!marks) out = out.replace(MARKS, '');
  // A line break between two elements draws nothing, a space does.
  return out
    .replace(/>[^\S\n]*\n\s*</g, '><')

    .replace(/\s+/g, ' ')
    .replace(/ (?=\/?>)/g, '')
    .trim();
}

/** The texts of a language file by their whole key (`observatory.skyNote`). */
export function flatTexts(value, at = '', out = new Map()) {
  for (const [k, v] of Object.entries(value ?? {}))
    if (v && typeof v === 'object') flatTexts(v, `${at}${k}.`, out);
    else out.set(`${at}${k}`, String(v));
  return out;
}

/** The keys of `texts` a source names, whole (`'plans.empty'`) or by their start (`plans.kind.${k}`, `'plans.kind.' + k`). */
export function keysNamed(source, texts) {
  const out = new Set();
  for (const [, key] of source.matchAll(/['"`]((?:[\w-]+\.)+[\w-]*)(?=['"`]|\$\{)/g))
    if (texts.has(key)) out.add(key);
    else for (const k of texts.keys()) if (k.startsWith(key)) out.add(k);
  return out;
}

/** The files `roots` use, themselves included, followed from each file to those it uses (`usesOf(file)`). */
export function usedBy(roots, usesOf) {
  const seen = new Set(roots);
  const todo = [...seen];
  while (todo.length)
    for (const f of usesOf(todo.pop()) ?? [])
      if (!seen.has(f)) {
        seen.add(f);
        todo.push(f);
      }
  return seen;
}

/** What a step, a storage entry or a function of it says, as text. */
const said = (value) =>
  JSON.stringify(value ?? null, (_, v) =>
    typeof v === 'function' || v instanceof RegExp ? String(v) : v,
  );

/** What a reading is made with, in words, by the name of what it was read from. */
export const inWords = (input) =>
  input
    .replace(/^text:/, 'the text ')
    .replace(/^way$/, 'its steps')
    .replace(/^size$/, "its board's size")
    .replace(/^(code|data|board|reader):/, '');

/**
 * What each state's screen is made from, each with the fingerprint of its content now: `inputsOf(state)`.
 * `graph`: lib/affected.mjs, sourceGraph; `texts`: the app's texts by key (flatTexts); `exists`/`read`: any file of the repository; `chain(state)`: the state and
 * those it is reached through, first to last.
 */
export function createInputs({ app, graph, chain, exists, read, texts = new Map(), readers = [] }) {
  const spec = APPS[app];
  const uses = new Map();
  for (const [to, froms] of graph.importers)
    for (const from of froms) uses.set(from, [...(uses.get(from) ?? []), to]);
  const ui = new Map();
  const isUi = (f) => {
    if (!ui.has(f)) ui.set(f, !/\/i18n\//.test(f) && isUiFile(f, app, read));
    return ui.get(f);
  };
  const prints = new Map();
  const printOf = (f, of = (text) => drawnBy(text)) => {
    if (!prints.has(f)) prints.set(f, hash(of(read(f))));
    return prints.get(f);
  };
  const whole = graph.files.filter((f) => spec.whole.some((re) => re.test(f)));
  const named = new Map();
  const namedIn = (f) => {
    if (!named.has(f)) named.set(f, keysNamed(read(f), texts));
    return named.get(f);
  };
  // The test data: the scenario, what it imports under tests/, and the recorded answers it names.
  const dataUses = (f) => {
    if (!f.endsWith('.mjs')) return [];
    const text = read(f);
    const imported = importsOf(text)
      .filter((spec) => spec.startsWith('.') && !spec.endsWith('/start.mjs'))
      .map((spec) => path.posix.join(path.posix.dirname(f), spec));
    const recorded = [...text.matchAll(/['"]([\w-]+\.json)['"]/g)].map(
      (m) => `tests/journeys/replay/${m[1]}`,
    );
    return [...imported, ...recorded].filter(exists);
  };
  return (state) => {
    const inputs = {};
    const own = ownFilesOf(chain(state), graph.files, spec.home);
    const used = usedBy(own, (f) => uses.get(f));
    for (const f of new Set([...own, ...used, ...whole]))
      if (own.includes(f) || whole.includes(f) || isUi(f)) inputs[`code:${f}`] = printOf(f);
    for (const f of used)
      if (!/\/i18n\//.test(f)) for (const k of namedIn(f)) inputs[`text:${k}`] = hash(texts.get(k));
    // The pages it is reached through, which may be drawn under it.
    const below = chain(state).flatMap((s) => codeFilesOf(s, graph.files, spec.home));
    for (const f of usedBy(below, (g) => uses.get(g)))
      if (!(`code:${f}` in inputs) && isUi(f)) inputs[`under:${f}`] = printOf(f);
    inputs.way = hash(
      said([
        state.orientation ?? 'portrait',
        chain(state).map((s) => [s.steps, s.storage, s.offline, s.geolocation]),
      ]),
    );
    for (const f of usedBy([`tests/journeys/scenarios/${state.scenario}.mjs`], dataUses))
      inputs[`data:${f}`] = printOf(f);
    for (const f of readers) inputs[`reader:${f}`] = printOf(f);
    return inputs;
  };
}

/**
 * What each board is drawn from, with the fingerprint of its content now: its file and those it loads from the copy
 * (`dir`), its size, the code that reads it. Returns `inputsOf(board)`.
 */
export function createBoardInputs(dir, readers = [], read = () => '') {
  const uses = new Map();
  const usesOf = (f) => {
    if (!uses.has(f)) uses.set(f, loadedBy(f));
    return uses.get(f);
  };
  const prints = new Map();
  const loadedBy = (f) => {
    const full = path.join(dir, f);
    if (!fs.existsSync(full) || !/\.(html|css|js)$/.test(f)) return [];
    const text = fs.readFileSync(full, 'utf8');
    const named = f.endsWith('.js')
      ? []
      : [...text.matchAll(/(?:src|href)="([^"]+)"|url\(['"]?([^'")]+)|@import\s+['"]([^'"]+)/g)];
    return named
      .map((m) => m[1] ?? m[2] ?? m[3])
      .filter((n) => !/^(?:[a-z]+:|\/\/|#)/i.test(n))
      .map((n) => path.posix.join(path.posix.dirname(f), n.replace(/[?#].*$/, '')))
      .filter((n) => fs.existsSync(path.join(dir, n)) && fs.statSync(path.join(dir, n)).isFile());
  };
  return (board) => {
    const inputs = { size: hash(`${board.w}×${board.h}`) };
    for (const f of usedBy([board.file], usesOf)) {
      const full = path.join(dir, f);
      if (!prints.has(f)) prints.set(f, fs.existsSync(full) ? hash(fs.readFileSync(full)) : 'none');
      inputs[`board:${f}`] = prints.get(f);
    }
    for (const f of readers) inputs[`reader:${f}`] = hash(drawnBy(read(f)));
    return inputs;
  };
}

/** The names of what is new or different since a reading (null: never read), the page under it left out. */
export function changedSince(now, kept) {
  if (!kept) return null;
  return Object.keys(now).filter((k) => now[k] !== kept[k] && !k.startsWith('under:'));
}

/** Whether the pages a kept screen is reached through changed since it was read. */
export const changedUnder = (now, kept) =>
  Object.keys(now).some((k) => k.startsWith('under:') && now[k] !== kept[k]);

/** The pieces of the sheets and dialogs of a reading, without the page under them; all of them when there is none. */
export function aboveThePage(pieces) {
  const above = pieces.filter((p) => /^(sheet|dialog)\b/.test(p.path));
  return above.length ? above : pieces;
}

/**
 * Which of the states something changed on are opened: `states` [{ id, page, changed }], `changed` the names of what
 * did (null: never read). Never more than `most`. What changed on more states than that is looked at on `sample` of
 * them, taken from as many pages as possible, those already read since included (`seen(name)`, their number).
 * Returns `open`, `later` (for the next run) and `sampled` (what changed on them was seen on others).
 */
export function chooseToOpen(states, { most = MOST, sample = SAMPLE, seen = () => 0 } = {}) {
  const order = new Map(states.map((s, i) => [s.id, i]));
  const needs = new Map();
  for (const s of states)
    for (const c of s.changed ?? []) needs.set(c, [...(needs.get(c) ?? []), s.id]);
  // How many more screens must show each change.
  const left = new Map(
    [...needs].map(([c, ids]) => [
      c,
      ids.length <= most ? ids.length : Math.max(0, sample - seen(c)),
    ]),
  );
  const waiting = new Map(states.map((s) => [s.id, s]));
  const worth = (s) => (s.changed ? s.changed.filter((c) => left.get(c) > 0).length : 1);
  const open = [];
  const pages = new Map();
  while (open.length < most) {
    const best = [...waiting.values()]
      .filter((s) => worth(s) > 0)
      .sort(
        (a, b) =>
          // A change first, then the screens never read, in the map's order.
          (b.changed ? 1 : 0) - (a.changed ? 1 : 0) ||
          (a.changed ? (pages.get(a.page) ?? 0) - (pages.get(b.page) ?? 0) : 0) ||
          (a.changed ? worth(b) - worth(a) : 0) ||
          order.get(a.id) - order.get(b.id),
      )[0];
    if (!best) break;
    open.push(best.id);
    waiting.delete(best.id);
    pages.set(best.page, (pages.get(best.page) ?? 0) + 1);
    for (const c of best.changed ?? []) left.set(c, left.get(c) - 1);
  }
  const rest = [...waiting.values()];
  return {
    open: open.sort((a, b) => order.get(a) - order.get(b)),
    later: rest.filter((s) => worth(s) > 0).map((s) => s.id),
    sampled: rest.filter((s) => worth(s) === 0).map((s) => s.id),
  };
}

/** The kept readings of one canvas, in `dir`: one file per state and side (`app`, `board`), with its picture. */
export function createReadings(dir) {
  const fileOf = (id, side, ext) => path.join(dir, `${id}.${side}.${ext}`);
  return {
    /** { inputs, pieces, unmarked } of a side, or null. */
    get(id, side) {
      try {
        return JSON.parse(fs.readFileSync(fileOf(id, side, 'json'), 'utf8'));
      } catch {
        return null;
      }
    },
    save(id, side, reading, picture) {
      fs.mkdirSync(dir, { recursive: true });
      if (picture) fs.writeFileSync(fileOf(id, side, 'png'), picture);
      fs.writeFileSync(fileOf(id, side, 'json'), JSON.stringify(reading));
    },
    picture: (id, side) => fileOf(id, side, 'png'),
  };
}
