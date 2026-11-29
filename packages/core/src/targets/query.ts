import type { DSO } from '../types';
import { dsoQueryVariants } from '../dso-query';
import { foldText, foldedWords, includesEveryWord } from '../text-fold';

function normalise(text: string): string {
  return foldText(text).replace(/\s+/g, '');
}

/**
 * True when the typed text appears in a target's name, one of its catalogue designations or its constellation (case,
 * accents, ligatures and spaces ignored: "ngc 7000" finds NGC7000), or does once a mistyped catalogue prefix is corrected
 * ("ngv 7000" too). The name also matches when it holds each typed word on its own ("nebuleuse amerique").
 */
export function matchesTargetQuery(dso: DSO, query: string): boolean {
  if (!normalise(query)) return true;
  const name = foldText(dso.displayName ?? '');
  const fields = [name, dso.id, dso.constellation ?? '', ...dso.catalogs].map(normalise);
  return (
    includesEveryWord(name, foldedWords(query)) ||
    dsoQueryVariants(query).some((variant) => {
      const q = normalise(variant);
      return fields.some((f) => f.includes(q));
    })
  );
}
