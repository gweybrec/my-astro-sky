// The shape of a journey map (`tests/journeys/maps/<app>.mjs`), and its check.
//
// A map exports `app` ('desktop' | 'phone'), optional `ready` (an expectation met once the app has started), and
// `states`: [state, …]. A state:
//   id          unique, short ('settings', 'settings.solvers')
//   title       the title of its mockup board ("Bureau, réglages, solveurs"); a state is a built screen, so its board
//               is never a proposal: no "(proposition)" (drop it on the canvas too)
//   page        the canvas page it belongs on (see PAGES)
//   from        the id of the state it is reached from (none: the app as it opens)
//   scenario    the data it needs (default: its parent's, else 'demo'); files of `scenarios/`
//   steps       how to go from `from` to this state (lib/steps.mjs)
//   expect      what shows the state is reached (lib/steps.mjs)
//   when        in words, what must be true for the state or its control to exist (data, setting, time, platform)
//   code        file:line where it is built, to find it again
//   changesData true when reaching it changes the data (the scenario is reset after it)
//   runsOn      'chrome' (default), 'electron' or 'device': where it can be checked; with `why` when not Chrome
//   orientation (phone) 'portrait' (default) or 'landscape'
//   landscape   (phone) false when the state has no landscape board; otherwise it is also played sideways as
//               `<id>~paysage`, titled "<title>, paysage" (the landscape canvas's board)
//   landscapeTitle (phone) the landscape board's title when it is not made that way
//   storage     localStorage entries this state and those under it need, added to the scenario's; or a function
//               of the scenario's seeded ids returning them
//   geolocation { latitude, longitude } the browser gives when asked (else the page's request is refused)
//   offline     true: the page is told there is no connection (navigator.onLine), for this state and those under it
//   also        other paths to the same screen: [{ from, steps, when? }], each played and checked like the state (id
//               `<id>@<n>`, `of: <id>`), with no picture or board of its own
export const PAGES = [
  'fenetre-principale',
  'ciel',
  'galerie',
  'importer',
  'photo',
  'cibles',
  'plans',
  'equipement',
  'reglages',
  'ciels-partages',
  'observatoires',
];

/** Fills the defaults and returns `{ states, byId, problems }`; `problems` lists what is wrong in words. */
export function validateMap(map) {
  const problems = [];
  if (!['desktop', 'phone'].includes(map.app))
    problems.push(`app must be "desktop" or "phone", not ${map.app}`);
  const byId = new Map();
  for (const s of map.states ?? []) {
    if (!s.id) problems.push(`a state has no id: ${JSON.stringify(s).slice(0, 80)}`);
    else if (byId.has(s.id)) problems.push(`two states have the id ${s.id}`);
    byId.set(s.id, s);
  }
  const titles = new Set();
  const states = (map.states ?? []).map((s) => ({ ...s }));
  // Each other path to a state (`also`) is played as a state of its own, `<id>@<n>`, with `of` naming the state: same
  // screen, same expectation and board, another way there.
  for (const s of [...states]) {
    (s.also ?? []).forEach((p, i) => {
      if (!p.from || !byId.has(p.from))
        problems.push(`${s.id}: also[${i}] from "${p.from}" does not exist`);
      const {
        also: _also,
        id: _id,
        from: _from,
        steps: _steps,
        scenario: _scenario,
        ...shared
      } = s;
      states.push({ ...shared, ...p, id: `${s.id}@${i + 1}`, of: s.id });
    });
  }
  // Phone: each state is also played held sideways, `<id>~paysage`, on its landscape board (the portrait board's title
  // + ", paysage", or `landscapeTitle`), unless `landscape: false` (no landscape board). Its path is the portrait one,
  // played sideways.
  const sideways = (title) => `${title}, paysage`;
  if (map.app === 'phone') {
    for (const s of [...states]) {
      if (s.of || s.landscape === false || s.orientation === 'landscape') continue;
      states.push({
        ...s,
        also: undefined,
        id: `${s.id}~paysage`,
        title: s.landscapeTitle ?? (s.title ? sideways(s.title) : s.title),
        orientation: 'landscape',
        landscapeOf: s.id,
      });
    }
  }
  const resolved = new Map(states.map((s) => [s.id, s]));
  for (const s of states) {
    s.runsOn ??= 'chrome';
    if (s.of) continue;
    if (!s.title) problems.push(`${s.id}: no title`);
    else if (titles.has(s.title)) problems.push(`${s.id}: the title "${s.title}" is used twice`);
    // A screen in the map is built: its board is no longer a proposal (retitle it on the canvas and here).
    if (/\(proposition\)/.test(s.title ?? ''))
      problems.push(`${s.id}: "${s.title}" is built, its board must drop "(proposition)"`);
    titles.add(s.title);
    if (!PAGES.includes(s.page))
      problems.push(`${s.id}: page "${s.page}" is not one of ${PAGES.join(', ')}`);
    if (s.from && !byId.has(s.from)) problems.push(`${s.id}: from "${s.from}" does not exist`);
    s.runsOn ??= 'chrome';
    if (!['chrome', 'electron', 'device'].includes(s.runsOn))
      problems.push(`${s.id}: runsOn "${s.runsOn}"`);
    if (s.runsOn !== 'chrome' && !s.why) problems.push(`${s.id}: runsOn ${s.runsOn} needs a "why"`);
    if (s.runsOn === 'chrome' && !s.expect) problems.push(`${s.id}: no expect`);
  }
  // A loop in `from` would never end.
  for (const s of states) {
    const seen = new Set();
    for (let c = s; c?.from; c = resolved.get(c.from)) {
      if (seen.has(c.id)) {
        problems.push(`${s.id}: its "from" chain loops`);
        break;
      }
      seen.add(c.id);
    }
  }
  const scenarioOf = (s) =>
    s.scenario ?? (s.from ? scenarioOf(resolved.get(s.from) ?? {}) : 'demo');
  for (const s of states) s.scenario = scenarioOf(s);
  return { states, byId: resolved, problems };
}
