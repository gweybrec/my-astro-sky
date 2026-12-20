// The pre-commit hook (.githooks/pre-commit). On the dev branch, refuses a change to the apps that is not shown to be
// followed everywhere: the last `npm run change` must have been made on the same files and the same boards, with
// nothing left to settle (tests/journeys/follow.mjs --gate, skill follow-change). It opens no screen itself, and lets
// through a commit that changes nothing of the apps. Other branches commit without it. Skipped with
// `git commit --no-verify`, by the user only.
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

const repo = git('rev-parse', '--show-toplevel');
if (git('rev-parse', '--abbrev-ref', 'HEAD') !== 'dev') process.exit(0);
if (!git('diff', '--cached', '--name-only')) process.exit(0);

const { status } = spawnSync(
  process.execPath,
  ['--import', 'tsx', path.join(repo, 'tests/journeys/follow.mjs'), '--gate'],
  { cwd: repo, stdio: 'inherit' },
);
process.exit(status ?? 1);
