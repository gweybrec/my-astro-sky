import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { importersOf } from '../journeys/lib/affected.mjs';
import {
  aboveThePage,
  changedSince,
  changedUnder,
  chooseToOpen,
  createBoardInputs,
  createInputs,
  createReadings,
  drawnBy,
  flatTexts,
  keysNamed,
} from '../journeys/lib/readings.mjs';

const page = 'apps/mobile/src/pages/TargetsPage.vue';
const sheet = 'apps/mobile/src/pages/targets/SortSheet.vue';
const row = 'apps/mobile/src/components/PhoneRow.vue';
const sort = 'packages/core/src/targets/sort.ts';
const theme = 'apps/mobile/src/theme/tokens.css';
const sources: Record<string, string> = {
  [page]: `<script setup>import PhoneRow from '../components/PhoneRow.vue';</script><template><div>{{ t('targets.title') }}</div></template>`,
  [sheet]: `<script setup>import { LABELS } from '@myastrosky/core/targets/sort';</script><template><p /></template>`,
  [row]: `<template><div class="row"></div></template>`,
  [sort]: `export const LABELS = ['targets.sort.name'];`,
  [theme]: `:root { --a: red; }`,
  'tests/journeys/scenarios/demo.mjs': `import { api } from '../lib/seed.mjs';\nexport const replay = ['horizon.json'];`,
  'tests/journeys/scenarios/other.mjs': `export const seed = 1;`,
  'tests/journeys/lib/seed.mjs': `export const api = 1;`,
  'tests/journeys/replay/horizon.json': `{}`,
  'lib/reader.mjs': `read();`,
};
const texts = { targets: { title: 'Cibles', sort: { name: 'Nom' }, other: 'Autre' } };
const states = [
  { id: 'targets', code: page, scenario: 'demo', steps: [{ click: 'Cibles' }] },
  { id: 'targets.sort', from: 'targets', code: sheet, scenario: 'demo', steps: [{ click: 'Tri' }] },
  { id: 'alone', code: sheet, scenario: 'other' },
];

