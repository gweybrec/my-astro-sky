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
import { DESK } from './desk-board-kinds.mjs';
import { pieceTexts } from '../tests/journeys/lib/piece-label.mjs';
import { BOARDS_DIR, CANVASES } from './boards-copy.mjs';

/** How long the app's dump keeps a piece's words: a longer text is cut there. */
const NAME_LENGTH = 80;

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
  ['.mob-pager-dots', 'pager-dots'],
  ['.mob-sheet-footer, .mob-footer', 'sheet-footer'],
  ['.mob-dialog', 'dialog'],
  ['.toast', 'toast'],
  ['.mob-icon-btn', (el) => (el.closest('.mob-topbar') ? 'topbar-button' : 'icon-button')],
  // A search box's clear button, drawn beside it (PhoneSearch).
  ['.mob-search-clear', 'icon-button'],
  ['.mob-fab', 'floating-button'],
  ['.mob-seg-btn', 'segment'],
  ['.mob-swatch-btn', 'swatch-button'],
  ['.mob-btn', 'button'],
  ['.mob-live-card', 'live-card'],
  // The boards of the statistics draw a catalogue's count with a class of their own.
  // ... and a progress dialog its bar without any (PhoneProgressDialog).
  ['.mob-progress-row, .stat-cat, .mob-dialog > [role="progressbar"]', 'progress-row'],
  // ... and an object of a catalogue too.
  ['.cat-obj', 'row'],
  ['.mob-slider-row', 'slider-row'],
  ['.mob-stepper-row', 'stepper-row'],
  [
    '.mob-row',
    (el) => {
      const own = (selector) =>
        [...el.querySelectorAll(selector)].some((x) => x.parentElement.closest('.mob-row') === el);
      // A live card drawn without its class (the landscape boards): the only row with a page's title.
      if (own('.mob-row-title.m-title')) return 'live-card';
      if (own('.mob-switch')) return 'switch-row';
      if (own('.mob-check')) return 'check-row';
      if (el.matches('.mob-row--region') || own('.mob-radio')) return 'choice-row';
      if (el.hasAttribute('aria-expanded')) return 'group-row';
      return 'row';
    },
  ],
  ['.mob-drag', 'drag-handle'],
  ['.mob-chip', 'chip'],
  ['.mob-search', 'search'],
  ['.mob-field', 'field'],
  // A native list on a board where the app has a field button that opens its choices: a dropdown button.
  ['.mob-select', 'button'],
  // A credit (Réglages, crédits des données) and its links, the licence drawn as a badge.
  ['.mob-credit', 'credit'],
  ['.mob-link, .mob-credit-links > .mob-badge', 'link'],
  ['.mob-badge', 'badge'],
  ['.mob-facts', 'facts'],
  ['.mob-fact', 'fact'],
  ['.mob-rating', 'rating'],
  ['.mob-empty', 'empty'],
  ['.mob-helper', 'helper'],
  ['.mob-alt-chart', 'chart'],
  ['.mob-map', 'map'],
  ['.mob-stage', 'photo'],
  // A line of controls repeated per item, named by its place among the lines of its look (piece-kinds `position`).
  ['.mob-integration, .mob-field-row, .mob-type-row, .mob-when-row, .mob-add-row', 'line'],
  // The older card writes its object under the picture: the card is the two together.
  ['.mob-photo:has(> .mob-photo-tile)', 'photo-tile'],
  ['.mob-photo-card', 'photo-tile'],
  ['.mob-photo-tile', (el) => (el.parentElement?.matches('.mob-photo') ? null : 'photo-tile')],
  ['.mob-section-header', 'section-header'],
];

export function kindOf(el) {
  for (const [selector, kind] of RULES)
    if (el.matches(selector)) return typeof kind === 'function' ? kind(el) : kind;
  return null;
}

// What a user can press or type in: on a board, each must be a piece or inside one that is no holder.
const CONTROLS = 'button, input, select, textarea, [role=button], [role=radio], [role=switch]';
const HOLDERS = ['tab-bar', 'context-bar', 'sheet', 'sheet-footer', 'dialog', 'facts', 'line'];

