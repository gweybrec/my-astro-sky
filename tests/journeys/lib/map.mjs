// The shape of a journey map (`tests/journeys/maps/<app>.mjs`), and its check.
//
// A map exports `app` ('desktop' | 'phone'), optional `ready` (an expectation met once the app has started), and
// `states`: [state, …]. A state:
//   id          unique, short ('settings', 'settings.solvers')
//   title       the title of its mockup board ("Bureau, réglages, solveurs")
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
//   storage     localStorage entries this state needs, added to the scenario's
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
  const resolved = new Map(states.map((s) => [s.id, s]));
  for (const s of states) {
    if (!s.title) problems.push(`${s.id}: no title`);
    else if (titles.has(s.title)) problems.push(`${s.id}: the title "${s.title}" is used twice`);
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
