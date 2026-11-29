/** Letters that Unicode does not split into a base letter and an accent, with how they are typed without them. */
const SPELLED_OUT: Record<string, string> = {
  œ: 'oe',
  Œ: 'oe',
  æ: 'ae',
  Æ: 'ae',
  ß: 'ss',
  ẞ: 'ss',
  ø: 'o',
  Ø: 'o',
  ł: 'l',
  Ł: 'l',
  đ: 'd',
  Đ: 'd',
};
const SPELLED_OUT_RE = /[œŒæÆßẞøØłŁđĐ]/g;
// eslint-disable-next-line no-control-regex
const ASCII_RE = /^[\x00-\x7f]*$/;

/**
 * Text as a search compares it: lower case, without accents, ligatures written out ("Nébuleuse du Cœur" → "nebuleuse
 * du coeur"), so a search typed without them still matches. Greek letters and other characters stay as they are.
 */
export function foldText(text: string): string {
  // Most catalogue ids are plain ASCII: lower case is all they need.
  if (ASCII_RE.test(text)) return text.toLowerCase();
  return text
    .replace(SPELLED_OUT_RE, (c) => SPELLED_OUT[c])
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/** The words of a search as {@link foldText} reads them ("Nébuleuse  Amérique" → ["nebuleuse", "amerique"]). */
export function foldedWords(query: string): string[] {
  return foldText(query).split(/\s+/).filter(Boolean);
}

/**
 * Whether folded `text` holds every one of `words`, each on its own, in any order ("nebuleuse amerique" finds
 * "nébuleuse de l'amérique du nord"). False when there are no words.
 */
export function includesEveryWord(text: string, words: readonly string[]): boolean {
  return words.length > 0 && words.every((w) => text.includes(w));
}
