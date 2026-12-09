import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { staleBuild } from '../journeys/lib/start.mjs';

// A kept build as `build()` leaves it: its files and the record of what it was made with.
const made: string[] = [];
function keptBuild(builtAt: number) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'journeys-build-test-'));
  made.push(dir);
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<html></html>');
  fs.writeFileSync(path.join(dir, 'data', 'dso.json'), '[1,2,3]');
  fs.writeFileSync(
    path.join(dir, '.journeys-build.json'),
    JSON.stringify({ builtAt, files: { 'index.html': 13, 'data/dso.json': 7 } }),
  );
  return dir;
}

afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('staleBuild', () => {
  it('keeps a whole build newer than every source', () => {
    expect(staleBuild(keptBuild(Date.now() + 3_600_000))).toBeNull();
  });

  it('builds again when the system removed some of its files', () => {
    const dir = keptBuild(Date.now() + 3_600_000);
    fs.rmSync(path.join(dir, 'data'), { recursive: true });
    expect(staleBuild(dir)).toBe('1 of its files missing or changed (data/dso.json…)');
  });

  it('builds again when a source is newer, or when there is no record', () => {
    expect(staleBuild(keptBuild(0))).toBe('a source changed since');
    const dir = keptBuild(Date.now() + 3_600_000);
    fs.rmSync(path.join(dir, '.journeys-build.json'));
    expect(staleBuild(dir)).toBe('no record of the last build');
  });
});
