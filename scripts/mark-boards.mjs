// Marks the pieces of the mockup boards (`data-piece` and what names them: `data-key`, `data-value`, `data-record`)
// the way the app marks its own (packages/core/src/piece-kinds.ts), so the journeys compare the app with its boards
// piece by piece. Reads the local copy of a canvas (`.boards/<canvas>/`, scripts/boards-copy.mjs) and writes the
// marked boards to another folder, to be published to the canvas; the copy itself is never changed.
//
//   node --import tsx scripts/mark-boards.mjs <canvas> --pieces <file> --out <folder> [--only <state id prefix>]
//     [--from <folder>]   boards to start from in place of the copy's (given the test data by align-boards.mjs)
//
// `--pieces`: the app's pieces of the states whose boards are marked (`npm run journeys -- phone --pieces-dump
// <file>`). A board piece takes its kind from its design-system class (the class the app's component has), then its
// names, first from the app piece of the same kind and the same name on the same screen (a choice's stored value, a
// row's record), else from the French texts (the translation key whose text it shows), else from the catalogue (an
// object's designation). What it cannot name, or names two ways, is listed for the user; nothing is guessed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { PIECE_KINDS, pieceIdOf } from '../packages/core/src/piece-kinds.ts';
import fr from '../packages/core/src/i18n/fr.ts';
import { pieceTexts } from '../tests/journeys/lib/piece-label.mjs';
import { BOARDS_DIR, CANVASES } from './boards-copy.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The kind of a board element, from the design system's classes, most precise first: the class each phone component
 * (apps/mobile/src/components) puts on the element it marks. Null: no piece.
 */
const RULES = [
  ['.mob-tabbar', 'tab-bar'],
  ['.mob-topbar-title', 'topbar-title'],
  ['.mob-tab', 'tab'],
  ['.mob-sheet', 'sheet'],
  ['.mob-sheet-grab', 'sheet-handle'],
  ['.mob-sheet-footer, .mob-footer', 'sheet-footer'],
  ['.mob-dialog', 'dialog'],
  ['.mob-icon-btn', (el) => (el.closest('.mob-topbar') ? 'topbar-button' : 'icon-button')],
  ['.mob-fab', 'floating-button'],
  ['.mob-seg-btn', 'segment'],
  ['.mob-swatch-btn', 'swatch-button'],
  ['.mob-btn', 'button'],
  ['.mob-live-card', 'live-card'],
  ['.mob-slider-row', 'slider-row'],
  ['.mob-stepper-row', 'stepper-row'],
  [
    '.mob-row',
    (el) => {
      const own = (selector) =>
        [...el.querySelectorAll(selector)].some((x) => x.parentElement.closest('.mob-row') === el);
      if (own('.mob-switch')) return 'switch-row';
      if (own('.mob-check')) return 'check-row';
      if (el.matches('.mob-row--region') || own('.mob-radio')) return 'choice-row';
      return 'row';
    },
  ],
  ['.mob-chip', 'chip'],
  ['.mob-search', 'search'],
  ['.mob-field', 'field'],
  ['.mob-badge', 'badge'],
  ['.mob-facts', 'facts'],
  ['.mob-fact', 'fact'],
  ['.mob-rating', 'rating'],
  ['.mob-empty', 'empty'],
  ['.mob-helper', 'helper'],
  ['.mob-alt-chart', 'chart'],
  ['.mob-map', 'map'],
  ['.mob-photo-card', 'photo-tile'],
  ['.mob-section-header', 'section-header'],
];

export function kindOf(el) {
  for (const [selector, kind] of RULES)
    if (el.matches(selector)) return typeof kind === 'function' ? kind(el) : kind;
  return null;
}

// What a user can press or type in: on a board, each must be a piece or inside one that is no holder.
const CONTROLS = 'button, input, select, textarea, [role=button], [role=radio], [role=switch]';
const HOLDERS = ['tab-bar', 'context-bar', 'sheet', 'sheet-footer', 'dialog', 'facts'];

const fold = (s) =>
  String(s ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/[\s\u00a0\u202f]+/g, ' ')
    .trim();

