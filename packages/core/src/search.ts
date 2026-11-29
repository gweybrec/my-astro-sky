import type { Star, DSO, DSOSearchResult } from './types';
import { getStars, getStarByHip } from './catalog/star-registry';
import { getDSOs, isOtherCatalogDso } from './catalog/dso-registry';
import { dsoQueryVariants } from './dso-query';
import type { StarSearchResult } from './domain/stars';
import { searchStarsRemote } from './platform/star-search';
import { t } from './i18n';
import { foldText, foldedWords, includesEveryWord } from './text-fold';

// Greek letter mapping for Latin input (alpha -> α, beta -> β, etc.)
const greekLetterMap: Record<string, string> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  iota: 'ι',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  omicron: 'ο',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  upsilon: 'υ',
  phi: 'φ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
};

/**
 * Normalize a search query by replacing Latin Greek letter names with Greek characters.
 * E.g., "alpha ori" -> "α ori", "beta per" -> "β per"
 */
function normalizeGreekLetters(query: string): string {
  let normalized = query;
  for (const [latin, greek] of Object.entries(greekLetterMap)) {
    // Match whole word boundaries to avoid partial replacements
    const regex = new RegExp(`\\b${latin}\\b`, 'gi');
    normalized = normalized.replace(regex, greek);
  }
  return normalized;
}

export interface SearchResult {
  star: Star;
  label: string;
  score: number;
}

function starLabel(star: Star): string {
  if (star.name) {
    if (star.bayer && star.constellation) {
      return `${star.name} (${star.bayer} ${star.constellation})`;
    }
    return star.name;
  }
  if (star.desig && star.constellation) {
    return `${star.desig} ${star.constellation}`;
  }
  if (star.flam && star.constellation) {
    return `${star.flam} ${star.constellation}`;
  }
  return `HIP ${star.hip} (${star.constellation || '?'}, mag ${star.mag.toFixed(1)})`;
}

