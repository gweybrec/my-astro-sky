// The journeys' sandbox: recorded answers, the fake clock and the fake NTP answer, and the scenario files.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ntpRequest, readNtpReply } from '@myastrosky/core/precise-clock';
// @ts-expect-error: a plain JavaScript module of the journeys (no types)
import { createReplay, loadReplay } from '../journeys/lib/replay.mjs';
// @ts-expect-error: a plain JavaScript module of the journeys (no types)
import {
  fakeNtpReply,
  installClock,
  isLocalAddress,
  sandboxFetch,
} from '../journeys/lib/sandbox.mjs';

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe('createReplay', () => {
  const rules = [
    {
      name: 'job info',
      method: 'GET',
      url: 'https://x.test/jobs/1/info/',
      responses: [{ json: { a: 1 } }],
    },
    {
      name: 'job',
      method: 'GET',
      url: 'https://x.test/jobs/1',
      responses: [{ json: { status: 'solving' } }, { json: { status: 'success' } }],
    },
    {
      name: 'login',
      method: 'POST',
      url: 'https://x.test/login',
      bodyIncludes: 'key',
      responses: [{ text: 'ok' }],
    },
    { name: 'down', urlRegex: '^https://down\\.test/', responses: [{ offline: true }] },
    { name: 'file', url: 'https://x.test/file', responses: [{ file: 'a.bin', status: 201 }] },
  ];
  const replay = () => createReplay(rules, () => new Uint8Array([1, 2, 3]));

  it('answers with the first rule that matches, a more precise address listed first', () => {
    const found = replay().answer({ method: 'GET', url: 'https://x.test/jobs/1/info/' });
    expect(found.rule).toBe('job info');
    expect(JSON.parse(text(found.body))).toEqual({ a: 1 });
    expect(found.headers['content-type']).toBe('application/json');
  });

  it('gives the answers in turn, then repeats the last one', () => {
    const r = replay();
    const status = () =>
      JSON.parse(text(r.answer({ method: 'GET', url: 'https://x.test/jobs/1' }).body)).status;
    expect([status(), status(), status()]).toEqual(['solving', 'success', 'success']);
  });

  it('checks the method and the text the body must hold', () => {
    const r = replay();
    expect(r.answer({ method: 'GET', url: 'https://x.test/login' })).toBeNull();
    expect(r.answer({ method: 'POST', url: 'https://x.test/login', body: 'user=1' })).toBeNull();
    expect(
      r.answer({ method: 'POST', url: 'https://x.test/login', body: '{"key":1}' }).status,
    ).toBe(200);
  });

  it('answers as offline, reads files, and returns null when nothing matches', () => {
    const r = replay();
    expect(r.answer({ method: 'GET', url: 'https://down.test/a' })).toEqual({
      rule: 'down',
      offline: true,
    });
    const file = r.answer({ method: 'GET', url: 'https://x.test/file' });
    expect(file.status).toBe(201);
    expect(Array.from(file.body)).toEqual([1, 2, 3]);
    expect(r.answer({ method: 'GET', url: 'https://other.test/' })).toBeNull();
  });

  it('refuses a rule with no answer', () => {
    expect(() => createReplay([{ url: 'https://x.test/' }], () => new Uint8Array())).toThrow(
      /no responses/,
    );
  });
});

describe('sandboxFetch', () => {
  const replay = createReplay(
    [{ name: 'svc', url: 'https://svc.test/', responses: [{ json: { ok: true } }] }],
    () => new Uint8Array(),
  );

  it('lets an address of this machine through', async () => {
    const real = vi.fn(async () => new Response('local'));
    const f = sandboxFetch(real, replay, () => {});
    expect(await (await f('http://127.0.0.1:1234/api/plans')).text()).toBe('local');
    expect(real).toHaveBeenCalledTimes(1);
  });

  it('answers an outside address from the recordings, and never calls the real fetch', async () => {
    const real = vi.fn();
    const f = sandboxFetch(real, replay, () => {});
    expect(await (await f('https://svc.test/a')).json()).toEqual({ ok: true });
    expect(real).not.toHaveBeenCalled();
  });

  it('refuses and logs an outside address with no recorded answer', async () => {
    const real = vi.fn();
    const log = vi.fn();
    const f = sandboxFetch(real, replay, log);
    await expect(f('https://elsewhere.test/', { method: 'POST' })).rejects.toThrow('fetch failed');
    expect(real).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('POST https://elsewhere.test/'));
  });

  it('knows the addresses of this machine', () => {
    expect(isLocalAddress('http://localhost:5173/')).toBe(true);
    expect(isLocalAddress('http://[::1]:3002/')).toBe(true);
    expect(isLocalAddress('https://nova.astrometry.net/api')).toBe(false);
  });
});

describe('installClock and fakeNtpReply', () => {
  it('starts Date at the given time and keeps dates made from a value unchanged', () => {
    const restore = installClock(Date.parse('2026-11-28T20:30:00Z'));
    try {
      expect(Math.abs(Date.now() - Date.parse('2026-11-28T20:30:00Z'))).toBeLessThan(1000);
      expect(new Date().toISOString().slice(0, 16)).toBe('2026-11-28T20:30');
      expect(new Date(0).getTime()).toBe(0);
    } finally {
      restore();
    }
    expect(new Date().getFullYear()).toBeGreaterThan(2000);
  });

  it('answers an NTP request with an offset of 0', () => {
    const sentAt = 1_795_897_800_000;
    const result = readNtpReply(fakeNtpReply(ntpRequest(sentAt)), sentAt, sentAt + 4);
    expect(Math.abs(result.offsetMs)).toBeLessThanOrEqual(2);
  });
});

