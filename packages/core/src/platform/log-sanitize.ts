export const MAX_SANITIZE_VALUE_LENGTH = 4096;
export const MAX_SANITIZE_DEPTH = 5;

const REDACT_KEY_RE =
  /(password|passwd|secret|token|api[-_]?key|authorization|cookie|set-cookie|session|jwt)/i;

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

// Shared by the desktop's log file (electron/error-logger.ts) and the phone's (apps/mobile/src/error-log.ts).

const ASTROMETRY_KEY_JSON_RE = /("apikey"\s*:\s*")([^"\\]*(?:\\.[^"\\]*)*)(")/gi;
const ASTROMETRY_KEY_JSON_URLENC_RE = /(%22apikey%22%3A%22)(.*?)(%22)/gi;
const API_KEY_FORM_RE = /(apikey=)([^&\s]+)/gi;
const ASTROMETRY_ENV_ASSIGN_RE = /(ASTROMETRY_API_KEY\s*[=:]\s*)([^\s,;]+)/gi;

function redactPattern(input: string, re: RegExp, valueGroup: number): string {
  return input.replace(re, (...args: string[]) => {
    const match = args[0];
    const groups = args.slice(1, -2);
    if (groups.length < valueGroup) return match;
    groups[valueGroup - 1] = '[redacted]';
    let rebuilt = '';
    let cursor = 0;
    const full = match;
    for (let i = 0; i < groups.length; i += 1) {
      const g = args[i + 1];
      const idx = full.indexOf(g, cursor);
      if (idx === -1) return match;
      rebuilt += full.slice(cursor, idx);
      rebuilt += groups[i];
      cursor = idx + g.length;
    }
    rebuilt += full.slice(cursor);
    return rebuilt;
  });
}

/**
 * Replaces API keys in a text written to a log: `knownSecrets` (the configured astrometry.net key)
 * wherever they appear, and any value that looks like one (`"apikey":"…"`, `apikey=…`).
 */
export function redactSecrets(input: string, knownSecrets: readonly string[] = []): string {
  let out = input;

  for (const secret of knownSecrets) {
    const key = secret.trim();
    if (key) out = out.split(key).join('[redacted]');
  }

  out = redactPattern(out, ASTROMETRY_KEY_JSON_RE, 2);
  out = redactPattern(out, ASTROMETRY_KEY_JSON_URLENC_RE, 2);
  out = redactPattern(out, API_KEY_FORM_RE, 2);
  out = redactPattern(out, ASTROMETRY_ENV_ASSIGN_RE, 2);

  return out;
}

// A file the user picked, made or shared: a photo, a video, a solution, a backup, a shared sky, an
// export. Code files (.js, .ts, .vue) are not in the list, so a stack trace keeps its locations.
const USER_FILE_EXT =
  'fits?|fts|fz|jpe?g|png|tiff?|xisf|cr2|cr3|nef|arw|dng|raf|orf|rw2|pef|srw|heic|heif|webp|gif|bmp|ser|avi|mp4|mov|mkv|myastrosky|zip|7z|rar|tar|gz|json|csv|txt|ini|cfg|wcs|new|axy|hzn|pdf|svg|xml';
const USER_EXT_RE = new RegExp(String.raw`\.(` + USER_FILE_EXT + String.raw`)\b`, 'gi');
const EXT_AHEAD = String.raw`\.(?:` + USER_FILE_EXT + String.raw`)\b`;
const ENDS_WITH_USER_EXT_RE = new RegExp(String.raw`\.(?:` + USER_FILE_EXT + String.raw`)$`, 'i');

// An apostrophe or a double quote followed by a letter or digit of any script, or by a file's
// extension, is part of a name ("Ciel d'été", "Paul'.fits", 'say "hi".fits'); otherwise it opens or
// closes a quote.
const L = String.raw`[\p{L}\p{N}]`;
const GOES_ON = String.raw`(?=` + L + String.raw`|` + EXT_AHEAD + String.raw`)`;
const CLOSES = String.raw`(?!` + L + String.raw`|` + EXT_AHEAD + String.raw`)`;

// The start of an absolute path of the user's machine or phone: a drive (also `\\?\C:\`), a network
// share, a home or storage folder, `~`, `%USERPROFILE%` or `$HOME`, a file:// or content:// address,
// an Android storage id, or the home and temporary folders the desktop's path anonymiser already
// replaced. The app's own folders (`<app>`, `<resources>`, `<appRoot>`, `<userData>`) are left: what
// follows them is the app's code and its own files.
const PATH_START = [
  String.raw`\b[A-Za-z]:[\\/](?!<)`,
  String.raw`\\\\(?=[^\s\\])`,
  String.raw`(?<![\w\\])\\(?:Users|Documents and Settings)\\`,
  String.raw`\b(?:file|content):\/\/\/?(?!<)`,
  String.raw`(?<![\w.:<>])\/(?:home|Users|root|data|storage|sdcard|mnt|media|Volumes|var|tmp|private|run|opt|srv)\/`,
  String.raw`(?<![\w~])~[\\/]`,
  String.raw`%\w+%[\\/]`,
  String.raw`\$HOME[\\/]`,
  String.raw`\b(?:primary|home|[0-9A-F]{4}-[0-9A-F]{4}):(?=[^\s\\/])(?=\S*\/)`,
  String.raw`<(?:home|tmp|user-path)>`,
].join('|');
const STARTS_WITH_PATH_RE = new RegExp(String.raw`^(?:` + PATH_START + String.raw`)`, 'iu');
// A relative path ('photos/Nuit du 12 mars'): a separator with a space or a letter outside ASCII.
// Module names ('./x', '@scope/pkg', 'node:fs'), addresses and media types ('image/png') stay.
const NOT_A_USER_PATH_RE =
  /^(?:\.{1,2}[\\/]|@|node:|[a-z][\w+.-]*:\/\/|<(?:app|resources|appRoot|userData)>)/i;
function looksLikeRelativeUserPath(text: string): boolean {
  return /[\\/]/.test(text) && /[\s\u0080-\uFFFF]/.test(text) && !NOT_A_USER_PATH_RE.test(text);
}

// A quoted text, in single quotes as Node writes them or in double quotes, quotes inside a name included.
const QUOTED_RE = new RegExp(
  String.raw`(?<!` +
    L +
    String.raw`)'((?:[^'\r\n]|'` +
    GOES_ON +
    String.raw`)*)'` +
    CLOSES +
    String.raw`|(?<!` +
    L +
    String.raw`)"((?:[^"\r\n]|"` +
    GOES_ON +
    String.raw`)*)"` +
    CLOSES,
  'giu',
);
// A path not in quotes: a name can hold spaces, commas, semicolons, brackets and quotes, so it runs
// to the end of the line, a quote that closes, a closing bracket that ends the line (the end of a
// stack frame's location) or a ": " (the message going on).
const UNQUOTED_USER_PATH_RE = new RegExp(
  String.raw`(?:` +
    PATH_START +
    String.raw`)(?:[^'"<>|\r\n]|['"]` +
    GOES_ON +
    String.raw`)*?(?=:\s|:?$|['"]` +
    CLOSES +
    String.raw`|\)[^\S\r\n]*$|[<>|\r\n])`,
  'gimu',
);
// A file name not in quotes, with the words before it: nothing tells where a name with spaces starts
// ('failed to read M31 final.fits'), so a few words too many go. A word holds anything but spaces,
// `<>|:` and quotes that close; it never starts with a placeholder already put. Each run of words
// is read once and cut after its last file name (see `removeNamesFromRun`), so a long text costs
// no more than its length.
const WORD = String.raw`(?!\[(?:file|path)\])(?:[^\s'"<>|:]|['"]` + GOES_ON + String.raw`)+`;
const WORD_RUN_RE = new RegExp(
  String.raw`(?<![^\s'"<>|:])(?:` + WORD + String.raw`[^\S\r\n]+)*` + WORD,
  'giu',
);

/** A run of words up to its last file name becomes `[file].<type>`; the words after it stay. */
function removeNamesFromRun(run: string): string {
  const last = [...run.matchAll(USER_EXT_RE)].at(-1);
  if (!last) return run;
  return `[file].${last[1]}${run.slice(last.index + last[0].length)}`;
}

/** What a user's path or file name becomes: only the type of its file is kept (`[file].fits`), else `[path]`. */
function placeholderFor(text: string): string {
  const ext = [...text.matchAll(USER_EXT_RE)].at(-1)?.[1];
  return ext ? `[file].${ext}` : '[path]';
}

/** A quoted path or name of the user's becomes its placeholder; any other quoted text stays. */
function replaceQuoted(match: string, single?: string, double?: string): string {
  const inner = single ?? double ?? '';
  const quote = single !== undefined ? "'" : '"';
  if (
    STARTS_WITH_PATH_RE.test(inner) ||
    ENDS_WITH_USER_EXT_RE.test(inner) ||
    looksLikeRelativeUserPath(inner)
  ) {
    return `${quote}${placeholderFor(inner)}${quote}`;
  }
  return match;
}

// The address of an outside server keeps only its host: its path and query can hold what was asked
// (a field of the sky and a date, a map tile near the user). The app's own addresses (localhost,
// the phone's https://localhost) stay whole: they are the code locations of a stack trace.
const EXTERNAL_URL_RE =
  /\b(https?):\/\/(?!localhost[:/]|127\.0\.0\.1[:/])([^\s/'"<>)]+)[^\s'"<>)]*/g;

/**
 * Removes from a text written to a log what could be the user's data: a path or a name of a photo,
 * data or backup file keeps only the type of the file (`[file].fits`), a folder becomes `[path]`.
 * When in doubt it removes more. With `redactSecrets`, the log holds only what the app itself says,
 * never the user's file names, folders or keys.
 */
export function removeUserData(input: string): string {
  return (
    input
      // A JSON parse error quotes the start of what it read, which can be a file of the user's.
      .replace(/"(?:[^"\\]|\\.)*"(?= is not valid JSON)/g, '"…"')
      .replace(EXTERNAL_URL_RE, '$1://$2/…')
      .replace(QUOTED_RE, replaceQuoted)
      .replace(UNQUOTED_USER_PATH_RE, (path) => placeholderFor(path))
      .replace(WORD_RUN_RE, removeNamesFromRun)
  );
}
/**
 * Recursively sanitizes an unknown value for safe inclusion in a log record.
 * Strings are redacted for secrets and then passed through the anonymize function.
 * Object keys matching sensitive patterns are replaced with '[redacted]'.
 * Depth and value length are bounded to prevent runaway serialization.
 */
export function sanitizeContext(
  value: unknown,
  anonymize: (s: string) => string = (s) => s,
  depth = 0,
  knownSecrets: readonly string[] = [],
): Json {
  if (value === null || value === undefined) return null;

  if (typeof value === 'string') {
    const cleaned = removeUserData(anonymize(redactSecrets(value, knownSecrets)));
    return cleaned.length > MAX_SANITIZE_VALUE_LENGTH
      ? `${cleaned.slice(0, MAX_SANITIZE_VALUE_LENGTH)}…[truncated]`
      : cleaned;
  }

  if (typeof value === 'number' || typeof value === 'boolean') return value;

  if (value instanceof Error) {
    return {
      name: value.name,
      message: removeUserData(anonymize(redactSecrets(value.message, knownSecrets))),
      stack: value.stack
        ? (sanitizeContext(value.stack, anonymize, depth + 1, knownSecrets) as string)
        : null,
    };
  }

  if (depth >= MAX_SANITIZE_DEPTH) return '[max-depth-reached]';

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeContext(item, anonymize, depth + 1, knownSecrets));
  }

  if (typeof value === 'object') {
    const out: { [key: string]: Json } = {};
    for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
      out[key] = REDACT_KEY_RE.test(key)
        ? '[redacted]'
        : sanitizeContext(raw, anonymize, depth + 1, knownSecrets);
    }
    return out;
  }

  return String(value);
}
