// What the last comparison read of each screen and of its board, kept in `.boards/<canvas>/readings/` (git-ignored), and
// what each was read from: the UI files that draw it, the style rules it can show (lib/styles.mjs), its texts, its
// steps, its test data, its board's files, the code that reads a screen. A screen is opened again only when one of those
// changed; its kept reading is compared again when only a comparison rule did. A change of the page under a sheet does
// not open the sheet again: its kept reading is then compared without that page, which is read as a screen of its own.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { APPS, createShown, drawnBy, importsOf, isUiFile, keysNamed, usedBy } from './affected.mjs';
import { createStyles, withoutStyles } from './styles.mjs';

const hash = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);

/** The texts of a language file by their whole key (`observatory.skyNote`). */
export function flatTexts(value, at = '', out = new Map()) {
  for (const [k, v] of Object.entries(value ?? {}))
    if (v && typeof v === 'object') flatTexts(v, `${at}${k}.`, out);
    else out.set(`${at}${k}`, String(v));
  return out;
}

/** What a step, a storage entry or a function of it says, as text. */
export const said = (value) =>
  JSON.stringify(value ?? null, (_, v) =>
    typeof v === 'function' || v instanceof RegExp ? String(v).replace(/\s+/g, ' ') : v,
  );

/** What a reading is made with, in words, by the name of what it was read from. */
export const inWords = (input) =>
  input
    .replace(/^text:/, 'the text ')
    .replace(/^way$/, 'its steps')
    .replace(/^style$/, 'its style rules')
    .replace(/^size$/, "its board's size")
    .replace(/^(code|data|board|reader):/, '');

/**
 * What each state's screen is made from, each with the fingerprint of its content now: `inputsOf(state)`.
 * `graph`: lib/affected.mjs, sourceGraph; `states`: the map's; `texts`: the app's texts by key (flatTexts);
 * `exists`/`read`: any file of the repository; `chain(state)`: the state and those it is reached through, first to last;
 * `boardOf`: lib/affected.mjs, createShown.
 */
export function createInputs({
  app,
  graph,
  states,
  chain,
  exists,
  read,
  texts = new Map(),
  readers = [],
  boardOf,
}) {
  const { own, shown, on } = createShown({ app, states, chain, ...graph, boardOf });
  const ui = new Map();
  const isUi = (f) => {
    if (!ui.has(f))
      ui.set(f, !/\/i18n\/|\.css$|^uno\.config\.ts$/.test(f) && isUiFile(f, app, read));
    return ui.get(f);
  };
  const prints = new Map();
  const printOf = (f) => {
    // A component's own style rules are among those of the screen.
    if (!prints.has(f))
      prints.set(f, hash(drawnBy(f.endsWith('.vue') ? withoutStyles(read(f)) : read(f))));
    return prints.get(f);
  };
  const styles = createStyles({ files: graph.files, read });
  const stylePrints = new Map();
  const styleOf = (files, way, state) => {
    const key = `${way}|${APPS[app].namedBoards ? state.id : ''}|${[...files].sort().join()}`;
    if (!stylePrints.has(key))
      stylePrints.set(key, hash(JSON.stringify([...styles.shown(files, way, on(state))])));
    return stylePrints.get(key);
  };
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
    const way = app === 'phone' ? (state.orientation ?? 'portrait') : null;
    const used = shown(state);
    const roots = own(state);
    for (const f of used) if (roots.includes(f) || isUi(f)) inputs[`code:${f}`] = printOf(f);
    inputs.style = styleOf(used, way, state);
    for (const f of used)
      if (!/\/i18n\//.test(f)) for (const k of namedIn(f)) inputs[`text:${k}`] = hash(texts.get(k));
    // The pages it is reached through, which may be drawn under it.
    const below = new Set(chain(state).flatMap((s) => [...shown(s)]));
    for (const f of below)
      if (!(`code:${f}` in inputs) && isUi(f)) inputs[`under:${f}`] = printOf(f);
    inputs['under:style'] = styleOf(below, way, state);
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
