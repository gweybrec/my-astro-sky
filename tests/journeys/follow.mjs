// Whether a change is followed everywhere: npm run change -- [phone|desktop] [options] (both apps by default)
//   --since <ref>            what it is compared with (HEAD by default: what is not committed yet)
//   --boards <canvas>=<folder>   that canvas's boards as prepared there (several: comma-separated); without it, the
//                            local copy as it is now
//   --like <new>=<old>       what the change adds goes where <old> goes (several: comma-separated)
//   --because <start of a line> <why>   something left to settle that is right as it is: the reason is told each time
//   --only <id,id>           these screens alone (a trailing * takes a prefix); what is left out is said
//   --every                  every screen, to check the list of the screens concerned itself
//   --record                 only records every screen as it was, for the changes to come
//   --list                   names the screens concerned and why, opens nothing
//   --gate                   for the commit hook: the last run counts when it was made on the same files
//   --start                  the boards as they are now are where the next change starts (after a commit the gate did
//                            not see: their changes went with it)
//   --at <n>                 how many screens are opened at once
// Every screen the change is on (lib/affected.mjs) and every one reached through it is recorded before and after
// (lib/record.mjs), and so is its board. Told: what changed, each thing once with its screens; the screens no longer
// reached; the new faults; where the app and its board did not change the same way; the boards changed that no screen
// has; what the change adds and where it may be missing (lib/kin.mjs). What already differed before the change is not
// told. The exit code is 1 while something is left to settle.
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { BOARDS_DIR } from '../../scripts/boards-copy.mjs';
import {
  APPS,
  changedFiles,
  keysNamed,
  sourceGraph,
  statesToReplay,
  textsIn,
} from './lib/affected.mjs';
import { loadBoards, namesOn, stylesChanged } from './lib/board-parts.mjs';
import { compareScreens, loadCanvas, openBoard } from './lib/boards.mjs';
import { launchBrowser } from './lib/browser.mjs';
import {
  boardBefore,
  canTell,
  changesOf,
  faultOf,
  faultsOf,
  grouped,
  nameOf,
  namesDrawn,
  newFaults,
  ofNewPieces,
  seenTwice,
  unfollowed,
  withoutMoves,
} from './lib/change.mjs';
import { companions, counterparts, oneAppOnly } from './lib/kin.mjs';
import * as phonePieces from './lib/pieces.mjs';
import * as deskPieces from './lib/pieces-desktop.mjs';
import { pool, record } from './lib/record.mjs';
import { said } from './lib/readings.mjs';
import { repo } from './lib/start.mjs';
import { createRecordings, keepVersions, mapOf, printsOf, versionAt } from './lib/versions.mjs';

const args = process.argv.slice(2);
const option = (name, otherwise) =>
  args.includes(name) ? args[args.indexOf(name) + 1] : otherwise;
const values = ['--since', '--boards', '--only', '--at', '--like']
  .filter((n) => args.includes(n))
  .map((n) => args.indexOf(n) + 1);
const pairs = (text) =>
  (text ?? '')
    .split(',')
    .filter(Boolean)
    .map((b) => b.split('='));
const apps = args.filter((a, i) => /^(phone|desktop)$/.test(a) && !values.includes(i));
if (!apps.length) apps.push('phone', 'desktop');
const at = Number(option('--at', 8));
const only = option('--only')?.split(',');
const prepared = Object.fromEntries(pairs(option('--boards')));
const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', maxBuffer: 1e9 });
const sha = git('rev-parse', option('--since', 'HEAD')).trim();
const work = path.join(BOARDS_DIR, 'changes');
fs.mkdirSync(work, { recursive: true });
const readJson = (file, otherwise) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return otherwise;
  }
};
const hash = (data) => crypto.createHash('sha256').update(data).digest('hex').slice(0, 16);