/** The French texts: exact ones by text, and the ones with `{params}` as patterns. */
export function frenchTexts(dict = fr) {
  const exact = new Map();
  const patterns = [];
  const walk = (o, prefix) => {
    for (const [k, v] of Object.entries(o)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object') walk(v, key);
      else if (typeof v === 'string') {
        const text = fold(v);
        if (!/\{\w+\}/.test(text)) {
          if (!exact.has(text)) exact.set(text, []);
          exact.get(text).push(key);
        } else {
          // A pattern of punctuation only (`{name} : {value}`) stands for nothing by itself: only through the key
          // text one of its parts shows.
          const loose = text.replace(/\{\w+\}/g, '').replace(/[^\p{L}]/gu, '').length < 3;
          const parts = text.split(/\{\w+\}/);
          const source = parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+?)');
          patterns.push({ key, loose, re: new RegExp(`^${source}$`) });
        }
      }
    }
  };
  walk(dict, '');
  return { exact, patterns };
}

/**
 * The translation keys a text shows. A text a pattern makes of another key's text (`{name} : {value}` around
 * "Équipement") stands for that key, as the app's build reads `aria(t('…fieldGear'), …)`.
 */
export function keysOfText(text, { exact, patterns }) {
  if (exact.has(text)) return exact.get(text);
  const keys = new Set();
  // A pattern with words of its own is a key the app translates itself (`t('mobile.info.label', { name })`); a
  // pattern of punctuation only, the helper around another key, counts only when nothing else does.
  const inners = new Set();
  for (const { key, loose, re } of patterns) {
    const m = text.match(re);
    if (!m) continue;
    if (!loose) keys.add(key);
    else for (const part of m.slice(1)) for (const k of exact.get(fold(part)) ?? []) inners.add(k);
  }
  return [...(keys.size ? keys : inners)];
}

/** The start tags of an HTML source, in order, with where each ends (its `>`). */
export function startTags(source) {
  const tags = [];
  const raw = new Set(['script', 'style', 'textarea', 'title']);
  let i = 0;
  while (i < source.length) {
    const lt = source.indexOf('<', i);
    if (lt < 0) break;
    if (source.startsWith('<!--', lt)) {
      i = source.indexOf('-->', lt) + 3;
      continue;
    }
    const m = /^<([a-zA-Z][\w-]*)/.exec(source.slice(lt, lt + 64));
    if (!m) {
      i = lt + 1;
      continue;
    }
    let j = lt + m[0].length;
    // A quote opens a value only after `=` (as browsers read it: a stray `"` is part of an attribute's name).
    let quote = null;
    let afterEquals = false;
    for (; j < source.length; j++) {
      const c = source[j];
      if (quote) {
        if (c === quote) quote = null;
      } else if ((c === '"' || c === "'") && afterEquals) quote = c;
      else if (c === '>') break;
      if (!quote && !/\s/.test(c)) afterEquals = c === '=';
    }
    const name = m[1].toLowerCase();
    tags.push({ name, start: lt, end: j });
    i = j + 1;
    if (raw.has(name)) {
      const close = source.toLowerCase().indexOf(`</${name}`, i);
      i = close < 0 ? source.length : close;
    }
  }
  return tags;
}

const MARKS = ['data-piece', 'data-key', 'data-value', 'data-record'];
const stripMarks = (source) =>
  source.replace(/\s(?:data-piece|data-key|data-value|data-record)="[^"]*"/g, '');
const escapeAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/**
 * The translation key in an app piece's id: the id less its value (`mobile.targets.ratingN=3`), none when the id is
 * its record, its value or its kind. The key a page holds further up (a sheet's title) is in the id, not in the piece.
 */
export function appKey(p) {
  if (!p.id || p.id === p.kind || p.id === p.record || p.id === p.value) return null;
  if (p.value !== null && p.id.endsWith(`=${p.value}`)) return p.id.slice(0, -(p.value.length + 1));
  return p.id;
}

/** Where a piece sits: the kinds of the pieces around it, outermost first (`row/facts`), as the journeys write it. */
const piecePath = (el) => {
  const kinds = [];
  for (
    let at = el.parentElement?.closest('[data-piece]');
    at;
    at = at.parentElement?.closest('[data-piece]')
  )
    // The map is drawn under what floats over it: never part of a path (tests/journeys/lib/pieces.mjs).
    if (at.getAttribute('data-piece') !== 'map') kinds.unshift(at.getAttribute('data-piece'));
  return kinds.join('/');
};

