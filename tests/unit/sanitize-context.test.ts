import { describe, it, expect } from 'vitest';
import {
  sanitizeContext,
  MAX_SANITIZE_VALUE_LENGTH,
  MAX_SANITIZE_DEPTH,
  removeUserData,
} from '@myastrosky/core/platform/log-sanitize';

describe('sanitizeContext', () => {
  describe('primitive passthrough', () => {
    it('returns null for null', () => {
      expect(sanitizeContext(null)).toBeNull();
    });

    it('returns null for undefined', () => {
      expect(sanitizeContext(undefined)).toBeNull();
    });

    it('passes numbers through unchanged', () => {
      expect(sanitizeContext(42)).toBe(42);
      expect(sanitizeContext(-3.14)).toBe(-3.14);
    });

    it('passes booleans through unchanged', () => {
      expect(sanitizeContext(true)).toBe(true);
      expect(sanitizeContext(false)).toBe(false);
    });
  });

  describe('string handling', () => {
    it('returns a plain string unchanged', () => {
      expect(sanitizeContext('hello world')).toBe('hello world');
    });

    it('redacts astrometry apikey from strings', () => {
      const result = sanitizeContext('{"apikey":"topsecret","other":1}') as string;
      expect(result).not.toContain('topsecret');
      expect(result).toContain('[redacted]');
    });

    it('applies custom anonymize function to strings', () => {
      const anon = (s: string) => s.replace('/home/user/.config/app', '<userData>');
      expect(sanitizeContext('/home/user/.config/app/data.db', anon)).toBe('<userData>/data.db');
    });

    it('truncates strings longer than MAX_SANITIZE_VALUE_LENGTH', () => {
      const long = 'x'.repeat(MAX_SANITIZE_VALUE_LENGTH + 100);
      const result = sanitizeContext(long) as string;
      expect(result.length).toBeLessThanOrEqual(MAX_SANITIZE_VALUE_LENGTH + 20);
      expect(result).toContain('…[truncated]');
    });

    it('does not truncate strings exactly at the limit', () => {
      const exact = 'y'.repeat(MAX_SANITIZE_VALUE_LENGTH);
      const result = sanitizeContext(exact) as string;
      expect(result).toBe(exact);
    });
  });

  describe('secret key redaction in objects', () => {
    it('redacts "password" key', () => {
      const result = sanitizeContext({ password: 'hunter2' }) as Record<string, unknown>;
      expect(result.password).toBe('[redacted]');
    });

    it('redacts "token" key', () => {
      const result = sanitizeContext({ token: 'abc123' }) as Record<string, unknown>;
      expect(result.token).toBe('[redacted]');
    });

    it('redacts "apikey" and "api_key" variants', () => {
      const r1 = sanitizeContext({ apikey: 'k1' }) as Record<string, unknown>;
      const r2 = sanitizeContext({ api_key: 'k2' }) as Record<string, unknown>;
      const r3 = sanitizeContext({ 'api-key': 'k3' }) as Record<string, unknown>;
      expect(r1.apikey).toBe('[redacted]');
      expect(r2.api_key).toBe('[redacted]');
      expect(r3['api-key']).toBe('[redacted]');
    });

    it('redacts "secret", "session", "jwt", "authorization", "cookie" keys', () => {
      const obj = { secret: 'x', session: 'y', jwt: 'z', authorization: 'a', cookie: 'b' };
      const result = sanitizeContext(obj) as Record<string, unknown>;
      for (const key of Object.keys(obj)) {
        expect(result[key]).toBe('[redacted]');
      }
    });

    it('does not redact non-sensitive keys', () => {
      const result = sanitizeContext({ category: 'error', count: 3 }) as Record<string, unknown>;
      expect(result.category).toBe('error');
      expect(result.count).toBe(3);
    });

    it('is case-insensitive for key matching', () => {
      const result = sanitizeContext({ Password: 'secret', TOKEN: 'xyz' }) as Record<
        string,
        unknown
      >;
      expect(result.Password).toBe('[redacted]');
      expect(result.TOKEN).toBe('[redacted]');
    });
  });

  describe('Error objects', () => {
    it('serializes Error to { name, message, stack }', () => {
      const err = new Error('something went wrong');
      const result = sanitizeContext(err) as Record<string, unknown>;
      expect(result.name).toBe('Error');
      expect(result.message).toBe('something went wrong');
      expect(typeof result.stack).toBe('string');
    });

    it('applies anonymize to Error message and stack', () => {
      const anon = (s: string) => s.replace(/\/home\/user/g, '<home>');
      const err = new Error('/home/user/solver failed');
      err.stack = 'Error: /home/user/solver failed\n  at fn (/home/user/app.js:1:1)';
      const result = sanitizeContext(err, anon) as Record<string, unknown>;
      expect(result.message as string).not.toContain('/home/user');
      expect(result.stack as string).not.toContain('/home/user');
    });

    it('handles Error with no stack', () => {
      const err = new Error('bare');
      Object.defineProperty(err, 'stack', { value: undefined });
      const result = sanitizeContext(err) as Record<string, unknown>;
      expect(result.stack).toBeNull();
    });
  });

  describe('arrays', () => {
    it('recursively sanitizes array items', () => {
      const result = sanitizeContext([{ password: 'x' }, 'plain', 42]) as unknown[];
      expect((result[0] as Record<string, unknown>).password).toBe('[redacted]');
      expect(result[1]).toBe('plain');
      expect(result[2]).toBe(42);
    });
  });

  describe('nested objects', () => {
    it('recursively sanitizes nested values', () => {
      const obj = { outer: { inner: { password: 'secret' } } };
      const result = sanitizeContext(obj) as Record<string, unknown>;
      const inner = (result.outer as Record<string, unknown>).inner as Record<string, unknown>;
      expect(inner.password).toBe('[redacted]');
    });

    it('applies anonymize recursively to nested strings', () => {
      const anon = (s: string) => s.replace('PRIVATE', '<redacted>');
      const obj = { details: { file: 'PRIVATE/path' } };
      const result = sanitizeContext(obj, anon) as Record<string, unknown>;
      const details = result.details as Record<string, unknown>;
      expect(details.file).toBe('<redacted>/path');
    });
  });

  describe('depth limiting', () => {
    it(`stops recursing at depth ${MAX_SANITIZE_DEPTH} and returns '[max-depth-reached]'`, () => {
      // Build an object nested MAX_SANITIZE_DEPTH + 1 levels deep
      let nested: Record<string, unknown> = { leaf: 'value' };
      for (let i = 0; i < MAX_SANITIZE_DEPTH; i++) {
        nested = { child: nested };
      }
      const result = sanitizeContext(nested) as Record<string, unknown>;
      // Walk down MAX_SANITIZE_DEPTH levels — the deepest accessible node should be the sentinel
      let cursor: unknown = result;
      for (let i = 0; i < MAX_SANITIZE_DEPTH; i++) {
        cursor = (cursor as Record<string, unknown>).child;
      }
      expect(cursor).toBe('[max-depth-reached]');
    });
  });

  describe('non-serializable values', () => {
    it('converts a Symbol to its string representation', () => {
      const result = sanitizeContext(Symbol('debug')) as string;
      expect(typeof result).toBe('string');
      expect(result).toContain('Symbol');
    });

    it('converts a function to its string representation', () => {
      const result = sanitizeContext(() => {}) as string;
      expect(typeof result).toBe('string');
    });
  });
});