// What is right as it is, with why: kept for this change alone.
const reasonsFile = path.join(work, 'reasons.json');
const reasons = { since: sha, like: {}, why: {}, ...readJson(reasonsFile, {}) };
if (reasons.since !== sha) Object.assign(reasons, { since: sha, like: {}, why: {} });
for (const [name, old] of pairs(option('--like'))) reasons.like[name] = old;
const because = args.indexOf('--because');
if (because !== -1) reasons.why[args[because + 1]] = args[because + 2];
fs.writeFileSync(reasonsFile, JSON.stringify(reasons, null, 1));
if (because !== -1) {
  console.log('Noted. It is told with its reason at each run.');
  process.exit(0);
}

/** A problem on no more screens than this is looked at a second time. */
const FEW = 3;

const CANVASES = { phone: ['phone', 'landscape'], desktop: ['desktop'] };
const copyOf = (c) => path.join(BOARDS_DIR, c, 'project');
/** The boards at the last commit accepted: the local copy may be refreshed since. */
const settled = (c) => path.join(work, 'boards', c);
const nextOf = (c) => prepared[c] ?? copyOf(c);

// The files of the change that can be seen or that say how to see it.
const changed = changedFiles(repo, sha);
const OF_APPS = /^(uno\.config\.ts$|tests\/journeys\/(maps|scenarios|replay)\/)/;
const sources = [...new Set(Object.values(APPS).flatMap((a) => a.sources))];
const ofApps = changed.filter((f) => OF_APPS.test(f) || sources.some((d) => f.startsWith(d)));
// Line endings are git's own business.
const textHash = (text) => hash(text.replaceAll('\r\n', '\n'));
const fileHash = (f) => {
  const full = path.join(repo, f);
  return fs.existsSync(full) ? textHash(fs.readFileSync(full, 'utf8')) : 'none';
};
/** A file as the next commit will have it. */
const stagedHash = (f) => {
  try {
    return textHash(
      execFileSync('git', ['show', `:${f}`], {
        cwd: repo,
        encoding: 'utf8',
        stdio: 'pipe',
        maxBuffer: 1e9,
      }),
    );
  } catch {
    return 'none';
  }
};
const boardsHash = () =>
  hash(
    Object.values(CANVASES)
      .flat()
      .map((c) => {
        const version = path.join(BOARDS_DIR, c, 'version.json');
        return fs.existsSync(version) ? fs.readFileSync(version) : '';
      })
      .join('\n'),
  );
const verdictFile = path.join(work, 'verdict.json');

if (args.includes('--gate')) {
  const staged = git('diff', '--cached', '--name-only')
    .split('\n')
    .filter((f) => f && ofApps.includes(f));
  if (!staged.length) process.exit(0);
  const apart = ofApps.filter((f) => !staged.includes(f));
  const last = readJson(verdictFile, null);
  const why = !last
    ? 'it was never checked'
    : last.since !== sha || staged.some((f) => last.files[f] !== stagedHash(f))
      ? 'it is not the one last checked'
      : last.boards !== boardsHash()
        ? last.boards === 'prepared'
          ? 'it was checked with boards that are prepared, not published'
          : 'the boards changed since it was checked'
        : last.open.length
          ? `${last.open.length} thing(s) are left to settle:\n  ${last.open.slice(0, 20).join('\n  ')}`
          : null;
  if (why) {
    console.error(`Commit refused, the change is not shown to be followed everywhere: ${why}`);
    console.error('Run: npm run change');
    process.exit(1);
  }
  console.log(`Followed everywhere: ${last.screens} screen(s) checked before and after.`);
  for (const [line, r] of Object.entries(last.why)) console.log(`  left as it is: ${line} — ${r}`);
  if (apart.length)
    console.log(`  checked with it, and not in this commit: ${apart.slice(0, 8).join(', ')}`);
  // The boards this commit is made with are the ones the next change starts from.
  fs.writeFileSync(path.join(work, 'accepted.json'), JSON.stringify({ after: sha }));
  process.exit(0);
}

// The boards before: the copy as it is now when nothing was kept, or once the last change was committed.
const accepted = readJson(path.join(work, 'accepted.json'), null);
const renew = args.includes('--start') || (accepted && accepted.after !== sha);
for (const c of Object.values(CANVASES).flat()) {
  if (!fs.existsSync(copyOf(c)) || (fs.existsSync(settled(c)) && !renew)) continue;
  fs.rmSync(settled(c), { recursive: true, force: true });
  fs.cpSync(copyOf(c), settled(c), { recursive: true });
}
if (renew) fs.rmSync(path.join(work, 'accepted.json'), { force: true });
if (args.includes('--start')) {
  console.log('The next change starts from the boards as they are now.');
  process.exit(0);
}

