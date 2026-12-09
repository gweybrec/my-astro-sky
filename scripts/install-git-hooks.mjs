// Run by `npm install` (the `prepare` script): points git at the project's hooks in .githooks/. Does nothing outside
// a git checkout (a package tarball, a Docker build), and never fails the install.
import { execFileSync } from 'node:child_process';

try {
  const inside = execFileSync('git', ['rev-parse', '--is-inside-work-tree'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
  if (inside === 'true') {
    execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { stdio: 'ignore' });
  }
} catch {
  // No git, or not a checkout: nothing to install.
}