export function searchStars(query: string, limit = 10): SearchResult[] {
  if (!query || query.length < 1) return [];

  const normalized = normalizeGreekLetters(query);
  const q = foldText(normalized).trim();
  const words = foldedWords(q);

  // Direct HIP lookup: "hip 12345" or "HIP12345" or pure number
  const hipMatch = q.match(/^hip\s*(\d+)$/i) || q.match(/^(\d+)$/);
  if (hipMatch) {
    const hip = parseInt(hipMatch[1], 10);
    const star = getStarByHip(hip);
    if (star) {
      return [{ star, label: starLabel(star), score: 100 }];
    }
    return [];
  }

  const results: SearchResult[] = [];

  for (const star of getStars()) {
    let score = 0;
    let label = '';

    // Match by proper name
    if (star.name) {
      const n = foldText(star.name);
      if (n === q) score = 100;
      else if (n.startsWith(q)) score = 80;
      else if (n.includes(q)) score = 60;
      else if (words.length > 1 && includesEveryWord(n, words)) score = 55;

      if (score > 0) {
        label = starLabel(star);
      }
    }

    // Match by Bayer designation
    if (score === 0 && star.desig) {
      const d = foldText(star.desig);
      const full = star.constellation ? foldText(`${star.desig} ${star.constellation}`) : d;

      if (full.startsWith(q) || d.startsWith(q)) score = 50;
      else if (full.includes(q) || d.includes(q)) score = 30;

      if (score > 0) {
        label = starLabel(star);
      }
    }

    // Match by Flamsteed designation (e.g. "47 UMa")
    if (score === 0 && star.flam && star.constellation) {
      const flamFull = foldText(`${star.flam} ${star.constellation}`);
      if (flamFull.startsWith(q)) score = 45;
      else if (flamFull.includes(q)) score = 25;

      if (score > 0) {
        label = starLabel(star);
      }
    }

    // Match by constellation
    if (score === 0 && star.constellation) {
      if (foldText(star.constellation).startsWith(q)) {
        score = 20;
        label = starLabel(star);
      }
    }

    if (score > 0) {
      // Boost brighter stars
      score += Math.max(0, (6 - star.mag) * 2);
      results.push({ star, label, score });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, limit);
}

export function getDSOTypeName(type: string): string {
  return t(`dso.types.${type}`) || t('dso.object');
}

function dsoLabel(dso: DSO): string {
  const typeName = getDSOTypeName(dso.type);
  const crossRefList = dso.catalogs.slice(1);
  const crossRefs = crossRefList.length ? ` (${crossRefList.join(' · ')})` : '';
  if (isOtherCatalogDso(dso)) {
    // In no named catalogue: the id is only a compact key, show the proper name
    const name = dso.displayName || dso.id;
    return `${name}${crossRefs || ` (${typeName})`}`;
  }
  if (dso.displayName) {
    // When the display name is just the spaced-out id (e.g. id "Abell24",
    // name "Abell 24"), don't repeat it — show the nicer spaced name alone.
    if (normCatId(dso.id) === normCatId(dso.displayName)) {
      return `${dso.displayName}${crossRefs}`;
    }
    return `${dso.id} – ${dso.displayName}${crossRefs}`;
  }
  return `${dso.id}${crossRefs || ` (${typeName})`}`;
}

/**
 * Normalize a catalog designation for matching by dropping whitespace and dots.
 * Catalog ids carry no internal spaces, and some aliases store the component
 * separator inconsistently — e.g. the canonical "PK 217+14.1" is stored as
 * "PK 217+14  1". Collapsing both to "pk217+141" lets either form match.
 */
function normCatId(s: string): string {
  return foldText(s).replace(/[\s.]+/g, '');
}

/** Each object's name as {@link foldText} reads it, with the name it was folded from (it changes with the language). */
const foldedNames = new WeakMap<DSO, { name: string; folded: string }>();
function foldedName(dso: DSO): string {
  const name = dso.displayName ?? '';
  let cached = foldedNames.get(dso);
  if (cached?.name !== name) {
    cached = { name, folded: foldText(name) };
    foldedNames.set(dso, cached);
  }
  return cached.folded;
}

/**
 * How well an object matches a search (`q` as {@link foldText} reads it, `qId` as {@link normCatId} reads it, `words`
 * its words); 0 when it does not.
 */
function dsoMatchScore(dso: DSO, q: string, qId: string, words: readonly string[]): number {
  // Normalize the id the same way as the query so id comparisons are symmetric
  // (an id carrying a dot, e.g. "PK"-style, still matches its dot-stripped query).
  const idNorm = normCatId(dso.id);
  const nameLower = foldedName(dso);
  // Check all catalog aliases (e.g. NGC1976 and LBN974 both find M42, and
  // Barnard33 finds IC434). Distinguish exact from prefix: an exact alias is
  // the precise designation the user typed and must rank with an exact id.
  const catsLower = dso.catalogs.map((c) => normCatId(c));

  // 1. Exact match on the primary id OR any catalog alias (the exact thing typed).
  //    e.g. "barnard33" → IC434 must beat "barnard330" (a mere id prefix).
  if (idNorm === qId || catsLower.some((c) => c === qId)) return 100;
  // 2. ID prefix match
  if (idNorm.startsWith(qId)) return 90;
  // 3. Exact name match
  if (nameLower && nameLower === q) return 80;
  // 4. Name starts with query
  if (nameLower && nameLower.startsWith(q)) return 70;
  // 5. Alias prefix match (e.g. "ngc19" → NGC1976, alias of M42)
  if (catsLower.some((c) => c.startsWith(qId))) return 60;
  // 6. Name contains query
  if (nameLower && nameLower.includes(q)) return 40;
  // 7. Partial ID match (e.g. "ngc70" matches "NGC7000")
  if (idNorm.includes(qId)) return 30;
  // 8. Name holds every word, each on its own ("nebuleuse amerique" finds "Nébuleuse de l'Amérique du Nord")
  if (words.length > 1 && includesEveryWord(nameLower, words)) return 20;
  return 0;
}

export function searchDSOs(query: string, limit = 10): DSOSearchResult[] {
  if (!query || query.length < 1) return [];

  // The typed text, and its reading with a mistyped catalogue prefix corrected ("ngv7000" → "ngc7000"): an object
  // takes the better score of the two.
  const queries = dsoQueryVariants(query).map((variant) => {
    const q = foldText(normalizeGreekLetters(variant)).trim();
    // Match catalog ids space- and dot-insensitively: "barnard 33", "ngc 1976",
    // "m 42" and "PK 217+14.1" resolve like "barnard33", "pk217+141", etc.
    return { q, qId: normCatId(q), words: foldedWords(q) };
  });
  const results: DSOSearchResult[] = [];

  for (const dso of getDSOs()) {
    let score = 0;
    for (const { q, qId, words } of queries)
      score = Math.max(score, dsoMatchScore(dso, q, qId, words));

    if (score > 0) {
      // Brightness boost — capped below the 10-point tier gap so an exact match
      // always outranks a prefix match regardless of object brightness.
      const mag = dso.mag ?? 14;
      score += Math.min(9, Math.max(0, (10 - mag) * 1.5));
      results.push({ dso, label: dsoLabel(dso), score });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, limit);
}

/**
 * The designation a search was looking for when it is not the object's main one: searching "NGC224" finds M31 through
 * its alias NGC224, which is returned. The alias the text names exactly comes first, else the first one it starts.
 * Undefined when the main designation (`catalogs[0]`, else the id) matches the text itself, or no alias does.
 */
export function searchedAlias(dso: DSO, query: string): string | undefined {
  const qIds = dsoQueryVariants(query)
    .map((variant) => normCatId(normalizeGreekLetters(variant).trim()))
    .filter(Boolean);
  if (qIds.length === 0) return undefined;
  const main = dso.catalogs[0] || dso.id;
  const mainId = normCatId(main);
  if (qIds.some((q) => mainId.startsWith(q)) || qIds.includes(normCatId(dso.id))) return undefined;
  const aliases = dso.catalogs.filter((c) => c !== main);
  return (
    aliases.find((c) => qIds.includes(normCatId(c))) ??
    aliases.find((c) => qIds.some((q) => normCatId(c).startsWith(q)))
  );
}

export interface UnifiedSearchResult {
  type: 'star' | 'dso';
  label: string;
  score: number;
  mag: number;
  ra: number;
  dec: number;
  star?: StarSearchResult;
  dso?: DSO;
}

export async function searchUnified(query: string, limit = 15): Promise<UnifiedSearchResult[]> {
  if (!query || query.length < 1) return [];

  const [starResults, dsoResults] = await Promise.all([
    searchStarsRemote(query, 8),
    Promise.resolve(searchDSOs(query, 8)),
  ]);

  const results: UnifiedSearchResult[] = [];

  for (const s of starResults) {
    results.push({
      type: 'star',
      label: s.label,
      score: s.score,
      mag: s.mag,
      ra: s.ra,
      dec: s.dec,
      star: s,
    });
  }

  for (const d of dsoResults) {
    results.push({
      type: 'dso',
      label: d.label,
      score: d.score,
      mag: d.dso.mag ?? 99,
      ra: d.dso.ra,
      dec: d.dso.dec,
      dso: d.dso,
    });
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, limit);
}
