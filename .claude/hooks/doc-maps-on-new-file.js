// PostToolUse hook: when Write creates a file that one of the repository's hand-written
// maps must list, tells Claude which maps to update. It only reminds; the check that
// fails is tests/unit/doc-maps.test.ts. The harness sends the hook payload as JSON on
// stdin — { tool_name, tool_input: { file_path, ... }, tool_response } — and a JSON
// `additionalContext` on stdout reaches Claude. `package.json` has "type": "module".
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let input = {};
try {
  input = JSON.parse(readFileSync(0, 'utf8') || '{}');
} catch (_) {}

if (input.tool_name !== 'Write') process.exit(0);
// Write reports `type: 'create'` for a new file; an overwrite needs no map change.
if (input.tool_response?.type && input.tool_response.type !== 'create') process.exit(0);

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const filePath = input.tool_input?.file_path || '';
const rel = path.relative(repoRoot, path.resolve(filePath)).split(path.sep).join('/');
if (!rel || rel.startsWith('..')) process.exit(0);

const RULES = [
  [
    /^docs\/(user|dev)\/[^/]+\.md$/,
    'the docs/CLAUDE.md table, .github/copilot-instructions.md (table and "when to read" list) and docs/_sidebar.md',
  ],
  [
    /^docs\/dev\/ui\/[^/]+\.md$/,
    'the ui-guidelines.md Contents, and every list of the UI chapters in docs/CLAUDE.md and .github/copilot-instructions.md',
  ],
  [
    /^server\/routes\/[^/]+\.ts$/,
    'the router table (or the routes/ notes) in docs/dev/architecture.md',
  ],
  [/^(.+\/)?CLAUDE\.md$/, 'the "Nested guides" table of the root CLAUDE.md'],
  [/^\.claude\/skills\/[^/]+\/SKILL\.md$/, 'the "Skills" table of the root CLAUDE.md'],
];

const maps = RULES.filter(([re]) => re.test(rel) && rel !== 'CLAUDE.md').map(([, m]) => m);
if (maps.length === 0) process.exit(0);

process.stdout.write(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PostToolUse',
      additionalContext: `New file ${rel}: add it to ${maps.join('; ')}. tests/unit/doc-maps.test.ts fails until you do.`,
    },
  }),
);
