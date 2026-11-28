// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The desktop's log file, end to end: the path anonymiser (<home>, <userData>) followed by the
// shared sanitizer, as electron/error-logger.ts chains them before writing a record.
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-error-log-'));
const home = 'C:\\Users\\Jean Dupont';

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => (name === 'home' ? home : name === 'userData' ? userData : ''),
    getAppPath: () => 'C:\\Program Files\\MyAstroSky\\resources\\app.asar',
    getVersion: () => '0.0.0-test',
    getName: () => 'MyAstroSky',
  },
  ipcMain: { handle: vi.fn() },
  shell: { openPath: vi.fn() },
}));

const { logMainError } = await import('../../electron/error-logger');

function records(): Array<Record<string, unknown>> {
  const dir = path.join(userData, 'logs');
  return fs
    .readdirSync(dir)
    .filter((f) => f.startsWith('my-astro-sky-errors-'))
    .flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/).filter(Boolean))
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe('the desktop error log file', () => {
  beforeAll(() => {
    const err = new Error(
      "ENOENT: no such file or directory, open 'C:\\Users\\Jean Dupont\\Pictures\\Nuit du 12 mars\\Ciel d'été M31.fits'",
    );
    err.stack = `${err.message}\n    at read (C:\\Program Files\\MyAstroSky\\resources\\app.asar\\dist\\x.js:1:2)`;
    logMainError('photo_read_failed', err, {
      detail: 'scan C:\\Users\\Jean Dupont\\Pictures\\Astro photos: denied',
      other: 'D:\\Astro\\Nébuleuse Orion\\final.xisf',
    });
  });

  afterAll(() => fs.rmSync(userData, { recursive: true, force: true }));

  it('keeps no word of the folders, files or user name', () => {
    const text = JSON.stringify(records());
    for (const word of [
      'Jean',
      'Dupont',
      'Pictures',
      'Nuit',
      'mars',
      'Ciel',
      'été',
      'M31',
      'Astro photos',
      'Nébuleuse',
      'Orion',
      'final',
    ])
      expect(text).not.toContain(word);
  });

  it("keeps the file types, the error and the app's code locations", () => {
    const [record] = records();
    expect(record.message).toBe("ENOENT: no such file or directory, open '[file].fits'");
    expect(record.stack).toContain('at read (<app>');
    expect(record.context).toEqual({ detail: 'scan [path]: denied', other: '[file].xisf' });
  });
});
