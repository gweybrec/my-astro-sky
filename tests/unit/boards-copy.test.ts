import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { plan, readCopy, take } from '../../scripts/boards-copy.mjs';

const sha = (text: string) => crypto.createHash('sha256').update(text).digest('hex');

let root: string;
let fetched: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'boards-'));
  fetched = fs.mkdtempSync(path.join(os.tmpdir(), 'fetched-'));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(fetched, { recursive: true, force: true });
});

const write = (dir: string, file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
};
const listing = (version: string, files: Record<string, string>) => ({
  version,
  files: [
    { path: 'SKILL.md', size: 10, sha256: sha('type'), of_type: true },
    ...Object.entries(files).map(([p, text]) => ({
      path: p,
      size: text.length,
      sha256: sha(text),
    })),
  ],
});

describe('boards-copy', () => {
  it('fetches every board file of a new copy, never the type files', () => {
    expect(
      plan(listing('v1', { 'project/A.dc.html': 'a', 'project/canvas.json': '{}' }), null),
    ).toEqual([['project/A.dc.html', 'project/canvas.json']]);
  });

  it('copies the fetched files in, then fetches only what changed', () => {
    const v1 = listing('v1', { 'project/A.dc.html': 'a', 'project/B.dc.html': 'b' });
    write(fetched, 'project/A.dc.html', 'a');
    write(fetched, 'project/B.dc.html', 'b');
    expect(take('phone', v1, fetched, root)).toMatchObject({
      copied: ['project/A.dc.html', 'project/B.dc.html'],
    });
    expect(readCopy('phone', root)?.version).toBe('v1');

    const v2 = listing('v2', { 'project/A.dc.html': 'a2', 'project/C.dc.html': 'c' });
    expect(plan(v2, readCopy('phone', root))).toEqual([['project/A.dc.html', 'project/C.dc.html']]);
    write(fetched, 'project/A.dc.html', 'a2');
    write(fetched, 'project/C.dc.html', 'c');
    expect(take('phone', v2, fetched, root)).toMatchObject({
      copied: ['project/A.dc.html', 'project/C.dc.html'],
      removed: ['project/B.dc.html'],
      version: 'v2',
    });
    expect(fs.readFileSync(path.join(root, 'phone/project/A.dc.html'), 'utf8')).toBe('a2');
    expect(fs.existsSync(path.join(root, 'phone/project/B.dc.html'))).toBe(false);
  });

  it('refuses a fetched file that is not the one listed', () => {
    write(fetched, 'project/A.dc.html', 'other');
    expect(() => take('phone', listing('v1', { 'project/A.dc.html': 'a' }), fetched, root)).toThrow(
      /fingerprint/,
    );
  });

  it('splits the files to fetch into batches of 32 at most', () => {
    const files = Object.fromEntries(
      Array.from({ length: 40 }, (_, i) => [`project/B${i}.dc.html`, `b${i}`]),
    );
    expect(plan(listing('v1', files), null).map((b) => b.length)).toEqual([32, 8]);
  });
});