const few = (list, n = 5) =>
  list.slice(0, n).join(', ') + (list.length > n ? ` and ${list.length - n} more` : '');
const print = (title, lines, most = 40) => {
  if (!lines.length) return;
  console.log(`\n${title} (${lines.length}):`);
  for (const l of lines.slice(0, most)) console.log(`  ${l}`);
  if (lines.length > most) console.log(`  … ${lines.length - most} more`);
};
/** What is left to settle: [{ key, text }], `key` without what changes from a run to the next. */
const open = [];
const whys = {};
const settle = (title, list) => {
  const left = [];
  for (const { key, text } of list) {
    const [start, r] = Object.entries(reasons.why).find(([k]) => key.startsWith(k)) ?? [];
    if (start) whys[key] = r;
    else {
      left.push(text);
      open.push(key);
    }
  }
  print(title, left);
};
const root = versionAt(sha, work);
const readAt = (dir) => (f) => {
  const full = path.join(dir, f);
  return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null;
};
const before = readAt(root);
const textsOf = (graph, read) => {
  const out = new Map();
  for (const f of graph.files)
    if (/\/i18n\/(mobile\/)?fr\.ts$/.test(f))
      for (const [k, v] of textsIn(f, read(f) ?? '')) out.set(k, v);
  return out;
};
let screensChecked = 0;
const usedTexts = {};
/** The texts each file of an app names; the screens each file of the change really changed. */
const namedBy = {};
const reallyChanged = new Map();