describe('removeUserData', () => {
  it('removes absolute paths of the machine and the phone, keeping only the type of a file', () => {
    expect(removeUserData(String.raw`ENOENT: open 'D:\Astro\2025\M31\stack.fits'`)).toBe(
      "ENOENT: open '[file].fits'",
    );
    expect(removeUserData(String.raw`EPERM: 'D:\My Photos\M31 final.fits'`)).toBe(
      "EPERM: '[file].fits'",
    );
    expect(removeUserData(String.raw`scan D:\Astro\2025: denied`)).toBe('scan [path]: denied');
    expect(removeUserData(String.raw`at /home/alice/astro/x; on \\nas\photos\m42`)).toBe(
      'at [path]',
    );
    expect(removeUserData('read content://media/external/images/1234')).toBe('read [path]');
    expect(removeUserData('cannot open /storage/emulated/0/DCIM/M42.jpg')).toBe(
      'cannot open [file].jpg',
    );
  });

  it('removes every name of a path, spaces included', () => {
    expect(removeUserData(String.raw`open C:\Users\Jean Dupont\Pictures\M31 final.fits`)).toBe(
      'open [file].fits',
    );
    expect(
      removeUserData(
        String.raw`ENOENT: no such file or directory, scandir 'D:\Astro\Nuit du 12 mars'`,
      ),
    ).toBe("ENOENT: no such file or directory, scandir '[path]'");
    expect(removeUserData(`EACCES: permission denied, mkdir '/home/jean/Astro photos/M31'`)).toBe(
      "EACCES: permission denied, mkdir '[path]'",
    );
    expect(removeUserData('read /storage/emulated/0/Download/Ciel de Paul.myastrosky')).toBe(
      'read [file].myastrosky',
    );
    expect(removeUserData(String.raw`ENOENT: open 'D:\x\Nébuleuse d'Orion.fits'`)).not.toMatch(
      /x|Nébuleuse|Orion/,
    );
  });

  it('removes what follows the home and temporary folders the desktop already replaced', () => {
    expect(removeUserData(String.raw`ENOENT: open '<home>\Pictures\Nuit du 12\M31.fits'`)).toBe(
      "ENOENT: open '[file].fits'",
    );
    expect(removeUserData(String.raw`scan <home>\Pictures\Nuit du 12 mars: denied`)).toBe(
      'scan [path]: denied',
    );
    expect(removeUserData('write <tmp>/solve-M31 final/x.axy')).toBe('write [file].axy');
  });

  it("removes the names of the user's files, and the words before a name not in quotes", () => {
    expect(removeUserData(`Could not read 'Orion nebula final.TIF' (bad header)`)).toBe(
      "Could not read '[file].TIF' (bad header)",
    );
    expect(removeUserData('M31_LRGB_2025-10-03.xisf is not supported')).toBe(
      '[file].xisf is not supported',
    );
    expect(removeUserData('import failed: ciel de Paul.myastrosky')).toBe(
      'import failed: [file].myastrosky',
    );
    expect(removeUserData('failed to read M31 final.fits')).toBe('[file].fits');
    expect(removeUserData('backup mes-photos-2026.json invalid')).toBe('[file].json invalid');
  });

  it("keeps the code locations of a stack trace and the app's own folders", () => {
    const stack =
      'TypeError: x\n    at save (http://localhost:5173/src/toast.ts:12:3)\n    at <app>/dist/index.js:4:1';
    expect(removeUserData(stack)).toBe(stack);
    expect(removeUserData('<userData>/data.db')).toBe('<userData>/data.db');
    expect(removeUserData(String.raw`    at f (C:\Work\My App\x.ts:3:9)` + '\n    at g')).toBe(
      '    at f ([path])\n    at g',
    );
  });

  it("keeps only the host of an outside server, and the app's own addresses whole", () => {
    expect(
      removeUserData(
        'GET https://ssp.imcce.fr/webservices/skybot/api/conesearch.php?RA=10.68&DEC=41.27&EPOCH=2460000.5 failed',
      ),
    ).toBe('GET https://ssp.imcce.fr/… failed');
    expect(
      removeUserData(
        'tile https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/2100/1400.png',
      ),
    ).toBe('tile https://s3.amazonaws.com/…');
    expect(removeUserData('at https://localhost/assets/index-a1b2.js:3:9')).toBe(
      'at https://localhost/assets/index-a1b2.js:3:9',
    );
  });

  it('drops the excerpt a JSON parse error quotes', () => {
    expect(removeUserData(`Unexpected token 'M', "My notes on M31" is not valid JSON`)).toBe(
      `Unexpected token 'M', "…" is not valid JSON`,
    );
  });

  it('removes quoted relative paths, and keeps module names and media types', () => {
    expect(removeUserData(`mkdir 'photos/Nuit du 12 mars' failed`)).toBe(`mkdir '[path]' failed`);
    expect(removeUserData(`open "Astro/Été/M31"`)).toBe(`open "[path]"`);
    expect(removeUserData(`Cannot find module './x' from '@scope/pkg'`)).toBe(
      `Cannot find module './x' from '@scope/pkg'`,
    );
    expect(removeUserData(`unsupported type 'image/png'`)).toBe(`unsupported type 'image/png'`);
  });

  it('keeps each file type when several names follow one another', () => {
    expect(removeUserData(`copy 'D:\\a\\M31 final.fits' to 'D:\\b\\M31 final.jpg'`)).toBe(
      `copy '[file].fits' to '[file].jpg'`,
    );
  });

  describe('leaves no word of a folder or file name, whatever the message', () => {
    // Names as people write them: everything Windows, macOS, Linux and Android allow in a name
    // (spaces, double or non-breaking spaces, accents, other scripts, emoji, apostrophes straight or
    // typographic, commas, semicolons, brackets paired or not, & # % + ! $ @ ~ =, several dots).
    const folders = [
      'Jean Dupont',
      'Nuit du 12 mars',
      "Ciel d'été",
      'Ciel d’automne',
      'Astro photos 2025',
      'Été.v2',
      'M31, M32 et M110',
      'Lune; Soleil',
      'Archives [2024]',
      'Galaxies {old}',
      'Jupiter & Saturne #3 +50% !',
      'Planètes  doubles',
      'Comètes\u00A0brillantes',
      'Туманность Ориона',
      'オリオン座',
      '🌌 Voie lactée',
      'Orion (ancien',
      'Pléiades) bis',
      '$argent @maison ~tilde =egal',
    ];
    const files = [
      'M31 final',
      'Nébuleuse Orion',
      "Ciel de Paul l'été",
      'mes-photos 2026',
      'NGC 7000 (crop)',
      'NGC 2244 [recadré]',
      'M42, version finale',
      'Lune; essai',
      'Andromède.final.v2',
      'Pluton (essai',
      'Mars) brute',
      "Paul'",
    ];
    const exts = [
      'fits',
      'FITS',
      'fz',
      'jpg',
      'TIF',
      'xisf',
      'cr3',
      'ser',
      'myastrosky',
      'json',
      'zip',
    ];
    // Where a path starts on each system (Windows drive, long-path prefix, network share, a drive-less
    // Windows path, Linux and macOS home, root, ~, %USERPROFILE%, $HOME, Android storage and its
    // storage ids, file:// and content:// addresses, the folders the desktop anonymiser replaced).
    const roots = [
      'C:\\Users\\',
      'd:\\Astro\\',
      'D:/Astro/',
      '\\\\?\\C:\\Users\\',
      '\\\\nas\\photos\\',
      '\\Users\\',
      '/home/',
      '/Users/',
      '/root/',
      '/Volumes/Disque externe/',
      '~/',
      '%USERPROFILE%\\',
      '$HOME/',
      '/storage/emulated/0/Download/',
      '/storage/1A2B-3C4D/DCIM/',
      '/sdcard/DCIM/',
      'primary:DCIM/',
      'file:///C:/Users/',
      'content://com.android.externalstorage.documents/',
      '<home>\\Pictures\\',
      '<home>/Pictures/',
      '<tmp>/',
    ];
    // How Node, the libraries and the app write a path in a message.
    const templates = [
      (p: string) => `ENOENT: no such file or directory, open '${p}'`,
      (p: string) => `ENOENT: no such file or directory, open '${p}' (code 2)`,
      (p: string) => `EACCES: permission denied, mkdir "${p}"`,
      (p: string) => `ENOENT: no such file or directory, scandir '${p}'`,
      (p: string) => `open ${p}`,
      (p: string) => `\topen ${p}`,
      (p: string) => `cannot read ${p}: bad header`,
      (p: string) => `${p}: not found`,
      (p: string) => `copy ${p}, then retry`,
      (p: string) => `step; open ${p}; then retry`,
      (p: string) => `    at read (${p})`,
      (p: string) => `failed on ${p}\n    at next (<app>/dist/x.js:1:2)`,
    ];
    const words = (name: string) => name.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
    // A whole word of the name, not the same letters inside another word ('de' in 'denied').
    const asWord = (w: string) =>
      new RegExp(String.raw`(?<![\p{L}\p{N}])${w}(?![\p{L}\p{N}])`, 'u');

    it('for paths to a folder', () => {
      for (const root of roots)
        for (const folder of folders)
          for (const template of templates) {
            const sep = root.includes('\\') ? '\\' : '/';
            const input = template(`${root}${folder}${sep}${folder}`);
            const out = removeUserData(input);
            for (const w of words(folder)) expect(out, `${input}\n→ ${out}`).not.toMatch(asWord(w));
            expect(out).toContain('[path]');
          }
    });

    it('for paths to a file, keeping only its type', () => {
      // Every root, message and file name, with the folders and types taken in turn.
      let n = 0;
      for (const root of roots)
        for (const template of templates)
          for (const file of files) {
            n += 1;
            const folder = folders[n % folders.length];
            const ext = exts[n % exts.length];
            const sep = root.includes('\\') ? '\\' : '/';
            const input = template(`${root}${folder}${sep}${file}.${ext}`);
            const out = removeUserData(input);
            for (const w of [...words(folder), ...words(file)])
              expect(out, `${input}\n→ ${out}`).not.toMatch(asWord(w));
            expect(out, `${input}\n→ ${out}`).toContain(`[file].${ext}`);
          }
    });

    it('for every folder and every type', () => {
      for (const folder of folders)
        for (const file of files)
          for (const ext of exts) {
            const input = `ENOENT: open 'C:\\Users\\${folder}\\${file}.${ext}'`;
            const out = removeUserData(input);
            expect(out, `${input}\n→ ${out}`).toBe(`ENOENT: open '[file].${ext}'`);
          }
    });

    it('in linear time, even on a long text', () => {
      // 64 KB of words with no file name, quotes inside words, colons: a pattern that tries again at
      // every word takes seconds on these, a linear one milliseconds.
      const n = 16384;
      const texts = [
        'abc '.repeat(n),
        "a'b ".repeat(n),
        'a"b '.repeat(n),
        'a/b '.repeat(n),
        'a.fitsx '.repeat(n / 2),
        `open C:\\Users\\${'a b: '.repeat(n / 2)}`,
        `'${"l'é ".repeat(n)}`,
        '((((('.repeat(n),
      ];
      const start = performance.now();
      for (const text of texts) removeUserData(text);
      expect(performance.now() - start).toBeLessThan(1000);
    });

    it('for file names alone, quoted or not', () => {
      for (const file of files)
        for (const ext of exts)
          for (const input of [
            `Could not read '${file}.${ext}'`,
            `Could not read "${file}.${ext}" (bad header)`,
            `Could not read: ${file}.${ext}`,
            `${file}.${ext} is not supported`,
            `Could not read photos/${file}.${ext}`,
            `skipped: ${file}.${ext}, ${file}.${ext}`,
          ]) {
            const out = removeUserData(input);
            for (const w of words(file)) expect(out, `${input}\n→ ${out}`).not.toMatch(asWord(w));
            expect(out).toContain(`[file].${ext}`);
          }
    });
  });

  it('is applied to every string of a context', () => {
    expect(sanitizeContext({ detail: String.raw`open E:\photos\m1.fits` })).toEqual({
      detail: 'open [file].fits',
    });
  });
});
