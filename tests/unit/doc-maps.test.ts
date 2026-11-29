// Keeps the hand-written maps of the repository in step with the files they describe:
// the doc tables (docs/CLAUDE.md, .github/copilot-instructions.md, docs/_sidebar.md),
// the UI chapter lists, the router table of docs/dev/architecture.md, and the nested
// guides and skills tables of the root CLAUDE.md. Each check reads the folder itself,
// so adding a file without updating its map fails here.
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');
const mdIn = (rel: string) =>
  readdirSync(path.join(ROOT, rel))
    .filter((f) => f.endsWith('.md'))
    .sort();

const DOC_FILES = [
  ...mdIn('docs/user').map((f) => `docs/user/${f}`),
  ...mdIn('docs/dev').map((f) => `docs/dev/${f}`),
];
const UI_CHAPTERS = mdIn('docs/dev/ui');

/** Every tracked-or-new (not git-ignored) CLAUDE.md below the root, as repo-relative paths. */
function nestedGuides(): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
        walk(dir ? `${dir}/${entry.name}` : entry.name);
      } else if (entry.name === 'CLAUDE.md' && dir) {
        found.push(`${dir}/CLAUDE.md`);
      }
    }
  };
  walk('');
  let ignored = new Set<string>();
  try {
    // check-ignore exits 1 when nothing is ignored; that is not an error here.
    const out = execFileSync('git', ['check-ignore', '--stdin'], {
      cwd: ROOT,
      input: found.join('\n'),
      encoding: 'utf8',
    });
    ignored = new Set(out.split(/\r?\n/).filter(Boolean));
  } catch (err) {
    const stdout = (err as { stdout?: string }).stdout ?? '';
    ignored = new Set(stdout.split(/\r?\n/).filter(Boolean));
  }
  return found.filter((f) => !ignored.has(f)).sort();
}

/** Fails with a one-line message naming the map, instead of printing the whole map file. */
function expectMention(text: string, needle: string, map: string): void {
  expect(text.includes(needle), `${map} does not mention ${needle}`).toBe(true);
}

describe('doc maps', () => {
  const docsClaude = read('docs/CLAUDE.md');
  const copilot = read('.github/copilot-instructions.md');
  const sidebar = read('docs/_sidebar.md');

  it.each(DOC_FILES)('%s has a row in the docs/CLAUDE.md table', (file) => {
    expectMention(docsClaude, `| \`${file}\``, 'docs/CLAUDE.md');
  });

  it.each(DOC_FILES)('%s is listed in .github/copilot-instructions.md', (file) => {
    expectMention(copilot, `(../${file})`, '.github/copilot-instructions.md');
  });

  it.each(DOC_FILES)('%s is in docs/_sidebar.md', (file) => {
    expectMention(sidebar, `(${file.replace(/^docs\//, '')})`, 'docs/_sidebar.md');
  });

  it('no map points to a doc file that does not exist', () => {
    const rows = [...docsClaude.matchAll(/^\| `(docs\/[^`]+\.md)`/gm)].map((m) => m[1]);
    const links = [...copilot.matchAll(/\(\.\.\/(docs\/[^)]+\.md)\)/g)].map((m) => m[1]);
    const side = [...sidebar.matchAll(/\]\(((?:user|dev)\/[^)]+\.md)\)/g)].map(
      (m) => `docs/${m[1]}`,
    );
    const missing = [...rows, ...links, ...side].filter((f) => !existsSync(path.join(ROOT, f)));
    expect(missing).toEqual([]);
  });

  it('every list of the UI chapters names all of them', () => {
    const lists = [
      ...docsClaude.split(/\r?\n/).filter((l) => l.includes('`tokens.md`')),
      ...copilot.split(/\r?\n/).filter((l) => l.includes('`tokens.md`')),
    ];
    expect(lists.length).toBeGreaterThan(0);
    for (const line of lists) {
      for (const chapter of UI_CHAPTERS)
        expectMention(line, `\`${chapter}\``, `the line "${line.slice(0, 60)}…"`);
    }
  });

  it.each(UI_CHAPTERS)('docs/dev/ui-guidelines.md links the chapter %s', (chapter) => {
    expectMention(
      read('docs/dev/ui-guidelines.md'),
      `(ui/${chapter})`,
      'docs/dev/ui-guidelines.md',
    );
  });

  it.each(
    readdirSync(path.join(ROOT, 'server/routes'))
      .filter((f) => f.endsWith('.ts'))
      .sort(),
  )('docs/dev/architecture.md describes server/routes/%s', (file) => {
    const arch = read('docs/dev/architecture.md');
    expect(
      arch.includes(`\`${file}\``) || arch.includes(`routes/${file}`),
      `docs/dev/architecture.md does not mention ${file}`,
    ).toBe(true);
  });

  it.each(nestedGuides())('%s is in the nested guides table of the root CLAUDE.md', (file) => {
    expectMention(read('CLAUDE.md'), `| \`${file}\``, 'the root CLAUDE.md');
  });

  it.each(
    readdirSync(path.join(ROOT, '.claude/skills'), { withFileTypes: true })
      .filter(
        (d) => d.isDirectory() && existsSync(path.join(ROOT, '.claude/skills', d.name, 'SKILL.md')),
      )
      .map((d) => d.name)
      .sort(),
  )('the skill %s is in the skills table of the root CLAUDE.md', (skill) => {
    expectMention(read('CLAUDE.md'), `| \`${skill}\``, 'the root CLAUDE.md');
  });
});
