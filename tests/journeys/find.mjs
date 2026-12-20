// Where something is, before changing it: npm run change:find -- <what> [<what>…]
// <what>: a kind of piece (sheet-footer, icon-button), a piece's key or a text's (gallery.rotatePhotoRight), a text as it
// is shown (Appliquer), or a name of the code (quarterTurns). Told: every screen of both apps that shows it, from their
// last recordings (npm run change -- --every makes them all), each way it is drawn once with its words; every board of
// the three canvases; every file of the code, by part of the app. A screen not recorded is said.
import fs from 'node:fs';
import path from 'node:path';
import { BOARDS_DIR } from '../../scripts/boards-copy.mjs';
import { APPS, textsIn } from './lib/affected.mjs';
import { loadBoards, namesOn } from './lib/board-parts.mjs';
import { madeFrom, namesByLine } from './lib/kin.mjs';
import { repo } from './lib/start.mjs';
import { createRecordings, mapOf, printsOf } from './lib/versions.mjs';

const wanted = process.argv.slice(2);
if (!wanted.length) {
  console.error('npm run change:find -- <kind of piece | key | text shown | name in the code>');
  process.exit(2);
}
const few = (list, n = 6) =>
  list.slice(0, n).join(', ') + (list.length > n ? ` and ${list.length - n} more` : '');
const read = (f) => fs.readFileSync(path.join(repo, f), 'utf8').replaceAll('\r\n', '\n');

const PARTS = [
  ['desktop', /^src\//],
  ['phone', /^apps\/mobile\/src\//],
  ['server', /^server\//],
  ['shared', /^packages\//],
  ['journeys', /^tests\/journeys\/(maps|scenarios|lib\/seed)/],
  [null, /^tests\/journeys\//],
  ['tests', /^tests\/|^apps\/mobile\/tests\//],
];
const files = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(path.join(repo, dir), { withFileTypes: true })) {
    const f = `${dir}/${e.name}`;
    if (e.isDirectory()) {
      if (!/^(node_modules|\.)/.test(e.name)) walk(f);
    } else if (/\.(ts|vue|mjs|css)$/.test(f)) files.push(f);
  }
};
for (const d of ['src', 'apps/mobile/src', 'server', 'packages', 'tests']) walk(d);
const code = new Map(files.map((f) => [f, read(f)]));
const texts = new Map();
for (const [f, text] of code)
  if (/\/i18n\/(mobile\/)?fr\.ts$/.test(f))
    for (const [k, v] of textsIn(f, text)) texts.set(k, v.replace(/^(['"])(.*)\1,$/, '$2'));

const apps = [];
for (const app of Object.keys(APPS)) {
  const canvases = app === 'phone' ? ['phone', 'landscape'] : ['desktop'];
  const dirOf = (c) => path.join(BOARDS_DIR, 'changes/boards', c);
  const boards = new Map(
    loadBoards(
      Object.fromEntries(
        canvases.map((c) => [
          c,
          fs.existsSync(dirOf(c)) ? dirOf(c) : path.join(BOARDS_DIR, c, 'project'),
        ]),
      ),
    ).map((b) => [b.title, b]),
  );
  const map = await mapOf(repo, app);
  const prints = printsOf(repo, app, map, (s) => {
    const b = boards.get(s.title);
    return b ? (b.on ??= namesOn(b.html)) : null;
  });
  const kept = createRecordings(path.join(BOARDS_DIR, 'changes'), app);
  const states = map.states.filter((s) => s.runsOn === 'chrome');
  apps.push({ app, boards, states, of: (s) => kept.get(s.id, prints.get(s.id)) });
}

for (const what of wanted) {
  console.log(`\n=== ${what} ===`);
  // A text as shown: by its keys.
  const keys = [...texts].filter(([k, v]) => k === what || v === what).map(([k]) => k);
  if (keys.length) console.log(`texts: ${keys.map((k) => `${k} « ${texts.get(k)} »`).join(', ')}`);
  const isIt = (step) => {
    const [kind, ...rest] = step.split(':');
    return kind === what || keys.includes(rest.join(':')) || step === what;
  };
  for (const { app, boards, states, of } of apps) {
    const ways = new Map();
    const unread = [];
    let on = 0;
    for (const s of states) {
      const got = of(s);
      if (!got?.pieces) {
        unread.push(s.id);
        continue;
      }
      const mine = got.pieces.filter((p) => isIt(p.path.split(' / ').at(-1)) || p.text === what);
      if (mine.length) on += 1;
      for (const p of mine) {
        // What it holds, in words, and what holds it.
        const held = got.pieces
          .filter((q) => q.path.startsWith(`${p.path} / `))
          .map((q) => q.text || q.path.split(' / ').at(-1));
        const holder = p.path.split(' / ').slice(0, -1).at(-1) ?? 'the page';
        const key = `${p.path.split(' / ').at(-1)} in ${holder.replace(/:\d+$/, '')}${held.length ? `: ${held.join(' | ')}` : ''}${p.out ? ' (under another sheet, or scrolled away)' : ''}`;
        ways.set(key, new Set([...(ways.get(key) ?? []), s.id]));
      }
    }
    console.log(`\n${app}: on ${on} screen(s) of ${states.length}`);
    for (const [k, ids] of [...ways].sort((a, b) => b[1].size - a[1].size))
      console.log(`  ${k.slice(0, 220)}: ${ids.size} (${few([...ids], 3)})`);
    if (unread.length)
      console.log(`  ? not recorded, not known: ${unread.length} (${few(unread)})`);
    const titles = new Set(states.map((s) => s.title));
    for (const c of new Set([...boards.values()].map((b) => b.canvas))) {
      const those = [...boards.values()].filter(
        (b) =>
          b.canvas === c &&
          b.pieces.some(
            (p) => p.kind === what || (p.key && (p.key === what || keys.includes(p.key))),
          ),
      );
      const alone = those.filter((b) => !titles.has(b.title));
      console.log(
        `  boards, ${c}: ${those.length}${alone.length ? `, of which no screen of the map has: ${few(alone.map((b) => b.title))}` : ''}`,
      );
    }
  }
  const byPart = new Map();
  for (const [f, text] of code) {
    const hit =
      [...namesByLine(text).keys()].some((n) => madeFrom(n, what)) ||
      keys.some((k) => text.includes(`'${k}'`) || text.includes(`"${k}"`)) ||
      (!keys.length &&
        new RegExp(`['"\`]${what.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`).test(text));
    if (!hit) continue;
    const [part] = PARTS.find(([, re]) => re.test(f)) ?? ['other'];
    if (part) byPart.set(part, [...(byPart.get(part) ?? []), f]);
  }
  console.log('\ncode:');
  for (const [part, list] of byPart) console.log(`  ${part} (${list.length}): ${list.join(', ')}`);
}