/** A text of data only: figures and signs, no word ("2026-10-03 22:15 · ×60", "1 / 1"). */
const dataOnly = (text) => !!text && /\d/.test(text) && !/\p{L}/u.test(text);

/** The ids of the catalogue's objects (a row showing one has it as its record). */
function catalogueIds() {
  const dso = JSON.parse(fs.readFileSync(path.join(repo, 'public/data/dso.json'), 'utf8'));
  const at = dso.fields.indexOf('id');
  return new Set(dso.data.map((row) => row[at]));
}

/**
 * Marks one board. `appPieces`: the app's pieces on the screens this board draws, then on every screen (the first
 * that names a text decides). Returns the marked source and what could not be named.
 */
export function markBoard(source, { appPieces, texts, objects }) {
  const clean = stripMarks(source);
  const window = new Window();
  const doc = new window.DOMParser().parseFromString(clean, 'text/html');
  const elements = [...doc.querySelectorAll('*')];
  // The records the board already had (given by align-boards.mjs from the app's screen): kept when the app shows that
  // record (an id names one record on every screen), for two rows of one name ("Nébuleuse d'Orion", an object and its mosaic) cannot be told
  // apart by their words.
  const before = [
    ...new window.DOMParser().parseFromString(source, 'text/html').querySelectorAll('*'),
  ];
  const priorRecord = new Map(
    elements.map((el, i) => [el, before[i]?.getAttribute('data-record') ?? null]),
  );
  const tags = startTags(clean);
  if (tags.length !== elements.length || tags.some((t, i) => t.name !== elements[i].localName))
    throw new Error('the board is not plain HTML this script can follow (its tags do not match)');

  const problems = [];
  // A quote left inside a value (`8""`) ends it early: the rest becomes an attribute of its own.
  for (const el of elements)
    for (const attr of el.attributes)
      if (/["']/.test(attr.name))
        problems.push(
          `<${el.localName}> attribut mal écrit (guillemet dans une valeur) : ${attr.name}`,
        );
  const pieces = [];
  for (const el of elements) {
    if (el.closest('[aria-hidden="true"]')) continue;
    const kind = kindOf(el);
    if (!kind) continue;
    el.setAttribute('data-piece', kind);
    pieces.push(el);
  }
  const describe = (el) =>
    `${el.getAttribute('data-piece') ?? el.localName} « ${(pieceTexts(el)[0] ?? '').slice(0, 40)} »`;

  for (const el of pieces) {
    const kind = el.getAttribute('data-piece');
    const sources = PIECE_KINDS[kind].id;
    if (sources.includes('kind')) continue;
    if (kind === 'badge') {
      // Its kind of badge is its class; its key only where the app's badges of that kind have one (a warning, not
      // a type or a constellation, which show data).
      const modifier = [...el.classList].find((c) => c.startsWith('mob-badge--'));
      if (!modifier) continue;
      const value = modifier.slice('mob-badge--'.length);
      el.setAttribute('data-value', value);
      const keyed = appPieces.some((group) =>
        group.some((p) => p.kind === 'badge' && p.value === value && appKey(p)),
      );
      const keys = keyed ? keysOfText(pieceTexts(el)[0] ?? '', texts) : [];
      if (keys.length === 1) el.setAttribute('data-key', keys[0]);
      else if (keyed)
        problems.push(
          `${describe(el)} : ${keys.length ? `texte de plusieurs clés (${keys.join(', ')})` : 'sans clé'}`,
        );
      continue;
    }
    const names = pieceTexts(el);
    const path = piecePath(el);
    // The app piece of this kind with the same name: its value, record and key. The board's names are tried best
    // first, each against every name of the app's pieces, spaces aside (the app spaces "1★" by its layout).
    let learned = null;
    const prior = priorRecord.get(el);
    if (prior)
      learned =
        appPieces
          .flat()
          .find(
            (p) =>
              p.kind === kind && p.record === prior && (p.path === undefined || p.path === path),
          ) ?? null;
    const bare = (s) => s.replace(/\s/g, '');
    if (!learned)
      find: for (const group of appPieces)
        for (const name of names.map(bare)) {
          const same = group.filter(
            (p) =>
              p.kind === kind &&
              (p.path === undefined || p.path === path) &&
              p.texts?.some((t) => bare(t) === name),
          );
          const ways = new Set(same.map((p) => JSON.stringify([appKey(p), p.value, p.record])));
          if (ways.size === 1) {
            learned = same[0];
            break find;
          }
          if (ways.size > 1) {
            problems.push(`${describe(el)} : plusieurs pièces de l'appli portent ce nom`);
            break find;
          }
        }
    // Else the app piece of this kind and place whose text comes from the same translation: "2 types" on the board
    // and "15 types" in the app are both "{n} types".
    if (!learned) {
      const boardKeys = new Set(names.flatMap((n) => keysOfText(n, texts)));
      if (boardKeys.size)
        for (const group of appPieces) {
          const same = group.filter(
            (p) =>
              p.kind === kind &&
              (p.path === undefined || p.path === path) &&
              p.texts?.some((t) => keysOfText(t, texts).some((k) => boardKeys.has(k))),
          );
          const ways = new Set(same.map((p) => JSON.stringify([appKey(p), p.value, p.record])));
          if (ways.size === 1) {
            learned = same[0];
            break;
          }
        }
    }
    // Else, for a piece showing only data (a date, a figure), the one app piece of this kind and place on this screen
    // that shows only data, when the board too has only this one: "2026-10-03 22:15" on the board is the app's
    // "2026-11-28 21:30".
    if (!learned && dataOnly(names[0])) {
      const onBoard = pieces.filter(
        (x) =>
          x.getAttribute('data-piece') === kind &&
          piecePath(x) === path &&
          dataOnly(pieceTexts(x)[0]),
      );
      const showing = (group) =>
        group.filter(
          (p) =>
            p.kind === kind && (p.path === undefined || p.path === path) && dataOnly(p.texts?.[0]),
        );
      // On this screen; else on the app's other screens, when they all name it one way (the date bar a board draws
      // where the app does not show it: named, so the comparison says the board has it and the app not).
      const here = showing(appPieces[0]);
      const elsewhere = here.length ? [] : showing(appPieces.at(-1));
      const ways = new Set(elsewhere.map((p) => JSON.stringify([appKey(p), p.value, p.record])));
      if (onBoard.length === 1 && here.length === 1) learned = here[0];
      else if (onBoard.length === 1 && !here.length && ways.size === 1) learned = elsewhere[0];
    }
    if (learned) {
      if (learned.value !== null) el.setAttribute('data-value', learned.value);
      if (learned.record) el.setAttribute('data-record', learned.record);
      if (appKey(learned)) el.setAttribute('data-key', appKey(learned));
      continue;
    }
    if (sources.includes('key')) {
      let keys = [];
      for (const name of names) {
        keys = keysOfText(name, texts);
        if (keys.length) break;
      }
      if (keys.length > 1) {
        // The key the app uses for this kind of piece, on this screen first.
        for (const group of appPieces) {
          const used = keys.filter((k) => group.some((p) => p.kind === kind && appKey(p) === k));
          if (used.length) {
            keys = used;
            break;
          }
        }
      }
      if (keys.length === 1) {
        el.setAttribute('data-key', keys[0]);
        continue;
      }
      if (keys.length > 1) {
        problems.push(`${describe(el)} : texte de plusieurs clés (${keys.join(', ')})`);
        continue;
      }
    }
    if (sources.includes('record')) {
      const leaves = [...el.querySelectorAll('*')]
        .filter((x) => !x.children.length && x.parentElement.closest('[data-piece]') === el)
        .map((x) => fold(x.textContent));
      const object = leaves.find((t) => objects.has(t));
      if (object) {
        el.setAttribute('data-record', object);
        continue;
      }
    }
  }

  // What the comparison will read: every piece named, no id twice in one holder, no control left out. Two pieces of
  // one holder given one name (a card whose title is also a row's) lose it both: which one the app's piece is cannot
  // be told, and a wrong pair would carry one's content onto the other.
  const named = new Map();
  for (const el of pieces) {
    const id = pieceIdOf(el, PIECE_KINDS);
    if (!id) {
      problems.push(`${describe(el)} : sans id`);
      continue;
    }
    const holder = el.parentElement.closest('[data-piece]');
    const at = `${holder ? pieces.indexOf(holder) : -1}|${el.getAttribute('data-piece')}|${id}`;
    named.set(at, [...(named.get(at) ?? []), el]);
  }
  for (const same of named.values())
    if (same.length > 1)
      for (const el of same) {
        problems.push(
          `${describe(el)} : id « ${pieceIdOf(el, PIECE_KINDS)} » deux fois au même endroit, retiré`,
        );
        for (const a of ['data-key', 'data-value', 'data-record']) el.removeAttribute(a);
      }
  for (const el of doc.querySelectorAll(CONTROLS)) {
    if (el.closest('[aria-hidden="true"]')) continue;
    const piece = el.closest('[data-piece]');
    if (piece && (piece === el || !HOLDERS.includes(piece.getAttribute('data-piece')))) continue;
    problems.push(`<${el.localName}.${[...el.classList].slice(0, 2).join('.')}> sans marque`);
  }

  // The marks written into the source, each at the end of its element's start tag.
  let out = '';
  let from = 0;
  elements.forEach((el, i) => {
    const attrs = MARKS.filter((a) => el.hasAttribute(a))
      .map((a) => ` ${a}="${escapeAttr(el.getAttribute(a))}"`)
      .join('');
    if (!attrs) return;
    const end = tags[i].end;
    const at = clean[end - 1] === '/' ? end - 1 : end;
    out += clean.slice(from, at) + attrs;
    from = at;
  });
  window.happyDOM.close();
  return { source: out + clean.slice(from), problems, count: pieces.length };
}

function main() {
  const args = process.argv.slice(2);
  const option = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const canvas = args[0];
  const dumpFile = option('--pieces');
  const outDir = option('--out');
  const only = option('--only');
  const from = option('--from');
  if (!(canvas in CANVASES) || !dumpFile || !outDir) {
    console.error(
      'node --import tsx scripts/mark-boards.mjs <canvas> --pieces <file> --out <folder> [--only <prefix>] [--from <folder>]',
    );
    process.exitCode = 2;
    return;
  }
  const project = path.join(BOARDS_DIR, canvas, 'project');
  const boards = JSON.parse(fs.readFileSync(path.join(project, 'canvas.json'), 'utf8')).boards;
  const fileOf = new Map(Object.entries(boards).map(([file, b]) => [b.title, file]));
  const dump = JSON.parse(fs.readFileSync(dumpFile, 'utf8'));
  const states = Object.entries(dump).filter(([id]) => !only || id.startsWith(only));
  const everywhere = Object.values(dump).flatMap((s) => s.pieces);
  const texts = frenchTexts();
  const objects = catalogueIds();

  const byFile = new Map();
  for (const [id, state] of states) {
    const file = fileOf.get(state.title);
    if (!file) {
      console.log(`${id}: aucune planche « ${state.title} »`);
      continue;
    }
    if (!byFile.has(file)) byFile.set(file, []);
    byFile.get(file).push(state);
  }
  let faults = 0;
  for (const [file, drawn] of byFile) {
    // `--from`: boards to start from (just given the test data) in place of the copy's.
    const fromFile = from && path.join(from, 'project', file);
    const source = fs.readFileSync(
      fromFile && fs.existsSync(fromFile) ? fromFile : path.join(project, file),
      'utf8',
    );
    const appPieces = [drawn.flatMap((s) => s.pieces), everywhere];
    try {
      const marked = markBoard(source, { appPieces, texts, objects });
      const target = path.join(outDir, 'project', file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, marked.source);
      faults += marked.problems.length;
      console.log(
        `${file} (${drawn[0].title}): ${marked.count} pièces${marked.problems.length ? `, ${marked.problems.length} à voir` : ''}`,
      );
      for (const p of marked.problems) console.log(`  ${p}`);
    } catch (err) {
      faults++;
      console.log(`${file}: ${err.message}`);
    }
  }
  console.log(`${byFile.size} planches marquées dans ${outDir}, ${faults} points à voir.`);
  if (faults) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
