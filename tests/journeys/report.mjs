// Writes a page to review a journey map: npm run journeys:report -- <desktop|phone>
// One section per canvas page; for each state its board title, how to reach it (in words), when it exists, where it
// is in the code, and its picture from the last `npm run journeys -- <map> --shots`. The page and the pictures stay in
// the git-ignored .playwright-mcp/journeys/<map>/.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PAGES, validateMap } from './lib/map.mjs';
import { repo } from './lib/start.mjs';

const mapName = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'desktop';
const map = await import(
  pathToFileURL(path.join(repo, 'tests/journeys/maps', `${mapName}.mjs`)).href
);
const { states, byId, problems } = validateMap(map);
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}

const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
  );
const name = (t) =>
  t instanceof RegExp ? t.source.replace(/^\^/, '').replace(/\\/g, '') + '…' : t;
const target = (t) => {
  if (typeof t === 'string' || t instanceof RegExp) return `« ${name(t)} »`;
  if (t.near) return `« ${name(t.name)} » de la ligne « ${name(t.near)} »`;
  return `« ${name(t.text ?? t.name ?? t.label ?? t.selector)} »`;
};
const words = (s) => {
  if (s.click !== undefined) return `cliquer ${target(s.click)}`;
  if (s.hover !== undefined) return `survoler ${target(s.hover)}`;
  if (s.clickMap) return 'cliquer sur la carte';
  if (s.hoverMap) return 'survoler la carte';
  if (s.dragMap) return 'tracer sur la carte';
  if (s.fill) return `saisir « ${s.fill.text} » dans ${target({ label: s.fill.label })}`;
  if (s.select) return `choisir « ${s.select.option} »`;
  if (s.press) return `touche ${s.press}`;
  if (s.files) return `${target(s.files)}, choisir ${s.generate?.length ?? 0} photo(s)`;
  if (s.wait !== undefined) return `attendre ${target({ text: s.wait })}`;
  return JSON.stringify(s);
};
const chain = (state) => {
  const list = [];
  for (let s = state; s; s = s.from ? byId.get(s.from) : null) list.unshift(s);
  return list;
};

const dir = path.join(repo, '.playwright-mcp/journeys', mapName);
fs.mkdirSync(dir, { recursive: true });

// The coverage of the last run (play.mjs): controls never used, by the state where they first show; code never run.
const coverageFile = path.join(dir, 'coverage.json');
const coverage = fs.existsSync(coverageFile)
  ? JSON.parse(fs.readFileSync(coverageFile, 'utf8'))
  : null;