for (const app of apps) {
  const began = Date.now();
  console.log(`\n=== ${app} ===`);
  const there = CANVASES[app].filter((c) => fs.existsSync(path.join(copyOf(c), 'canvas.json')));
  const boardsIn = (dirOf) =>
    new Map(
      loadBoards(Object.fromEntries(there.map((c) => [c, dirOf(c)]))).map((b) => [b.title, b]),
    );
  const [boardsNow, boardsNext] = [boardsIn(settled), boardsIn(nextOf)];
  const namesOf = (boards) => (s) => {
    const b = boards.get(s.title);
    return b ? (b.on ??= namesOn(b.html)) : null;
  };
  const [old, now] = [await mapOf(root, app), await mapOf(repo, app)];

  // The screens concerned: those showing what changed, those reached through them, those whose board changed.
  const graph = sourceGraph(repo, app);
  const recordings = createRecordings(work, app);
  const [printsWas, printsNow] = [
    printsOf(root, app, old, namesOf(boardsNow)),
    printsOf(repo, app, now, namesOf(boardsNow)),
  ];
  const pick = statesToReplay({
    app,
    states: now.states,
    byId: now.byId,
    changed,
    ...graph,
    before,
    boardOf: namesOf(boardsNow),
    drawnWith: (s) => {
      const names = recordings.get(s.id, printsWas.get(s.id))?.more?.names;
      return names ? new Set(names) : null;
    },
  });
  const why = new Map([...pick.by].map(([id, list]) => [id, [...list]]));
  const concern = (id, reason) => why.set(id, [...(why.get(id) ?? []), reason]);
  // A control taken away or renamed: the steps that use it, by the text they name.
  const texts = textsOf(graph, before);
  const gone = new Set();
  for (const f of changed.filter(
    (x) => /\.(vue|ts)$/.test(x) && !/\/i18n\//.test(x) && graph.files.includes(x) && before(x),
  )) {
    const left = keysNamed(graph.read(f), texts);
    for (const k of keysNamed(before(f), texts)) if (!left.has(k)) gone.add(texts.get(k));
  }
  const words = [...gone].map((v) => /^(['"])(.*)\1,?$/.exec(v)?.[2]).filter((v) => v?.length > 2);
  // A rule of a canvas's styles changed: the boards drawn with its names; all of them when it names nothing.
  const restyled = new Map(there.map((c) => [c, stylesChanged(settled(c), nextOf(c))]));
  const redrawn = (title) => {
    const [b, n] = [boardsNow.get(title), boardsNext.get(title)];
    return (
      b?.html !== n?.html ||
      (!!n &&
        restyled
          .get(n.canvas)
          .some((f) => f.untold.length || f.rules.some((r) => r.on(n) || r.on(b))))
    );
  };
  const steps = (m, s) =>
    said(m.chain(s).map((c) => [c.steps, c.storage, c.offline, c.geolocation]));
  const wasThere = new Map(old.states.map((s) => [s.id, s]));
  for (const s of now.states) {
    const way = steps(now, s);
    const used = words.find((w) => way.includes(`"${w}"`));
    if (used) concern(s.id, `its path uses « ${used} »`);
    const through = now
      .chain(s)
      .slice(0, -1)
      .find((c) => pick.by.get(c.id)?.some((n) => /\.(vue|ts)$/.test(n)));
    if (through && !why.has(s.id)) concern(s.id, `reached through ${through.id}`);
    if (redrawn(s.title)) concern(s.id, 'its board changed');
    const was = wasThere.get(s.id);
    if (!was) concern(s.id, 'a new screen');
    else if (steps(old, was) !== way) concern(s.id, 'its path changed');
  }
  // A change nobody can place may be anywhere.
  const nowhere = pick.untold.filter((u) => !/only while pressed/.test(u));
  const all = args.includes('--every');
  const inChrome = now.states.filter((s) => s.runsOn === 'chrome');
  const concerned = inChrome.filter((s) => all || why.has(s.id));
  const wanted = concerned.filter(
    (s) =>
      !only || only.some((o) => (o.endsWith('*') ? s.id.startsWith(o.slice(0, -1)) : s.id === o)),
  );
  console.log(
    `${inChrome.filter((s) => why.has(s.id)).length} screen(s) concerned of ${inChrome.length}${all ? '; every one is opened' : ''}.`,
  );
  const causes = new Map();
  for (const [id, list] of why) for (const r of list) causes.set(r, [...(causes.get(r) ?? []), id]);
  for (const [r, ids] of [...causes].sort((a, b) => b[1].length - a[1].length).slice(0, 30))
    console.log(`  ${r}: ${ids.length} (${few(ids, 3)})`);
  if (pick.logic.length) console.log(`  logic, followed by no screen: ${few(pick.logic)}`);
  settle(
    'NOT PLACED: no screen is known to show it',
    nowhere.map((u) => ({ key: u, text: u })),
  );
  const textsNow = textsOf(graph, graph.read);
  const namedIn = new Map(
    graph.files
      .filter(
        (f) =>
          (f.startsWith(APPS[app].home) || f.startsWith('packages/render/')) &&
          /\.(vue|ts)$/.test(f) &&
          !/\/Dev\w*\.vue$/.test(f),
      )
      .map((f) => [f, keysNamed(graph.read(f), textsNow)]),
  );
  usedTexts[app] = new Set([...namedIn.values()].flatMap((keys) => [...keys]));
  namedBy[app] = new Map([...namedIn].filter(([f]) => f.startsWith(APPS[app].home)));
  // Boards changed that no screen of the map has: nothing compares them with the app.
  const titles = new Set(now.states.map((s) => s.title));
  settle(
    'BOARDS CHANGED THAT NO SCREEN OF THE MAP HAS',
    [...new Set([...boardsNow.keys(), ...boardsNext.keys()])]
      .filter(
        (title) => boardsNow.get(title)?.html !== boardsNext.get(title)?.html && !titles.has(title),
      )
      .map((title) => ({ key: `board ${title}`, text: title })),
  );
  // Nothing changed on the others: what was recorded of them still holds.
  for (const s of now.states)
    if (!why.has(s.id) && printsWas.has(s.id))
      recordings.same(s.id, printsWas.get(s.id), printsNow.get(s.id));
  if (args.includes('--list') || (!wanted.length && !args.includes('--record'))) continue;
  screensChecked += wanted.length;

  // Before and after, each recording kept as long as what its screen is made from does not change.
  const read = async (page) => ({
    faults: await faultsOf(page, app === 'phone' ? { touch: 44, bottom: 24 } : {}),
    names: await namesDrawn(page),
  });
  const tmp = path.join(work, 'run', app);
  const version = async (m, prints, list, buildRoot, buildDir, words_) => {
    const left = () =>
      list.filter((s) => {
        const kept = recordings.get(s.id, prints.get(s.id));
        return !kept || kept.error;
      });
    const todo = left();
    const t = Date.now();
    // Each screen is kept as soon as it is recorded: a run cut short (the computer went to sleep) goes on from there.
    const saved = (id) => recordings.keep(id, prints.get(id), tmp);
    for (let rest = todo, attempt = 1; rest.length; attempt += 1) {
      fs.rmSync(tmp, { recursive: true, force: true });
      try {
        await record({ ...m, states: rest, out: tmp, root: buildRoot, buildDir, at, read, saved });
        break;
      } catch (err) {
        rest = left();
        if (attempt === 3) throw err;
        console.log(`  cut short (${err.message.split('\n')[0]}): going on, ${rest.length} left`);
      }
    }
    console.log(
      `${todo.length} screen(s) recorded ${words_}, ${list.length - todo.length} known: ${Math.round((Date.now() - t) / 1000)} s.`,
    );
  };
  const ids = new Set(wanted.map((s) => s.id));
  const inOld = old.states.filter((s) => s.runsOn === 'chrome');
  const oldOnes = inOld.filter((s) => ids.has(s.id));
  if (args.includes('--record')) {
    await version(old, printsWas, inOld, root, path.join(root, '.built'), 'as they were');
    continue;
  }
  await version(old, printsWas, oldOnes, root, path.join(root, '.built'), 'as they were');
  // With --every, the screens said not concerned are recorded too: that they did not change is what is checked.
  if (all)
    for (const s of wanted)
      if (printsWas.get(s.id) === printsNow.get(s.id))
        printsNow.set(s.id, hash(`every ${printsNow.get(s.id)} ${ofApps.map(fileHash).join()}`));
  await version(now, printsNow, wanted, repo, undefined, 'as they are');
  for (const s of wanted)
    recordings.only(s.id, [printsWas.get(s.id), printsNow.get(s.id)].filter(Boolean));

  // What changed, and the boards of what changed, before and after: the others say nothing.
  const t = Date.now();
  const { readScreen } = app === 'phone' ? phonePieces : deskPieces;
  const dirs = new Map(
    there.flatMap((c) => [
      [`${c}|now`, loadCanvas(settled(c))],
      [`${c}|next`, loadCanvas(nextOf(c))],
    ]),
  );
  const browser = await launchBrowser();
  const drawn = new Map();
  const boardOf = (b, when) => {
    const key = `${b.canvas}|${when}|${b.title}`;
    if (!drawn.has(key))
      drawn.set(
        key,
        (async () => {
          const canvas = dirs.get(`${b.canvas}|${when}`);
          const { page, context } = await openBoard(browser, canvas, canvas.byTitle.get(b.title));
          try {
            return await readScreen(page);
          } finally {
            await context.close();
          }
        })(),
      );
    return drawn.get(key);
  };
  /** One screen: what changed on it and on its board, and what is wrong. `earlier`: the same, from a first look. */
  const look = async (s, p, q, earlier) => {
    const out = { id: s.id, lost: [], faults: [], mine: [], its: [], off: [] };
    if (!q || q.error) {
      if (earlier && !earlier.lost.length) return earlier;
      out.lost.push({
        key: `not reached ${s.id}`,
        text: `${s.id}: ${q?.error ?? 'not recorded'}${p?.error ? ' (nor before)' : ''}`,
      });
      return out;
    }
    for (const c of new Set(q.crashes ?? []))
      if (!p?.crashes?.includes(c)) out.lost.push({ key: `crash ${s.id}`, text: `${s.id}: ${c}` });
    out.isNew = !p || !!p.error;
    out.faults = newFaults(out.isNew ? [] : p.more.faults, q.more.faults);
    out.mine = out.isNew ? [] : changesOf(p.pieces, q.pieces);
    if (earlier && !earlier.lost.length) {
      out.mine = seenTwice(out.mine, earlier.mine);
      const had = new Set(earlier.faults.map((f) => JSON.stringify(f)));
      out.faults = out.faults.filter((f) => had.has(JSON.stringify(f)));
    }
    const [b, n] = [boardBefore(boardsNow, wasThere.get(s.id), s), boardsNext.get(s.title)];
    const changedBoard = redrawn(s.title) || (!!b && b.title !== s.title);
    if (!out.isNew && !out.mine.length && !changedBoard) return out;
    if (!n) {
      out.noBoard = true;
      return out;
    }
    const next = await boardOf(n, 'next');
    out.its = changedBoard && b ? changesOf(await boardOf(b, 'now'), next) : [];
    const told = (list) =>
      list.map((d) => {
        const piece = d.a ?? d.b;
        return { name: piece ? nameOf(piece.path) : '', kind: '', what: d.text, how: 'new' };
      });
    const differences = () =>
      compareScreens(q.pieces, next, {
        height: s.orientation === 'landscape' ? 412 : 915,
        detail: true,
      });
    if (out.isNew) {
      out.off = told(differences().filter((d) => d.kind === 'gap'));
      return out;
    }
    const able = [
      p.pieces,
      q.pieces,
      next,
      ...(changedBoard && b ? [await boardOf(b, 'now')] : []),
    ];
    const tells = able.map(canTell);
    out.off = [
      ...withoutMoves(
        unfollowed(out.mine, out.its, (x, what) => tells.every((can) => can(x, what))),
        out.mine,
        out.its,
      ),
      ...told(ofNewPieces(differences(), out.mine, out.its)),
    ];
    return out;
  };
  const apartOf = (c) => (c.kind ? `${c.kind}: ${c.what} — ${c.how}` : c.what);
  const results = new Map();
  try {
    await pool(wanted, at, async (s) => {
      const [p, q] = [
        recordings.get(s.id, printsWas.get(s.id)),
        recordings.get(s.id, printsNow.get(s.id)),
      ];
      results.set(s.id, await look(s, p, q));
    });
    // What is wrong on a few screens alone may be a screen caught on its way, or a clock: these are recorded again.
    const on = new Map();
    // Words, by what they are: a clock's are never twice the same.
    const exactly = (c) =>
      c.what === 'words' ? `${c.name} ${c.app?.to ?? c.board?.to}` : apartOf(c);
    const problemsOf = (r) => [
      ...r.off.map(exactly),
      ...r.faults.map(faultOf),
      ...r.lost.map((l) => l.key),
    ];
    for (const r of results.values())
      for (const k of new Set(problemsOf(r))) on.set(k, (on.get(k) ?? 0) + 1);
    const doubtful = wanted.filter(
      (s) =>
        problemsOf(results.get(s.id)).some((k) => on.get(k) <= FEW) ||
        (!why.has(s.id) && results.get(s.id).mine.length > 0),
    );
    if (doubtful.length) {
      const t2 = Date.now();
      const those = new Set(doubtful.map((s) => s.id));
      const again = async (m, list, dir, buildRoot, buildDir) => {
        fs.rmSync(dir, { recursive: true, force: true });
        if (list.length)
          await record({ ...m, states: list, out: dir, root: buildRoot, buildDir, at, read });
        return (id) => readJson(path.join(dir, `${id}.json`), null);
      };
      const [dirWas, dirNow] = ['was', 'now'].map((x) => path.join(work, 'run', `${app}-${x}`));
      const was2 = await again(
        old,
        oldOnes.filter((s) => those.has(s.id)),
        dirWas,
        root,
        path.join(root, '.built'),
      );
      const now2 = await again(now, doubtful, dirNow, repo, undefined);
      await pool(doubtful, at, async (s) => {
        const first = results.get(s.id);
        const second = await look(s, was2(s.id), now2(s.id), first);
        results.set(s.id, second);
        // The first recording was the wrong one: the second takes its place.
        if (problemsOf(second).length < problemsOf(first).length && second !== first) {
          if (printsWas.has(s.id)) recordings.keep(s.id, printsWas.get(s.id), dirWas);
          recordings.keep(s.id, printsNow.get(s.id), dirNow);
        }
      });
      console.log(
        `${doubtful.length} screen(s) recorded a second time: ${Math.round((Date.now() - t2) / 1000)} s.`,
      );
    }
  } finally {
    await browser.close();
  }
  console.log(`${drawn.size} board(s) read: ${Math.round((Date.now() - t) / 1000)} s.`);
  const all_ = [...results.values()];
  const screens = new Map(all_.filter((r) => r.mine.length).map((r) => [r.id, r.mine]));
  for (const [id, r] of results)
    if (r.mine.length || r.isNew)
      for (const f of why.get(id) ?? [])
        if (changed.includes(f)) reallyChanged.set(f, (reallyChanged.get(f) ?? new Set()).add(id));
  const boards = new Map(all_.filter((r) => r.its.length).map((r) => [r.id, r.its]));
  const apart = new Map(all_.filter((r) => r.off.length).map((r) => [r.id, r.off]));
  const lost = all_.flatMap((r) => r.lost);
  const fresh = all_.filter((r) => r.isNew).map((r) => r.id);
  const titleOf = new Map(wanted.map((s) => [s.id, s.title]));
  const noBoard = all_
    .filter((r) => r.noBoard)
    .map((r) => ({ key: `no board ${r.id}`, text: `${r.id}: « ${titleOf.get(r.id)} »` }));
  const found = new Map();
  for (const r of all_)
    for (const k of new Set(r.faults.map(faultOf))) found.set(k, [...(found.get(k) ?? []), r.id]);

  const line = (g) => `${g.text}: ${g.ids.size} screen(s) (${few([...g.ids], 3)})`;
  console.log(
    `\n${screens.size} screen(s) changed, ${wanted.length - screens.size - fresh.length - new Set(lost.filter((l) => l.key.startsWith('not')).map((l) => l.key)).size} drawn as before, ${fresh.length} new.`,
  );
  if (all)
    settle(
      'CHANGED BUT NOT IN THE LIST OF THE SCREENS CONCERNED',
      [...screens.keys()]
        .filter((id) => !why.has(id))
        .map((id) => ({
          key: `not in the list ${id}`,
          text: `${id}: ${few([...new Set(screens.get(id).map((c) => `${c.name} ${c.what}`))], 4)}`,
        })),
    );
  print('What changed in the app', grouped(screens).map(line));
  print('What changed on the boards', grouped(boards).map(line));
  settle('NOT REACHED, OR CRASHED', lost);
  settle(
    'NEW FAULTS',
    [...found]
      .sort((a, b) => b[1].length - a[1].length)
      .map(([k, v]) => ({ key: k, text: `${k}: ${v.length} screen(s) (${few(v, 3)})` })),
  );
  // Where the app and the board did not change alike, each thing once.
  const kinds = new Map();
  for (const [id, list] of apart)
    for (const c of list) {
      const key = apartOf(c);
      const g = kinds.get(key) ?? { ids: new Set(), names: new Set() };
      g.ids.add(id);
      g.names.add(c.name);
      kinds.set(key, g);
    }
  settle(
    'THE APP AND ITS BOARD DID NOT CHANGE ALIKE',
    [...kinds]
      .sort((a, b) => b[1].ids.size - a[1].ids.size)
      .map(([k, g]) => ({
        key: k,
        text: `${k}: ${g.ids.size} screen(s) (${few([...g.ids], 3)}) [${few([...g.names], 3)}]`,
      })),
  );
  settle('CHANGED, WITH NO BOARD', noBoard);
  if (wanted.length < concerned.length)
    settle('NOT CHECKED', [
      {
        key: `left out on the ${app}`,
        text: `${concerned.length - wanted.length} of the ${concerned.length} screens, left out by --only`,
      },
    ]);
  console.log(`\n${app}: ${Math.round((Date.now() - began) / 1000)} s in all.`);
}

if (args.includes('--record')) {
  keepVersions(work, [sha]);
  process.exit(0);
}

// What the change adds, and where it may be missing.
const CODE = /^(src|server|packages|apps\/mobile\/src)\/.*\.(ts|vue)$/;
const codeAt = (dir) => {
  const out = new Map();
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(dir, d), { withFileTypes: true })) {
      const f = `${d}/${e.name}`;
      if (e.isDirectory()) {
        if (!/node_modules|testing|^\./.test(e.name)) walk(f);
      } else if (CODE.test(f) && !/\.test\.ts$|\.d\.ts$/.test(f))
        out.set(f, fs.readFileSync(path.join(dir, f), 'utf8').replaceAll('\r\n', '\n'));
    }
  };
  for (const d of ['src', 'server', 'packages', 'apps/mobile/src']) walk(d);
  return out;
};
if (ofApps.length) {
  const [was, is] = [codeAt(root), codeAt(repo)];
  const added = companions(was, is, new Map(Object.entries(reasons.like)));
  settle(
    'ADDED, AND IT IS NOT SAID WHAT IT GOES WITH (--like <new>=<what is handled everywhere already>)',
    added
      .filter((x) => !x.beside)
      .map((x) => ({ key: `added ${x.name}`, text: `${x.name} (${x.files.length} file(s))` })),
  );
  for (const x of added.filter((y) => y.beside))
    settle(
      `« ${x.beside} » IS HANDLED HERE, « ${x.name} » IS NOT`,
      x.missing.map((f) => ({ key: `${x.name} in ${f}`, text: f })),
    );
  if (usedTexts.phone && usedTexts.desktop) {
    // The same part of the other app, by the texts both show: changed on one only, it may be forgotten.
    const pairs_ = counterparts(namedBy);
    const other = (f) => (f.startsWith(APPS.phone.home) ? 'desktop' : 'phone');
    const parts = [...reallyChanged].filter(
      ([f]) => /\.(vue|ts)$/.test(f) && !/^packages\//.test(f),
    );
    settle(
      'THE SAME PART OF THE OTHER APP DID NOT CHANGE',
      parts
        .filter(([f]) => pairs_.has(f) && !changed.includes(pairs_.get(f).file))
        .map(([f, ids]) => ({
          key: `${other(f)} of ${f}`,
          text: `${f} changed ${ids.size} screen(s); on the ${other(f)}, ${pairs_.get(f).file} shows the same texts (${few(pairs_.get(f).shared, 3)})`,
        })),
    );
    print(
      'Changed on one app; no same part is known on the other',
      parts.filter(([f]) => !pairs_.has(f)).map(([f, ids]) => `${f}: ${ids.size} screen(s)`),
    );
    // A text only one app shows: the other app may be forgotten.
    const keysAt = (sources_) => {
      const out = new Set();
      for (const [f, text] of sources_)
        if (/\/i18n\/(mobile\/)?fr\.ts$/.test(f))
          for (const k of textsIn(f, text).keys()) out.add(k);
      return out;
    };
    const had = keysAt(was);
    const news = [...keysAt(is)].filter((k) => !had.has(k));
    settle(
      'NEW ON ONE APP ONLY',
      oneAppOnly(news, usedTexts).map((x) => ({
        key: `only on the ${x.app}: ${x.key}`,
        text: `${x.key}: on the ${x.app}, not on the ${x.other}`,
      })),
    );
  }
}
print(
  'Left as they are, with why',
  Object.entries(whys).map(([k, r]) => `${k} — ${r}`),
);
keepVersions(work, [sha]);
if (!args.includes('--list') && apps.length === 2 && !only)
  fs.writeFileSync(
    verdictFile,
    JSON.stringify(
      {
        since: sha,
        files: Object.fromEntries(ofApps.map((f) => [f, fileHash(f)])),
        boards: Object.keys(prepared).length ? 'prepared' : boardsHash(),
        screens: screensChecked,
        open,
        why: whys,
      },
      null,
      1,
    ),
  );
console.log(open.length ? `\n${open.length} thing(s) left to settle.` : '\nFollowed everywhere.');
process.exitCode = open.length ? 1 : 0;
