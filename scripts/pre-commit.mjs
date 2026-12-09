// The pre-commit hook (.githooks/pre-commit). On the dev branch, replays the journey states the staged UI changes
// can alter (tests/journeys/play.mjs --staged, lib/affected.mjs: a commit with no UI change replays nothing), on the phone map then the desktop map, and refuses the commit if a state
// is not reached or one of its expectations fails. Differences with the boards are reported only, until the boards
// match the app. Other branches commit without it. Skipped with `git commit --no-verify`, by the user only.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

const repo = git('rev-parse', '--show-toplevel');
if (git('rev-parse', '--abbrev-ref', 'HEAD') !== 'dev') process.exit(0);
if (!git('diff', '--cached', '--name-only')) process.exit(0);

console.log('Journeys of the states this commit can change (this may take several minutes).');
console.log('To commit without them: git commit --no-verify');
if (git('diff', '--name-only'))
  console.log('Note: the apps are built from the working folder, changes not staged included.');

const play = path.join(repo, 'tests/journeys/play.mjs');
const runs = [
  [
    'phone',
    ...(fs.existsSync(path.join(repo, '.boards/phone/project'))
      ? ['--boards', 'phone', '--boards-advisory']
      : []),
  ],
  ['desktop'],
];
const failed = [];
for (const [map, ...extra] of runs) {
  console.log(`\n=== ${map} ===`);
  const { status } = spawnSync(
    process.execPath,
    ['--import', 'tsx', play, map, '--staged', '--no-coverage', ...extra],
    { cwd: repo, stdio: 'inherit' },
  );
  if (status !== 0) failed.push(map);
}
if (failed.length) {
  console.error(
    `\nCommit refused: the ${failed.join(' and ')} journeys failed (above). Fix them, or commit with --no-verify.`,
  );
  process.exit(1);
}