describe('classifyToggleChange (the toggle sweep)', () => {
  const c = (key: string, disabled = false, confirm = false) => ({ key, disabled, confirm });
  const own = 'panneau | input checkbox | Afficher les DSO';

  it('a control shown or gone, or another control greyed, makes a state', async () => {
    // @ts-expect-error: a plain JavaScript module of the journeys (no types)
    const { classifyToggleChange } = await import('../journeys/lib/coverage.mjs');
    const shown = classifyToggleChange(
      [c(own)],
      [c(own), c('fenêtre | button | Gérer les régions…')],
      own,
    );
    expect(shown.kind).toBe('state');
    expect(shown.shown).toEqual(['fenêtre | button | Gérer les régions…']);
    const greyed = classifyToggleChange(
      [c(own), c('panneau | button | Types')],
      [c(own), c('panneau | button | Types', true)],
      own,
    );
    expect(greyed.kind).toBe('state');
    expect(greyed.greyed).toEqual(['panneau | button | Types grisé']);
  });

  it('only a confirm button turned on or off is a condition, not a state', async () => {
    // @ts-expect-error: a plain JavaScript module of the journeys (no types)
    const { classifyToggleChange } = await import('../journeys/lib/coverage.mjs');
    const r = classifyToggleChange(
      [c(own), c('fenêtre | button | Supprimer', true, true)],
      [c(own), c('fenêtre | button | Supprimer', false, true)],
      own,
    );
    expect(r.kind).toBe('condition');
    expect(r.conditions).toEqual(['fenêtre | button | Supprimer actif']);
  });

  it('the toggle itself, and nothing else changing, is no change', async () => {
    // @ts-expect-error: a plain JavaScript module of the journeys (no types)
    const { classifyToggleChange } = await import('../journeys/lib/coverage.mjs');
    expect(classifyToggleChange([c(own)], [c(own, true)], own).kind).toBe('none');
    expect(classifyToggleChange([c(own), c('x')], [c('x')], own).kind).toBe('none');
  });
});

describe('the journey maps', () => {
  const dir = path.resolve(__dirname, '../journeys/maps');
  const maps = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs'));
  const scenarios = fs
    .readdirSync(path.resolve(__dirname, '../journeys/scenarios'))
    .map((f) => f.replace(/\.mjs$/, ''));

  it.each(maps)(
    '%s is well formed: ids, titles, pages, parents, scenarios, expectations',
    async (file) => {
      // @ts-expect-error: a plain JavaScript module of the journeys (no types)
      const { validateMap } = await import('../journeys/lib/map.mjs');
      const map = await import(path.join(dir, file));
      const { states, problems } = validateMap(map);
      expect(problems).toEqual([]);
      expect(states.length).toBeGreaterThan(0);
      for (const s of states)
        expect(scenarios, `${s.id}: scenario ${s.scenario}`).toContain(s.scenario);
    },
  );

  it('refuses a map with a duplicate id, an unknown parent, a page outside the canvases or no expectation', async () => {
    // @ts-expect-error: a plain JavaScript module of the journeys (no types)
    const { validateMap } = await import('../journeys/lib/map.mjs');
    const { problems } = validateMap({
      app: 'desktop',
      states: [
        { id: 'a', title: 'A', page: 'ciel', expect: { text: 'x' } },
        { id: 'a', title: 'B', page: 'ciel', expect: { text: 'x' } },
        { id: 'c', title: 'C', page: 'nowhere', from: 'missing' },
        { id: 'd', title: 'D', page: 'ciel', runsOn: 'electron' },
      ],
    });
    expect(problems.join('\n')).toMatch(/two states have the id a/);
    expect(problems.join('\n')).toMatch(/c: page "nowhere"/);
    expect(problems.join('\n')).toMatch(/c: from "missing" does not exist/);
    expect(problems.join('\n')).toMatch(/c: no expect/);
    expect(problems.join('\n')).toMatch(/d: runsOn electron needs a "why"/);
  });
});

describe('the scenario files', () => {
  const dir = path.resolve(__dirname, '../journeys');
  const replayFiles = fs.readdirSync(path.join(dir, 'replay')).filter((f) => f.endsWith('.json'));

  it.each(replayFiles)('replay/%s loads, and every file it names exists', (file) => {
    const rulesPath = path.join(dir, 'replay', file);
    const parsed = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
    expect(parsed.description, 'a description').toBeTruthy();
    for (const rule of parsed.rules)
      for (const response of rule.responses)
        if (response.file)
          expect(fs.existsSync(path.resolve(path.dirname(rulesPath), response.file))).toBe(true);
    expect(() => loadReplay([rulesPath])).not.toThrow();
  });

  it('every scenario names replay files that exist, a clock and a description', async () => {
    const scenarios = fs.readdirSync(path.join(dir, 'scenarios')).filter((f) => f.endsWith('.mjs'));
    expect(scenarios.length).toBeGreaterThan(0);
    for (const file of scenarios) {
      const scenario = await import(path.join(dir, 'scenarios', file));
      expect(scenario.description, file).toBeTruthy();
      expect(Number.isNaN(Date.parse(scenario.clock)), file).toBe(false);
      expect(typeof scenario.seed, file).toBe('function');
      for (const name of scenario.replay) expect(replayFiles, `${file}: ${name}`).toContain(name);
    }
  });
});
