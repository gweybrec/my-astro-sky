// The app's own French texts (desktop and phone), as the coverage of controls compares them: a control whose name is
// one of them is a control of the interface; any other name is data (a photo's or an object's name), and the control
// is a row of a list. Needs the TypeScript loader: the journeys run under `node --import tsx`.
import fr from '../../../packages/core/src/i18n/fr.ts';
import mobileFr from '../../../packages/core/src/i18n/mobile/fr.ts';

/** A text as the coverage compares it: spaces folded, numbers and {placeholders} as "#", at most 50 characters. */
export const normalizeText = (s) =>
  String(s ?? '')
    .replace(/\{[^}]*\}/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\d+([.,]\d+)?/g, '#')
    .slice(0, 50);

const strings = (o) =>
  Object.values(o ?? {}).flatMap((v) => (v && typeof v === 'object' ? strings(v) : [String(v)]));

/** Every text of the app, normalized. */
export const UI_TEXTS = [
  ...new Set([...strings(fr), ...strings(mobileFr)].map(normalizeText)),
].filter((s) => s.length > 0);

/** The words of the app's own texts, in lower case (markup and {placeholders} left out). */
const UI_WORDS = new Set(
  [...strings(fr), ...strings(mobileFr)].flatMap((t) =>
    t
      .replace(/<[^>]*>/g, ' ')
      .replace(/\{[^}]*\}/g, ' ')
      .toLowerCase()
      .split(/[^\p{L}]+/u)
      .filter(Boolean),
  ),
);

/** The words and numbers of a text, in lower case: what tells two texts apart. */
export const wordsOf = (s) =>
  String(s ?? '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}.:°]+/u)
    .map((w) => w.replace(/^[.:]+|[.:]+$/g, ''))
    .filter((w) => /[\p{L}\p{N}]/u.test(w));

/**
 * Whether a word is data rather than the interface's: a number (a magnitude, a time, a day) or a word no text of the
 * app uses (a month, an object's or a place's name).
 */
export const isDataWord = (w) => /\p{N}/u.test(w) || !UI_WORDS.has(w.toLowerCase());
