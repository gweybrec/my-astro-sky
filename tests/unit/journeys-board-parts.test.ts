import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  boardsShowing,
  namesOn,
  parseBoard,
  partsChanged,
  piecesOf,
  stylesChanged,
} from '../journeys/lib/board-parts.mjs';

const page = (body: string, style = '') =>
  `<html><head><title>x</title></head><body><x-dc><helmet><style>${style}</style></helmet>${body}</x-dc></body></html>`;
const bar = (svg = 'a', search = '') =>
  `<header class="mob-bar" data-piece="context-bar">${search}<button class="mob-icon-btn" aria-label="x" data-piece="topbar-button" data-key="targets.random"><svg><path d="${svg}"></svg></button></header>`;
const row = (name: string, cls = 'mob-row') =>
  `<div class="${cls}" data-piece="row" data-record="1"><b>${name}</b><br><span data-piece="rating" class="r">3</span></div>`;
const board = (title: string, html: string, canvas = 'phone') => ({
  title,
  canvas,
  app: canvas === 'desktop' ? 'desktop' : 'phone',
  html,
  pieces: piecesOf(parseBoard(html)),
});
const changes = (a: string, b: string) =>
  partsChanged(a, b).parts.map((p: { what: string; id: string }) => `${p.what} ${p.id}`);

describe('what changed on a board', () => {
  it('names the piece whose own drawing changed, not what holds it', () => {
    const at = page(bar() + row('M31'));
    expect(changes(at, page(bar('b') + row('M31')))).toEqual([
      'changed topbar-button:targets.random',
    ]);
    expect(changes(at, at)).toEqual([]);
    // Test data, names for screen readers: the same drawing.
    expect(changes(at, page(bar().replace('"x"', '"y"') + row('M42') + row('M51')))).toEqual([]);
    expect(changes(at, page(bar() + row('M31', 'mob-row mob-row--tall')))).toEqual([
      'changed row in screen',
    ]);
  });

  it('tells an added or removed piece once, what it holds with it', () => {
    const search = `<div data-piece="search" data-key="targets.search"><i data-piece="rating"></i></div>`;
    expect(changes(page(bar()), page(bar('a', search)))).toEqual(['added search:targets.search']);
    expect(changes(page(bar('a', search)), page(bar()))).toEqual(['removed search:targets.search']);
  });

  it('finds the piece a rule of its own styles is for, and says what no mark names', () => {
    const at = (style: string, more = '') => page(bar() + more, style);
    expect(changes(at('.mob-icon-btn{top:0}'), at('.mob-icon-btn{top:1px}'))).toEqual([
      'changed topbar-button:targets.random',
    ]);
    const { parts, untold } = partsChanged(at('.x{top:0}'), at('.x{top:1px}', '<hr>'));
    expect(parts).toEqual([]);
    expect(untold).toHaveLength(2);
  });
});

describe('the other boards showing a changed part', () => {
  const old = page(bar());
  const now = page(bar('b'));
  const boards = [
    board('same', page(bar() + row('M31'))),
    board('sideways', page(bar('c')), 'landscape'),
    board('done', now),
    board(
      'desk',
      page(`<button data-piece="button" data-key="targets.random">x</button>`),
      'desktop',
    ),
    board('none', page(row('M31'))),
  ];
  const found = (part: object) =>
    boardsShowing(part, 'phone', boards).map(
      (f: { board: { title: string }; how: string }) => `${f.board.title}: ${f.how}`,
    );

  it('on the three canvases, with whether they follow already', () => {
    expect(found(partsChanged(old, now).parts[0])).toEqual([
      'same: before',
      'sideways: otherwise',
      'done: after',
      'desk: key',
    ]);
  });

  it('for a part added: those with what holds it, without it', () => {
    const held = `<header data-piece="sheet" data-key="s"></header>`;
    const more = held.replace('</', '<i data-piece="badge" data-key="k"></i></');
    const [part] = partsChanged(page(held), page(more)).parts;
    const others = [board('a', page(held)), board('b', page(more)), board('c', page(bar()))];
    expect(boardsShowing(part, 'phone', others).map((f: { how: string }) => f.how)).toEqual([
      'without',
      'after',
    ]);
  });
});

describe('what a board is drawn with', () => {
  it('its classes, keys and tags, and how many sheets are open', () => {
    const { names, sheets } = namesOn(`<ion-item class="a b" data-key="k.l" data-piece="sheet">`);
    expect([...names].sort()).toEqual(['<ion-item', 'a', 'b', 'k.l']);
    expect(sheets).toBe(1);
    expect(namesOn('<p>').sheets).toBeNull();
  });
});

describe('a changed style of a canvas', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'boards-'));
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('names the rules that differ, and the boards drawn with them', () => {
    const write = (version: string, text: string) => {
      fs.mkdirSync(path.join(dir, version, 'ds'), { recursive: true });
      fs.writeFileSync(path.join(dir, version, 'ds/a.css'), text);
      return path.join(dir, version);
    };
    const a = write('a', `.mob-bar { top: 0 } .mob-row { top: 0 } :root { --x: 1 }`);
    const b = write('b', `.mob-bar { top: 1px } .mob-row { top: 0 } :root { --x: 2 }`);
    const [{ file, rules, untold }] = stylesChanged(a, b);
    expect(file).toBe('ds/a.css');
    expect(rules.map((r: { name: string }) => r.name)).toEqual(['.mob-bar']);
    expect(rules[0].on(board('x', page(bar())))).toBe(true);
    expect(rules[0].on(board('x', page(row('M31'))))).toBe(false);
    expect(untold).toHaveLength(1);
    expect(stylesChanged(a, a)).toEqual([]);
  });
});
