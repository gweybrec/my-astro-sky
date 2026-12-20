// What a change adds and where it may be missing. A new thing that several files handle (a photo's mirror, an order of
// the observatories) is written next to one that is already there (its quarter turns, the order of the plans): the files
// handling the old one and not the new one are the places it may have been forgotten. Nothing is guessed from a name's
// meaning: only from what it is written beside, in most of the files that have it.

/** `quarter_turns` and `quarterTurns` are one thing: a column and its field. */
const oneName = (w) =>
  /^[a-z]+(_[a-z0-9]+)+$/.test(w) ? w.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase()) : w;

/** The names a source writes, with the lines of each: its comments left out. */
export function namesByLine(text) {
  const out = new Map();
  text
    .replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ''))
    .split('\n')
    .forEach((line, i) => {
      for (const [w] of line.replace(/(^|\s)\/\/.*$/, '').matchAll(/[A-Za-z_$][\w$]{3,}/g)) {
        const name = oneName(w);
        if (!out.has(name)) out.set(name, []);
        out.get(name).push(i);
      }
    });
  return out;
}

/** The files of each name: Map(name → Map(file → its lines)). `sources`: Map(file → text). */
export function indexOf(sources) {
  const index = new Map();
  for (const [file, text] of sources)
    for (const [name, lines] of namesByLine(text)) {
      if (!index.has(name)) index.set(name, new Map());
      index.get(name).set(file, lines);
    }
  return index;
}

/** How far from a name another is written beside it, in lines; and in how many files a name may be to say anything. */
const BESIDE = 3;
const COMMON = 60;
/** Where what is stored, and what can be asked of it, is declared: a name new there goes through the whole app. */
export const DECLARES = /^packages\/core\/src\/(types|backend|db\/schema|domain\/[\w-]+)\.ts$/;

/** The names a file declares: a field, a method, a column. */
export function declaredIn(text) {
  const out = new Set();
  for (const line of text.split('\n')) {
    const [, name] =
      /^\s+(?:readonly\s+)?([a-z][\w]{3,})\??\s*[:(]/.exec(line) ??
      /^\s+(?:`?ALTER TABLE \w+ ADD COLUMN )?([a-z]+(?:_[a-z]+)+)\s+(?:TEXT|INTEGER|REAL|BLOB)/.exec(
        line,
      ) ??
      [];
    if (name) out.add(oneName(name));
  }
  return out;
}

/**
 * The files handling a thing, by its name or by one made from it (`quarterTurnsOf`, `photoQuarterTurns`), with how many
 * times each writes it: Map(file → count).
 */
function filesOf(index, name) {
  const out = new Map();
  for (const [n, files] of index)
    if (madeFrom(n, name))
      for (const [f, lines] of files) out.set(f, (out.get(f) ?? 0) + lines.length);
  return out;
}

/** Whether a name is this one, or made from it. */
export const madeFrom = (n, name) =>
  n === name ||
  (n.startsWith(name) && /^[A-Z]/.test(n.slice(name.length))) ||
  n.endsWith(`${name[0].toUpperCase()}${name.slice(1)}`);

/**
 * What a change adds to the stored data or to what is asked of it, each with what it goes with: [{ name, files, beside,
 * shared, missing }]. `beside`: the old declared name written beside it in the most of its files (`shared` of them),
 * null when none is in three quarters of them (it has to be named: `like`, Map(new name → old name)); `missing`: the
 * files handling that one and not the new one. `before`, `after`: Map(file → text) of the sources.
 */
export function companions(before, after, like = new Map()) {
  const old = indexOf(before);
  const now = indexOf(after);
  const declared = (sources) =>
    new Set([...sources].flatMap(([f, text]) => (DECLARES.test(f) ? [...declaredIn(text)] : [])));
  const [then, today] = [declared(before), declared(after)];
  const out = [];
  for (const name of today) {
    const files = now.get(name);
    if (then.has(name) || !files) continue;
    let beside = like.get(name) ?? null;
    let shared = 0;
    if (!beside) {
      const near = new Map();
      for (const [file, lines] of files)
        for (const other of namesNear(after.get(file), lines)) {
          const size = old.get(other)?.size ?? 0;
          if (then.has(other) && size >= 3 && size <= COMMON)
            near.set(other, (near.get(other) ?? 0) + 1);
        }
      const [best] = [...near]
        .filter(([, n]) => n >= 2 && n >= files.size * 0.75)
        .sort((a, b) => b[1] - a[1] || old.get(a[0]).size - old.get(b[0]).size);
      if (best) [beside, shared] = best;
    }
    // A file that had the word already, for something else, does not handle the new thing by that alone.
    const had = filesOf(old, name);
    const handled = new Set(
      [...filesOf(now, name)].filter(([f, n]) => n !== (had.get(f) ?? 0)).map(([f]) => f),
    );
    const missing = beside ? [...filesOf(now, beside).keys()].filter((f) => !handled.has(f)) : [];
    out.push({ name, files: [...files.keys()], beside, shared, missing });
  }
  return out.sort((a, b) => b.files.length - a.files.length);
}

const lineNames = new Map();
/** The names written within BESIDE lines of these lines. */
function namesNear(text, lines) {
  if (!lineNames.has(text)) {
    const at = [];
    for (const [name, on] of namesByLine(text)) for (const i of on) (at[i] ??= []).push(name);
    lineNames.set(text, at);
  }
  const at = lineNames.get(text);
  const out = new Set();
  for (const i of lines)
    for (let j = i - BESIDE; j <= i + BESIDE; j += 1) for (const n of at[j] ?? []) out.add(n);
  return out;
}

/**
 * The texts a change adds that one app alone shows: [{ key, app, other }]. `used`: { desktop, phone }, the keys each
 * app's screens name. The phone's own texts (`mobile.`) are told too: whether the other app needs its own is asked, not
 * known.
 */
export function oneAppOnly(added, used) {
  const out = [];
  for (const key of added) {
    const [d, p] = [used.desktop.has(key), used.phone.has(key)];
    if (d !== p) out.push({ key, app: d ? 'desktop' : 'phone', other: d ? 'phone' : 'desktop' });
  }
  return out;
}

/** A text so few files of an app name that it says what the screen is. */
const RARE = 3;

/**
 * The same part in the other app: for each file, the one of the other app that names the most of the same texts, those
 * few files name: Map(file → { file, shared }), two texts at least. `keys`: { desktop, phone }, each Map(file → the
 * keys of the texts it names).
 */
export function counterparts(keys) {
  const users = (of) => {
    const out = new Map();
    for (const [f, names] of of) for (const k of names) out.set(k, [...(out.get(k) ?? []), f]);
    return out;
  };
  const by = { desktop: users(keys.desktop), phone: users(keys.phone) };
  const out = new Map();
  for (const [app, other] of [
    ['phone', 'desktop'],
    ['desktop', 'phone'],
  ])
    for (const [f, names] of keys[app]) {
      const found = new Map();
      for (const k of names) {
        const there = by[other].get(k) ?? [];
        if (by[app].get(k).length > RARE || there.length > RARE) continue;
        for (const g of there) found.set(g, [...(found.get(g) ?? []), k]);
      }
      const [best] = [...found].sort((a, b) => b[1].length - a[1].length);
      if (best?.[1].length >= 2) out.set(f, { file: best[0], shared: best[1] });
    }
  return out;
}