/** What marks the phone's boards: its list, its classes. The desktop's boards have their own (desk-board-kinds.mjs). */
const PHONE = { kinds: PIECE_KINDS, kindOf, holders: HOLDERS };

// Curly and straight apostrophes are one: a board may write "l'une" where the translation writes "l’une".
const fold = (s) =>
  String(s ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/[\u2018\u2019]/g, "'")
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
  // A text followed by an item's number ("Supprimer la ligne d'intégration 1", the board's name for one line's button):
  // that text's key, before a looser pattern that would also fit another text ("Supprimer {name}").
  const numbered = text.match(/^(.*\S) \d+$/);
  if (numbered && exact.has(numbered[1])) return exact.get(numbered[1]);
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
  // The second piece of one text in one holder is named `key#2` (piece-kinds): its key is the text's. So is the second
  // of one value ("Remplacer" under each setup, `replace#2`), which has no key.
  const id = p.id.replace(/#\d+$/, '');
  return id === p.value || id === p.record ? null : id;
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
    if (!['map', 'photo'].includes(at.getAttribute('data-piece')))
      kinds.unshift(at.getAttribute('data-piece'));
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
 * Names the pieces of a desktop board from the app's screen, in order: the boards were taken from the app's own page, so
 * where a kind has as many pieces at a place on both sides, with the same words one by one, each is the app's piece of
 * the same rank. `named`: those already named. Returns those it names; the others are named one by one, by their words.
 */
export function nameInOrder(pieces, app, named = new Set()) {
  const groups = new Map();
  for (const el of pieces) {
    const at = `${piecePath(el)}|${el.getAttribute('data-piece')}`;
    groups.set(at, [...(groups.get(at) ?? []), el]);
  }
  const bare = (t) => fold(t).replace(/\s/g, '');
  const done = [];
  for (const [at, all] of groups) {
    let theirs = app.filter((p) => `${p.path}|${p.kind}` === at);
    let els = all;
    // A window over a window (an identify window over the photo editor), which the board may not draw whole: what is
    // in the top window, named after the app's top window.
    if (theirs.length !== els.length) {
      const top = app.findLastIndex((p) => p.kind === 'dialog' && p.path === '');
      const over = pieces.findLast((x) => x.getAttribute('data-piece') === 'dialog');
      if (top > 0 && over) {
        const inTop = new Set(app.slice(top));
        theirs = theirs.filter((p) => inTop.has(p));
        els = els.filter((el) => el !== over && el.closest('[data-piece="dialog"]') === over);
      }
    }
    const alike = (el, i) => {
      // What holds others by its first words, its label: the app's line also holds its closed lists, a board does not.
      if (DESK.holders.includes(el.getAttribute('data-piece'))) {
        const first = [el, ...el.querySelectorAll('*')]
          .flatMap((x) => [...x.childNodes])
          .find((n) => n.nodeType === 3 && n.textContent.trim());
        const label = bare(first?.textContent);
        return !!label && (theirs[i].texts ?? []).some((t) => bare(t).startsWith(label));
      }
      const texts = pieceTexts(el).map(bare);
      const of = (theirs[i].texts ?? []).map(bare);
      // The app's texts are kept to their first 80 letters.
      return (
        (!texts.length && !of.length) || of.some((t) => t && texts.some((x) => x.startsWith(t)))
      );
    };
    if (els.some((el) => named.has(el))) continue;
    if (theirs.length !== els.length || !els.every(alike)) continue;
    els.forEach((el, i) => {
      const p = theirs[i];
      if (p.value !== null) el.setAttribute('data-value', p.value);
      if (p.record) el.setAttribute('data-record', p.record);
      if (appKey(p)) el.setAttribute('data-key', appKey(p));
      done.push(el);
    });
  }
  return done;
}

/**
 * Marks one board. `desk`: a board of the desktop, with the desktop's own list and classes. `appPieces`: the app's pieces on the screens this board draws, then on every screen (the first
 * that names a text decides). Returns the marked source and what could not be named.
 */
export function markBoard(source, { appPieces, texts, objects, desk = false }) {
  const {
    kinds: KINDS,
    kindOf: kindOfPiece,
    holders,
    scope = () => true,
    unseen = () => false,
  } = desk ? DESK : PHONE;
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
    if (el.closest('[aria-hidden="true"]') || !scope(el)) continue;
    const kind = kindOfPiece(el);
    if (!kind) continue;
    el.setAttribute('data-piece', kind);
    // Out of sight in a closed fold: a piece all the same, as in the app, so what it holds is not its holder's own; it
    // is neither named nor compared.
    if (unseen(el)) continue;
    pieces.push(el);
  }
  // From its own screen, then from those it is reached through: what a closed fold hides is shown there.
  const named = new Set();
  if (desk)
    for (const group of appPieces.slice(0, -1))
      for (const el of nameInOrder(pieces, group, named)) named.add(el);
  const describe = (el) =>
    `${el.getAttribute('data-piece') ?? el.localName} « ${(pieceTexts(el)[0] ?? '').slice(0, 40)} »`;

  for (const el of pieces) {
    const kind = el.getAttribute('data-piece');
    const sources = KINDS[kind].id;
    if (sources.includes('kind') || named.has(el)) continue;
    const modifier = [...el.classList].find((c) => c.startsWith('mob-badge--'));
    // A badge of a kind (its class): its kind is its value. One without (a filter's): named as any piece, by the
    // record of the app's badge of the same name.
    if (kind === 'badge' && modifier) {
      // Its key only where the app's badges of that kind have one (a warning, not a type or a constellation, which
      // show data).
      const value = modifier.slice('mob-badge--'.length);
      el.setAttribute('data-value', value);
      const keyed = appPieces.some((group) =>
        group.some((p) => p.kind === 'badge' && p.value === value && appKey(p)),
      );
      const text = pieceTexts(el)[0] ?? '';
      const all = keyed ? keysOfText(text, texts) : [];
      // Of a text with several keys, the one the app's badges of that kind use.
      const used = all.filter((k) =>
        appPieces.some((g) =>
          g.some((p) => p.kind === 'badge' && p.value === value && appKey(p) === k),
        ),
      );
      const keys = all.length > 1 && used.length ? used : all;
      // Data the app shows in a badge of that kind with no key (a supernova's type "SN Ia", an object's type
      // "Nébuleuse en émission" beside the comet's "Ajusté"): no key, though its words may be a translation's.
      const keyless = appPieces.some((group) =>
        group.some(
          (p) => p.kind === 'badge' && p.value === value && !appKey(p) && p.texts?.includes(text),
        ),
      );
      if (keyless) continue;
      if (keys.length === 1) el.setAttribute('data-key', keys[0]);
      else if (keyed)
        problems.push(
          `${describe(el)} : ${keys.length ? `texte de plusieurs clés (${keys.join(', ')})` : 'sans clé'}`,
        );
      continue;
    }
    const names = pieceTexts(el);
    // An object of a catalogue ("NGC 7000", which a catalogue's name would name): always a record.
    if (el.matches('.cat-obj')) {
      el.setAttribute('data-record', names[0]);
      continue;
    }
    // The button clearing a search, whatever the board calls it ("Effacer").
    if (
      el.matches('.mob-search-clear') &&
      appPieces.some((g) => g.some((p) => appKey(p) === 'mobile.sky.searchClear'))
    ) {
      el.setAttribute('data-key', 'mobile.sky.searchClear');
      continue;
    }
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
    // Marked before, its records are places already (`data-record="2"`): it keeps its place, counted again below. Its
    // words may be another row's too (two photos of one object).
    if (!learned && /^\d+$/.test(prior ?? '') && sources.includes('record')) {
      const listed = (p) => p.kind === kind && (p.path === undefined || p.path === path);
      if (appPieces.some((g) => g.some((p) => listed(p) && p.record))) {
        el.setAttribute('data-record', prior);
        continue;
      }
    }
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
          // Rows of records and a row of the interface with the same words ("Fenêtre d'observation", a window and the
          // row adding one): on a board marked before, the one without a record is the interface's.
          const keyed = same.filter((p) => !p.record);
          if (
            !prior &&
            keyed.length &&
            new Set(keyed.map((p) => JSON.stringify([appKey(p), p.value]))).size === 1 &&
            pieces.some(
              (x) =>
                x !== el &&
                x.getAttribute('data-piece') === kind &&
                piecePath(x) === path &&
                priorRecord.get(x),
            )
          ) {
            learned = keyed[0];
            break find;
          }
          if (ways.size > 1) {
            // Several of the app's other screens: the one of that name on this screen, wherever it sits (a button the
            // board draws in a footer, the app not).
            const here = appPieces[0].filter(
              (p) => p.kind === kind && p.texts?.some((t) => bare(t) === name),
            );
            if (
              new Set(here.map((p) => JSON.stringify([appKey(p), p.value, p.record]))).size === 1
            ) {
              learned = here[0];
              break find;
            }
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
    // Else, on the desktop, the one piece of this kind and place on this screen with the same words and other figures:
    // "Heure UTC 20:41:23" on the board is the app's "Heure UTC 20:30:06" (a running clock, without a key on its board).
    if (!learned && desk) {
      const still = (s) => bare(s).replace(/\d+/g, '#');
      const whole = names.map(still).filter((n) => n.includes('#') && /\p{L}/u.test(n));
      const same = appPieces[0].filter(
        (p) =>
          p.kind === kind &&
          (p.path === undefined || p.path === path) &&
          p.texts?.some((t) => {
            const app = still(t);
            return whole.some((n) => (t.length < NAME_LENGTH ? n === app : n.startsWith(app)));
          }),
      );
      const ways = new Set(same.map((p) => JSON.stringify([appKey(p), p.value, p.record])));
      if (ways.size === 1) learned = same[0];
    }
    // Else a search box alone on the board and on the app's screen at this place: the same box, whatever its label
    // says (the board's "Rechercher étoile ou DSO", the app's placeholder with its "…").
    if (!learned && kind === 'search') {
      const onBoard = pieces.filter(
        (x) => x.getAttribute('data-piece') === kind && piecePath(x) === path,
      );
      const here = appPieces[0].filter(
        (p) => p.kind === kind && (p.path === undefined || p.path === path),
      );
      if (onBoard.length === 1 && here.length === 1) learned = here[0];
    }
    if (learned) {
      if (learned.value !== null) el.setAttribute('data-value', learned.value);
      if (learned.record) el.setAttribute('data-record', learned.record);
      if (appKey(learned)) el.setAttribute('data-key', appKey(learned));
      continue;
    }
    // Else an item of a list the app names by its own words (a result "(1685) Toro", a header row "NAXIS2", a label
    // chip): where the app's pieces of this kind and place each carry a record that one of their texts shows, the
    // board's piece takes its first text as its record, before a key its button's words would give every row alike.
    // Not for an interface text nor a catalogue object (named below by the object).
    if (sources.includes('record')) {
      const first = fold(
        [...el.querySelectorAll('*')].find(
          (x) =>
            !x.children.length &&
            fold(x.textContent) &&
            x.parentElement.closest('[data-piece]') === el &&
            !x.closest('[aria-hidden="true"]'),
        )?.textContent,
      );
      const listed = (p) => p.kind === kind && (p.path === undefined || p.path === path);
      const group = first ? appPieces.find((g) => g.some((p) => listed(p) && p.record)) : null;
      const showsRecord = (p) =>
        !!p.record &&
        (p.texts ?? []).some(
          (t) => t === p.record || t.startsWith(p.record) || t.endsWith(` ${p.record}`),
        );
      if (
        group &&
        !texts.exact.has(first) &&
        ![...el.querySelectorAll('*')].some(
          (x) => !x.children.length && objects.has(fold(x.textContent)),
        ) &&
        group.filter((p) => listed(p) && !appKey(p)).every(showsRecord)
      ) {
        el.setAttribute('data-record', first);
        continue;
      }
    }
    if (sources.includes('key')) {
      let keys = [];
      for (const name of names) {
        keys = keysOfText(name, texts);
        if (keys.length) break;
      }
      // A row without a title ("Date passée", its sentence, its buttons): its whole text is no translation, its own
      // sentence is, when the app names a row by it.
      if (!keys.length && kind === 'row' && !el.querySelector('.mob-row-title')) {
        const own = [...el.querySelectorAll('*')].filter(
          (x) => !x.children.length && x.parentElement.closest('[data-piece]') === el,
        );
        const named = own
          .filter((x) => !x.hasAttribute('data-piece'))
          .flatMap((x) => keysOfText(fold(x.textContent), texts))
          .filter((k) => appPieces.some((g) => g.some((p) => p.kind === kind && appKey(p) === k)));
        if (new Set(named).size === 1) keys = [named[0]];
      }
      if (keys.length > 1) {
        // The key the app uses for this kind of piece, on this screen first; else the only one of them the app uses
        // at all (the edit page's "Observatoire" button names the fact the board shows and the app's test photo has
        // not). Two of them used elsewhere (a row's "Identifier des supernovae" and a page title's): none is guessed.
        let settled = false;
        for (const group of appPieces) {
          const used = keys.filter((k) => group.some((p) => p.kind === kind && appKey(p) === k));
          if (used.length) {
            keys = used;
            settled = true;
            break;
          }
        }
        if (!settled) {
          const used = keys.filter((k) => appPieces.some((g) => g.some((p) => appKey(p) === k)));
          if (used.length === 1) keys = used;
        }
      }
      // Named by data in the app (a sheet titled with its plan's name, "Nuit d'hiver"), where the board shows the same
      // data in words a translation makes ("Nuit du 2026-10-03"): the app's record, when no piece of that kind has
      // that key in the app and this screen has one such piece here, the board too.
      if (keys.length === 1 && sources.includes('record') && !texts.exact.has(fold(names[0]))) {
        const here = appPieces[0].filter((p) => p.kind === kind && p.path === path);
        const alone = !pieces.some(
          (x) => x !== el && x.getAttribute('data-piece') === kind && piecePath(x) === path,
        );
        const inApp = appPieces.some((g) =>
          g.some((p) => p.kind === kind && appKey(p) === keys[0]),
        );
        if (alone && !inApp && here.length === 1 && here[0].record && !appKey(here[0])) {
          el.setAttribute('data-record', here[0].record);
          continue;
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

  // A piece the words cannot name (several texts of the app say "Supprimer", a button's old name), alone of its kind at
  // its place on the board: the one piece of that kind and place of the app's screen no other board piece is, when
  // there is just one. Only a piece named by its text's key; what differs between the two is the comparison's to say.
  const unnamed = new Set(pieces.filter((x) => !pieceIdOf(x, KINDS)));
  for (const el of pieces) {
    const kind = el.getAttribute('data-piece');
    if (!KINDS[kind].id.includes('key') || pieceIdOf(el, KINDS)) continue;
    const path = piecePath(el);
    const alike = (x) => x.getAttribute('data-piece') === kind && piecePath(x) === path;
    let beside = pieces.filter((x) => x !== el && alike(x));
    let there = appPieces[0].filter((p) => p.kind === kind && p.path === path);
    if (beside.some((x) => unnamed.has(x))) {
      // Rows of a list, each with such a piece unnamed (a filter the board shows without its ✕): within its own row,
      // the app's row at the same place among the rows holding this kind of piece, when both have as many.
      const holderOf = (x) => x.parentElement?.closest('[data-piece]') ?? null;
      const holder = holderOf(el);
      const holders = [...new Set(pieces.filter(alike).map(holderOf))];
      const appHolders = [...new Set(there.map((p) => p.holderId))];
      if (!holder || holders.length < 2 || holders.length !== appHolders.length) continue;
      beside = beside.filter((x) => holderOf(x) === holder);
      if (beside.some((x) => !pieceIdOf(x, KINDS))) continue;
      there = there.filter((p) => p.holderId === appHolders[holders.indexOf(holder)]);
    }
    const taken = new Set(beside.map((x) => pieceIdOf(x, KINDS)));
    const isFree = (p) => appKey(p) && !taken.has(p.id);
    let free = new Map(there.filter(isFree).map((p) => [p.id, p]));
    // Several: the one between the same two neighbours as on the board (a header with an older title, before the
    // "Horizon" one).
    if (free.size > 1) {
      const order = pieces.filter((x) => x === el || beside.includes(x));
      const i = order.indexOf(el);
      const inApp = (x) => there.findIndex((p) => p.id === pieceIdOf(x, KINDS));
      const before =
        order
          .slice(0, i)
          .map(inApp)
          .findLast((n) => n >= 0) ?? -1;
      const after =
        order
          .slice(i + 1)
          .map(inApp)
          .find((n) => n >= 0) ?? there.length;
      free = new Map(
        there
          .slice(before + 1, Math.max(before + 1, after))
          .filter(isFree)
          .map((p) => [p.id, p]),
      );
    }
    if (free.size !== 1) continue;
    const [p] = free.values();
    if (p.value !== null) el.setAttribute('data-value', p.value);
    el.setAttribute('data-key', appKey(p));
    const said = `${describe(el)} : `;
    for (let i = problems.length - 1; i >= 0; i--)
      if (problems[i].startsWith(said)) problems.splice(i, 1);
  }

  // The pieces of a line, or of a row with steps, the board names otherwise (its fields "Nombre de poses, ligne 1", its
  // buttons "Moins" and "Plus"): as many of a kind, unnamed,
  // as the app's line of the same id (on the nearest screen that has it) holds of that kind and the board has not
  // named, each takes the name of the app's piece in the same order.
  for (const line of pieces.filter((el) =>
    ['line', 'stepper-row'].includes(el.getAttribute('data-piece')),
  )) {
    const lineKind = line.getAttribute('data-piece');
    const lineId = pieceIdOf(line, KINDS);
    const inside = pieces.filter((el) => el.parentElement.closest('[data-piece]') === line);
    const group = appPieces.find((g) => g.some((p) => p.kind === lineKind && p.id === lineId));
    if (!group) continue;
    for (const kind of new Set(inside.map((el) => el.getAttribute('data-piece')))) {
      const ofKind = inside.filter((el) => el.getAttribute('data-piece') === kind);
      const named = new Set(ofKind.map((el) => pieceIdOf(el, KINDS)).filter(Boolean));
      const mine = ofKind.filter((el) => !pieceIdOf(el, KINDS));
      const theirs = group.filter(
        (p) =>
          p.kind === kind && p.holder === lineKind && p.holderId === lineId && !named.has(p.id),
      );
      if (!mine.length || theirs.length !== mine.length) continue;
      mine.forEach((el, i) => {
        const p = theirs[i];
        if (p.value !== null) el.setAttribute('data-value', p.value);
        if (p.record) el.setAttribute('data-record', p.record);
        if (appKey(p)) el.setAttribute('data-key', appKey(p));
      });
    }
  }

  // A row among rows that each show a record (a list of a page the app does not show here: the plan's objects to put in
  // order), with no text of the app: it shows a record too, its own words. So does a chip among such chips, a photo's
  // card (never anything else), and a row where every row of the app's screen at this place shows one.
  for (const el of pieces) {
    const kind = el.getAttribute('data-piece');
    if (!['row', 'chip', 'photo-tile'].includes(kind) || pieceIdOf(el, KINDS)) continue;
    const path = piecePath(el);
    const text = pieceTexts(el)[0] ?? '';
    const there = appPieces[0]?.filter((p) => p.kind === kind && p.path === path) ?? [];
    if (text && (kind === 'photo-tile' || (there.length && there.every((p) => p.record)))) {
      el.setAttribute('data-record', text);
      const said = `${describe(el)} : `;
      for (let i = problems.length - 1; i >= 0; i--)
        if (problems[i].startsWith(said)) problems.splice(i, 1);
      continue;
    }
    const beside = pieces.filter(
      (x) =>
        x !== el &&
        x.getAttribute('data-piece') === kind &&
        piecePath(x) === path &&
        x.className === el.className &&
        x.hasAttribute('data-record'),
    );
    if (!beside.length || !text) continue;
    if (kind === 'row' && keysOfText(text, texts).length) continue;
    el.setAttribute('data-record', text);
  }

  // A drag handle moves the row beside it: it is named by that row's record, as in the app (PhoneReorderList).
  for (const el of pieces.filter((x) => x.getAttribute('data-piece') === 'drag-handle')) {
    const row = [...el.parentElement.children].find(
      (x) => x !== el && x.getAttribute('data-piece') === 'row' && x.getAttribute('data-record'),
    );
    if (row) el.setAttribute('data-record', row.getAttribute('data-record'));
  }

  // What the comparison will read: every piece named, no id twice in one holder, no control left out. Two pieces of
  // one holder given one name (a card whose title is also a row's) lose it both: which one the app's piece is cannot
  // be told, and a wrong pair would carry one's content onto the other.
  const placed = new Map();
  for (const el of pieces) {
    const id = pieceIdOf(el, KINDS);
    if (!id) {
      problems.push(`${describe(el)} : sans id`);
      continue;
    }
    // A photo's card or a catalogue's object is a record, named by its place below: two alike are two records.
    if (el.matches('[data-piece="photo-tile"], .cat-obj')) continue;
    const holder = el.parentElement.closest('[data-piece]');
    const at = `${holder ? pieces.indexOf(holder) : -1}|${el.getAttribute('data-piece')}|${id}`;
    placed.set(at, [...(placed.get(at) ?? []), el]);
  }
  for (const same of placed.values())
    // A choice given under two items with the same words ("Remplacer" for each setup) keeps its value.
    if (
      same.length > 1 &&
      !(
        same[0].getAttribute('data-piece') === 'choice-row' &&
        new Set(same.map((el) => el.textContent.trim())).size === 1
      )
    )
      for (const el of same) {
        problems.push(
          `${describe(el)} : id « ${pieceIdOf(el, KINDS)} » deux fois au même endroit, retiré`,
        );
        for (const a of ['data-key', 'data-value', 'data-record']) el.removeAttribute(a);
      }
  for (const el of doc.querySelectorAll(CONTROLS)) {
    if (el.closest('[aria-hidden="true"]') || !scope(el) || unseen(el)) continue;
    const piece = el.closest('[data-piece]');
    if (piece && (piece === el || !holders.includes(piece.getAttribute('data-piece')))) continue;
    problems.push(`<${el.localName}.${[...el.classList].slice(0, 2).join('.')}> sans marque`);
  }

  // A record is marked by its place, never by its data: a board's marks name no test data (a filter, an object, a
  // seeded id), which a real record would replace. Its rank among the records of its kind in its holder (pieceIdOf).
  const ranks = [...doc.querySelectorAll('[data-record]')].map((el) => {
    const kind = el.getAttribute('data-piece');
    const rank = kind ? pieceIdOf(el, { [kind]: { id: ['record'] } }, { records: 'position' }) : '';
    return [el, rank];
  });
  for (const [el, rank] of ranks)
    if (rank) el.setAttribute('data-record', rank);
    else el.removeAttribute('data-record');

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

/**
 * The app's pieces a board's pieces are named from, nearest first: the screens it draws, then the screens they are
 * opened from (a board draws the page under a sheet: the edit page's "Annuler" is that page's, not another screen's
 * of the same words), then every screen.
 */
export function piecesToNameFrom(drawn, dump, fromOf) {
  const groups = [drawn.flatMap((s) => s.pieces)];
  const seen = new Set(drawn.map((s) => s.id));
  for (
    let at = drawn.map((s) => fromOf.get(s.id));
    at.some(Boolean);
    at = at.map((id) => fromOf.get(id))
  ) {
    const here = at.filter((id) => id && dump[id] && !seen.has(id));
    for (const id of here) seen.add(id);
    if (here.length) groups.push(here.flatMap((id) => dump[id].pieces));
  }
  groups.push(Object.values(dump).flatMap((s) => s.pieces));
  return groups;
}

async function main() {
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
  const map = await import(
    `../tests/journeys/maps/${canvas === 'desktop' ? 'desktop' : 'phone'}.mjs`
  );
  const fromOf = new Map(map.states.map((s) => [s.id, s.from]));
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
    byFile.get(file).push({ ...state, id });
  }
  let faults = 0;
  for (const [file, drawn] of byFile) {
    // `--from`: boards to start from (just given the test data) in place of the copy's.
    const fromFile = from && path.join(from, 'project', file);
    const source = fs.readFileSync(
      fromFile && fs.existsSync(fromFile) ? fromFile : path.join(project, file),
      'utf8',
    );
    const appPieces = piecesToNameFrom(drawn, dump, fromOf);
    try {
      const marked = markBoard(source, {
        appPieces,
        texts,
        objects,
        desk: canvas === 'desktop',
      });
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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main();