const unexploredAt = new Map();
const conditionsAt = new Map();
for (const c of coverage?.controls.controls ?? []) {
  if (c.conditions?.length) {
    if (!conditionsAt.has(c.home)) conditionsAt.set(c.home, []);
    conditionsAt.get(c.home).push(c);
  }
  if (c.used) continue;
  if (!unexploredAt.has(c.home)) unexploredAt.set(c.home, []);
  unexploredAt.get(c.home).push(c);
}
// Toggles that only turn a confirm button on or off: a condition for the state's "when" and its board.
const conditionList = (id) => {
  const list = conditionsAt.get(id);
  if (!list?.length) return '';
  const rows = list
    .map((c) => `<li>« ${esc(c.name)} » : ${c.conditions.map(esc).join(' ; ')}</li>`)
    .join('');
  return `<details class="todo"><summary>${list.length} condition(s) vue(s) par le balayage des bascules, à noter dans « Quand »</summary><ul>${rows}</ul></details>`;
};
const unexploredList = (id) => {
  const all = unexploredAt.get(id) ?? [];
  // Toggles the sweep found to change other controls: each is a state to add, with what it changed.
  const changing = all.filter((c) => c.changes);
  const list = all.filter((c) => !c.changes);
  const changingHtml = changing.length
    ? `<details class="todo" open><summary>${changing.length} bascule(s) qui changent l’interface : un état à ajouter pour chacune</summary><ul>${changing
        .map(
          (c) =>
            `<li><span class="layer">${esc(c.layer)}</span> « ${esc(c.name)} » : ${[
              ...c.changes.shown.slice(0, 6).map((x) => `+ ${x}`),
              ...c.changes.gone.slice(0, 6).map((x) => `− ${x}`),
              ...(c.changes.greyed ?? []).slice(0, 6).map((x) => `≈ ${x}`),
            ]
              .map(esc)
              .join(' ; ')}</li>`,
        )
        .join('')}</ul></details>`
    : '';
  if (!list.length) return changingHtml;
  const rows = list
    .sort((a, b) => a.layer.localeCompare(b.layer) || a.name.localeCompare(b.name))
    .map(
      (c) =>
        `<li><span class="layer">${esc(c.layer)}</span> ${esc(c.kind)} « ${esc(c.name)} »${
          c.closeFailure
            ? ` <b class="bad">ne ramène pas à l’écran d’avant (${esc(c.closeFailure)})</b>`
            : ''
        }</li>`,
    )
    .join('');
  return (
    changingHtml +
    `<details class="todo"><summary>${list.length} contrôle(s) jamais utilisé(s) par un parcours, vus d’abord ici</summary><ul>${rows}</ul></details>`
  );
};
const codeSection = () => {
  if (!coverage)
    return (
      '<p class="none">Pas de couverture : lancez npm run journeys -- ' +
      esc(mapName) +
      ' sans --only.</p>'
    );
  const lines = coverage.code.reduce((n, f) => n + f.lines, 0);
  const ran = coverage.code.reduce((n, f) => n + f.ran, 0);
  const rows = coverage.code
    .filter((f) => f.ran < f.lines)
    .slice(0, 80)
    .map((f) => {
      const ranges = f.notRun
        .slice(0, 12)
        .map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`))
        .join(', ');
      return `<tr><td class="code">${esc(f.file)}</td><td>${f.ran} / ${f.lines}</td><td class="code">${esc(ranges)}${f.notRun.length > 12 ? '…' : ''}</td></tr>`;
    })
    .join('');
  return `<p>${coverage.partial ? '<b>Passage partiel (--only) :</b> ' : ''}${coverage.controls.used} / ${coverage.controls.total} contrôles utilisés par un parcours ; ${ran} / ${lines} lignes de src/ et packages/ exécutées (${lines ? Math.round((100 * ran) / lines) : 0} %), au ${esc(coverage.at)}.</p>
<details><summary>Fichiers avec le plus de lignes jamais exécutées (80 premiers)</summary>
<table><tr><th>Fichier</th><th>Lignes exécutées</th><th>Lignes jamais exécutées</th></tr>${rows}</table></details>`;
};
const sections = PAGES.map((page) => {
  const list = states.filter((s) => s.page === page && !s.of);
  if (!list.length) return '';
  const pathOf = (s) =>
    chain(s)
      .flatMap((c) => c.steps ?? [])
      .map(words);
  const items = list
    .map((s) => {
      const steps = pathOf(s);
      const others = states
        .filter((o) => o.of === s.id)
        .map(
          (o) =>
            `<p><b>Aussi :</b> ${esc(pathOf(o).join(' → '))}${o.when && o.when !== s.when ? ` (${esc(o.when)})` : ''}</p>`,
        )
        .join('');
      const shot = fs.existsSync(path.join(dir, `${s.id}.png`))
        ? `<img src="${esc(s.id)}.png" loading="lazy" alt="">`
        : fs.existsSync(path.join(dir, `${s.id}.FAILED.png`))
          ? `<img class="failed" src="${esc(s.id)}.FAILED.png" loading="lazy" alt=""><p class="bad">Échec au dernier passage</p>`
          : `<p class="none">${s.runsOn === 'chrome' ? 'Pas encore d’image' : `À vérifier dans ${s.runsOn === 'electron' ? 'l’application Electron' : 'le téléphone'}`}</p>`;
      return `<article id="${esc(s.id)}">
  <h3>${esc(s.title)}</h3>
  <p class="id">${esc(s.id)} · scénario ${esc(s.scenario)}${s.runsOn !== 'chrome' ? ` · ${esc(s.runsOn)}` : ''}</p>
  <p><b>Chemin :</b> ${steps.length ? esc(steps.join(' → ')) : 'à l’ouverture de l’application'}</p>
  ${others}
  ${s.when ? `<p><b>Quand :</b> ${esc(s.when)}</p>` : ''}
  ${s.why ? `<p><b>Pourquoi hors de Chrome :</b> ${esc(s.why)}</p>` : ''}
  ${s.code ? `<p class="code">${esc(s.code)}</p>` : ''}
  ${shot}
  ${unexploredList(s.id)}
  ${conditionList(s.id)}
</article>`;
    })
    .join('\n');
  return `<section><h2>${esc(page)} (${list.length})</h2>\n${items}</section>`;
}).join('\n');

const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><title>Parcours ${esc(mapName)}</title>
<style>
body{font:14px/1.45 system-ui,sans-serif;margin:24px;background:#f6f6f4;color:#1b1b1b}
h1{margin:0 0 4px}section{margin-top:32px}h2{border-bottom:2px solid #ccc;padding-bottom:4px}
article{background:#fff;border:1px solid #ddd;border-radius:8px;padding:12px 16px;margin:12px 0;max-width:1000px}
h3{margin:0}.id{color:#777;margin:2px 0 8px;font-size:12px}.code{font-family:monospace;font-size:12px;color:#555}
img{max-width:100%;border:1px solid #ccc;border-radius:4px;margin-top:8px}.failed{outline:3px solid #c33}
.bad{color:#c33;font-weight:600}.none{color:#777;font-style:italic}
.todo{margin-top:8px}.todo summary{color:#a35a00;font-weight:600;cursor:pointer}.layer{color:#777}
table{border-collapse:collapse;font-size:12px}td,th{border:1px solid #ddd;padding:3px 6px;text-align:left;vertical-align:top}
</style></head><body>
<h1>Parcours de l'application : ${esc(mapName)}</h1>
<p>${states.filter((s) => !s.of).length} états, dont ${states.filter((s) => !s.of && s.runsOn !== 'chrome').length} à vérifier hors de Chrome. Généré depuis tests/journeys/maps/${esc(mapName)}.mjs.</p>
<section><h2>Couverture</h2>${codeSection()}</section>
${sections}
</body></html>`;
fs.writeFileSync(path.join(dir, 'index.html'), html);
console.log(path.join(dir, 'index.html'));