/** The inputs of every state, with some files, texts or states replaced. */
function inputs(change: { files?: object; texts?: object; states?: typeof states } = {}) {
  const now: Record<string, string> = { ...sources, ...change.files };
  const list = change.states ?? states;
  const files = Object.keys(now).filter((f) => /^(apps|packages)\//.test(f));
  const read = (f: string) => now[f];
  const of = createInputs({
    app: 'phone',
    graph: { files, importers: importersOf(files, read, (f: string) => f in now), read },
    chain: (s: (typeof states)[0]) => (s.from ? [list.find((x) => x.id === s.from)!, s] : [s]),
    exists: (f: string) => f in now,
    read,
    texts: flatTexts(change.texts ?? texts),
    readers: ['lib/reader.mjs'],
  });
  return new Map(list.map((s) => [s.id, of(s)]));
}
const before = inputs();
/** What changed on each state that must be opened again. */
const reopened = (change: Parameters<typeof inputs>[0]) => {
  const out: Record<string, string[]> = {};
  for (const [id, now] of inputs(change)) {
    const changed = changedSince(now, before.get(id));
    if (changed?.length) out[id] = changed;
  }
  return out;
};

describe('what makes a screen read again', () => {
  it('nothing when nothing changed, nor for a comment or the layout of a source', () => {
    expect(reopened({})).toEqual({});
    expect(
      reopened({
        files: { [row]: `<!-- a row -->\n<template>\n  <div class="row"></div>\n</template>` },
      }),
    ).toEqual({});
    expect(drawnBy(`// why\nconst a = 'http://b';`)).toBe(`const a = 'http://b';`);
  });

  it('a component it uses: the screens that show it, not the sheets over them', () => {
    const files = { [row]: `<template><div class="line"></div></template>` };
    expect(reopened({ files })).toEqual({ targets: [`code:${row}`] });
    // The sheet knows the page under it changed, and is then compared without it.
    const now = inputs({ files });
    expect(changedUnder(now.get('targets.sort'), before.get('targets.sort'))).toBe(true);
    expect(changedUnder(now.get('alone'), before.get('alone'))).toBe(false);
  });

  it('a text, by its whole key, even named by the logic it uses', () => {
    expect(reopened({ texts: { targets: { ...texts.targets, other: 'x' } } })).toEqual({});
    expect(
      reopened({ texts: { targets: { ...texts.targets, sort: { name: 'Par nom' } } } }),
    ).toEqual({ 'targets.sort': ['text:targets.sort.name'], alone: ['text:targets.sort.name'] });
    const all = flatTexts({ a: { b: { x: '1', y: '2' }, c: '3' } });
    expect([...keysNamed("t(`a.b.${k}`) + t('a.c') + 'a.d'", all)]).toEqual([
      'a.b.x',
      'a.b.y',
      'a.c',
    ]);
  });

  it('its test data, its steps and those before it, a shared style, the code that reads it', () => {
    const answers = 'tests/journeys/replay/horizon.json';
    expect(Object.keys(reopened({ files: { [answers]: '[1]' } }))).toEqual([
      'targets',
      'targets.sort',
    ]);
    expect(
      reopened({
        states: [{ ...states[0], steps: [{ click: 'Plans' }] }, states[1], states[2]],
      }),
    ).toEqual({ targets: ['way'], 'targets.sort': ['way'] });
    expect(Object.keys(reopened({ files: { [theme]: ':root { --a: blue; }' } }))).toHaveLength(3);
    expect(Object.keys(reopened({ files: { 'lib/reader.mjs': 'read(2);' } }))).toHaveLength(3);
  });

  it('a mark: the reading names the pieces by them; a commit of marks only draws the same screen', () => {
    const marked = `<template><div v-piece="'row'" :data-record="p.id" class="row"></div></template>`;
    expect(Object.keys(reopened({ files: { [row]: marked } }))).toEqual(['targets']);
    expect(drawnBy(marked, { marks: false })).toBe(drawnBy(sources[row], { marks: false }));
  });

  it('never read: says so', () => {
    expect(changedSince(before.get('targets'), undefined)).toBeNull();
  });
});

describe('which screens a run opens', () => {
  const screens = (n: number, changed: string[] | null, from = 0) =>
    Array.from({ length: n }, (_, i) => ({ id: `s${from + i}`, page: `p${i % 5}`, changed }));

  it('every one changed, while they are few', () => {
    expect(chooseToOpen(screens(12, ['sheet']))).toMatchObject({ later: [], sampled: [] });
    expect(chooseToOpen(screens(12, ['sheet'])).open).toHaveLength(12);
  });

  it('a sample on every page for a part used everywhere, once', () => {
    const { open, later, sampled } = chooseToOpen(screens(150, ['row']));
    expect(open).toHaveLength(10);
    expect(new Set(open.map((id) => Number(id.slice(1)) % 5)).size).toBe(5);
    expect(later).toEqual([]);
    expect(sampled).toHaveLength(140);
    // The next run: the ten read since stand for the others.
    expect(chooseToOpen(screens(140, ['row']), { seen: () => 10 }).open).toEqual([]);
  });

  it('all the screens of a small change, beside a part used everywhere', () => {
    const list = [...screens(150, ['row']), ...screens(8, ['row', 'sheet'], 150)];
    const { open } = chooseToOpen(list, { seen: (c: string) => (c === 'row' ? 10 : 0) });
    expect(open).toEqual(list.slice(150).map((s) => s.id));
  });

  it('never more than the limit: the rest is for the next run', () => {
    const { open, later } = chooseToOpen(screens(50, null));
    expect(open).toEqual(screens(20, null).map((s) => s.id));
    expect(later).toHaveLength(30);
    expect(chooseToOpen(screens(50, null), { most: Infinity }).open).toHaveLength(50);
  });
});

describe('kept readings', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'readings-'));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('gives back what was read, null when nothing was', () => {
    const kept = createReadings(path.join(dir, 'readings'));
    expect(kept.get('targets', 'app')).toBeNull();
    kept.save('targets', 'app', { inputs: { way: '1' }, pieces: [] }, Buffer.from('png'));
    expect(kept.get('targets', 'app')).toEqual({ inputs: { way: '1' }, pieces: [] });
    expect(fs.readFileSync(kept.picture('targets', 'app'), 'utf8')).toBe('png');
  });

  it('reads a board again when its file, a style it loads or its size changed', () => {
    fs.mkdirSync(path.join(dir, 'ds'), { recursive: true });
    const write = (f: string, text: string) => fs.writeFileSync(path.join(dir, f), text);
    write('A.html', `<link href="ds/a.css"><link href="https://fonts.example/x.css"><p>1</p>`);
    write('B.html', `<p>1</p>`);
    write('ds/a.css', `@import './b.css';`);
    write('ds/b.css', `p { color: red; }`);
    const of = (file: string, w = 412) => createBoardInputs(dir)({ file, w, h: 915 });
    const [a, b] = [of('A.html'), of('B.html')];
    write('ds/b.css', `p { color: blue; }`);
    expect(changedSince(of('A.html'), a)).toEqual(['board:ds/b.css']);
    expect(changedSince(of('B.html'), b)).toEqual([]);
    expect(changedSince(of('B.html', 915), b)).toEqual(['size']);
  });

  it('keeps the sheet alone when the page under it is out of date', () => {
    const pieces = ['row:1', 'sheet:sort', 'sheet:sort/row:1', 'screen'].map((p) => ({ path: p }));
    expect(aboveThePage(pieces).map((p) => p.path)).toEqual(['sheet:sort', 'sheet:sort/row:1']);
    expect(aboveThePage(pieces.slice(0, 1))).toHaveLength(1);
  });
});
