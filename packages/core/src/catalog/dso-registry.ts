import type { DSO, DSOType, DSOUserOverride, PhotoCorrespondence, Point } from '../types';
import { invalidateProjections } from '../projection';
import { fitPhotoSkyModel, type PhotoSkyModel } from '../photo-sky-model';
import { foldText, foldedWords, includesEveryWord } from '../text-fold';

const dsos: DSO[] = [];
const dsoById = new Map<string, DSO>();

/**
 * Old id → current id, for objects renamed in the catalogue. Saved photos, plans and
 * overrides may still hold the old id, so {@link getDSOById} resolves it; the old id is
 * never shown. (These objects used to carry an invented "LPN-" prefix.)
 */
const LEGACY_DSO_IDS: Readonly<Record<string, string>> = {
  'LPN-Sh2216': 'SH2-216',
  'LPN-Outters4': 'Outters4',
  'LPN-TK1': 'TK1',
  'LPN-TK2': 'TK2',
  'LPN-WeDe1': 'WeDe1',
  'LPN-PuWe1': 'PuWe1',
  'LPN-PFP1': 'PFP1',
  'LPN-IsWe1': 'IsWe1',
  'LPN-IsWe2': 'IsWe2',
  'LPN-HFG1': 'HFG1',
  'LPN-EGB1': 'EGB1',
  'LPN-EGB6': 'EGB6',
  'LPN-MWP1': 'MWP1',
  'LPN-Jacoby1': 'Jacoby1',
  'LPN-HDW3': 'HDW3',
  'LPN-DeHt5': 'DeHt5',
  'LPN-LoTr5': 'LoTr5',
  'LPN-Ko2-2': 'Ko2-2',
  'LPN-JnEr1': 'JnEr1',
  'LPN-YM16': 'YM16',
  'LPN-IPHASX205013': 'IPHASX205013',
  'LPN-Jones1': 'Jones1',
  'LPN-Abell7': 'Abell7',
  'LPN-Abell24': 'Abell24',
  'LPN-Abell28': 'Abell28',
  'LPN-Abell29': 'Abell29',
  'LPN-Abell31': 'Abell31',
  'LPN-Abell35': 'Abell35',
  'LPN-Abell36': 'Abell36',
  'LPN-Abell45': 'Abell45',
  'LPN-Abell74': 'Abell74',
};

// Language the display names were resolved for. Set by setDsoCatalog; the app reloads the
// page on a language change, so it is fixed for the lifetime of a loaded catalog.
let currentLang = 'fr';

// Global importance rank (id → 0-based rank, most important first), built lazily from
// `dsos` and cached. Invalidated when a rating override changes (see
// invalidateDSOImportanceRank). Drives the area-weighted DSO density gate so on-screen
// density tracks the true sky (Milky Way denser) instead of the blue-noise `priority`,
// which evens that natural clustering out. See getDSOImportanceRank.
let dsoImportanceRank: Map<string, number> | null = null;

// ─── User override support ────────────────────────────────────────────────────

export interface DSOBaseValues {
  ra: number;
  dec: number;
  nameFr: string | null;
  nameEn: string | null;
  nameEs: string | null;
  nameDe: string | null;
  constellation: string | null;
  rating: number | null;
  difficulty: number | null;
  type: DSOType;
}

const baseValues = new Map<string, DSOBaseValues>();
const userOverrides = new Map<string, DSOUserOverride>();

function computeDisplayName(
  nameFr: string | null,
  nameEn: string | null,
  nameEs: string | null,
  nameDe: string | null,
  lang: string,
): string | null {
  if (lang === 'fr') return nameFr;
  if (lang === 'es') return nameEs || nameEn || nameFr;
  if (lang === 'de') return nameDe || nameEn || nameFr;
  return nameEn || nameFr;
}

export function applyUserOverrideToDso(dso: DSO, override: DSOUserOverride, lang: string): void {
  const base = baseValues.get(dso.id);
  if (!base) return;
  const effectiveFr = override.names?.fr ?? base.nameFr;
  const effectiveEn = override.names?.en ?? base.nameEn;
  const effectiveEs = override.names?.es ?? base.nameEs;
  const effectiveDe = override.names?.de ?? base.nameDe;
  dso.displayName = computeDisplayName(effectiveFr, effectiveEn, effectiveEs, effectiveDe, lang);
  const newRa = override.ra ?? dso.ra;
  const newDec = override.dec ?? dso.dec;
  if (newRa !== dso.ra || newDec !== dso.dec) {
    dso.ra = newRa;
    dso.dec = newDec;
    // Position changed: drop the cached projection so projectCached / spatial indexes
    // recompute instead of serving the object's old place on the map.
    invalidateProjections();
  }
  if (override.constellation !== undefined) dso.constellation = override.constellation;
  if (override.rating !== undefined) {
    dso.rating = override.rating;
    invalidateDSOImportanceRank(); // rating drives the importance rank / density gate
  }
  if (override.difficulty !== undefined) dso.difficulty = override.difficulty;
  if (override.type !== undefined) dso.type = override.type;
}

function resetDsoToBase(dso: DSO, lang: string): void {
  const base = baseValues.get(dso.id);
  if (!base) return;
  if (dso.ra !== base.ra || dso.dec !== base.dec) {
    dso.ra = base.ra;
    dso.dec = base.dec;
    invalidateProjections();
  }
  dso.displayName = computeDisplayName(base.nameFr, base.nameEn, base.nameEs, base.nameDe, lang);
  dso.constellation = base.constellation;
  if (dso.rating !== base.rating) invalidateDSOImportanceRank();
  dso.rating = base.rating;
  dso.difficulty = base.difficulty;
  dso.type = base.type;
}

export function applyAndStoreSingleOverride(dsoId: string, override: DSOUserOverride): void {
  userOverrides.set(dsoId, override);
  const dso = dsoById.get(dsoId.toUpperCase());
  if (dso) applyUserOverrideToDso(dso, override, currentLang);
}

export function resetDsoToBaseValues(dsoId: string): void {
  userOverrides.delete(dsoId);
  const dso = dsoById.get(dsoId.toUpperCase());
  if (dso) resetDsoToBase(dso, currentLang);
}

/** Returns the original catalog values for a DSO (before any user override). */
export function getDSOCatalogBaseValues(dsoId: string): DSOBaseValues | null {
  return baseValues.get(dsoId) ?? null;
}

/** Returns the currently applied user override for a DSO, if any. */
export function getUserOverride(dsoId: string): DSOUserOverride | undefined {
  return userOverrides.get(dsoId);
}

/** Replace the whole set of user overrides: reset every previously-overridden DSO to its
 *  catalog values, then apply `overridesMap`. */
export function replaceUserOverrides(overridesMap: Record<string, DSOUserOverride>): void {
  const lang = currentLang;
  // Reset all currently-overridden DSOs
  for (const id of userOverrides.keys()) {
    const dso = dsoById.get(id.toUpperCase());
    if (dso) resetDsoToBase(dso, lang);
  }
  for (const id of Object.keys(overridesMap)) {
    const dso = dsoById.get(id.toUpperCase());
    if (dso) resetDsoToBase(dso, lang);
  }
  // Apply new overrides
  userOverrides.clear();
  for (const [id, override] of Object.entries(overridesMap)) {
    const dso = dsoById.get(id.toUpperCase());
    // Keyed by the current id, so an override saved under an old id (LEGACY_DSO_IDS) is found
    userOverrides.set(dso?.id ?? id, override);
    if (dso) applyUserOverrideToDso(dso, override, lang);
  }
}

function angularDistance(ra1: number, dec1: number, ra2: number, dec2: number): number {
  const toRad = Math.PI / 180;
  const d1 = dec1 * toRad;
  const d2 = dec2 * toRad;
  const dra = (ra2 - ra1) * toRad;
  const cos = Math.sin(d1) * Math.sin(d2) + Math.cos(d1) * Math.cos(d2) * Math.cos(dra);
  return Math.acos(Math.max(-1, Math.min(1, cos))) / toRad;
}

/** Columnar `dso.json` shape: a `fields` header plus one array per object. */
export interface DsoCatalogJson {
  fields: string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any[][];
}

/**
 * Build the in-memory catalog from the columnar `dso.json` payload and apply the user
 * overrides on top. Replaces any previously loaded catalog.
 *
 * @param json - the parsed `dso.json`
 * @param overrides - user overrides keyed by DSO id (empty when none / unavailable)
 * @param lang - language the `displayName`s are resolved for
 */
export function setDsoCatalog(
  json: DsoCatalogJson,
  overrides: Record<string, DSOUserOverride>,
  lang: string,
): void {
  dsos.length = 0;
  dsoById.clear();
  baseValues.clear();
  userOverrides.clear();
  currentLang = lang;

  const fields: string[] = json.fields;
  const idxId = fields.indexOf('id');
  const idxRa = fields.indexOf('ra');
  const idxDec = fields.indexOf('dec');
  const idxType = fields.indexOf('type');
  const idxMajAxis = fields.indexOf('majAxis');
  const idxMinAxis = fields.indexOf('minAxis');
  const idxPa = fields.indexOf('pa');
  const idxMag = fields.indexOf('mag');
  const idxNameFr = fields.indexOf('nameFr');
  const idxNameEn = fields.indexOf('nameEn');
  const idxNameEs = fields.indexOf('nameEs');
  const idxNameDe = fields.indexOf('nameDe');
  const idxCatalogs = fields.indexOf('catalogs');
  const idxEmissionLines = fields.indexOf('emissionLines');
  const idxConstellation = fields.indexOf('constellation');
  const idxRating = fields.indexOf('rating');
  const idxDifficulty = fields.indexOf('difficulty');
  const idxContainerId = fields.indexOf('containerId');
  const idxPriority = fields.indexOf('priority');

  for (const row of json.data) {
    const nameFr: string | null = row[idxNameFr];
    const nameEn: string | null = idxNameEn >= 0 ? row[idxNameEn] : null;
    const nameEs: string | null = idxNameEs >= 0 ? row[idxNameEs] : null;
    const nameDe: string | null = idxNameDe >= 0 ? row[idxNameDe] : null;
    const displayName = computeDisplayName(nameFr, nameEn, nameEs, nameDe, lang);

    // catalogs field: array of all catalog IDs sorted by display priority, or fall back to [id].
    // The object's own id always sorts first — it's the canonical designation regardless of
    // which catalog family it belongs to, and callers rely on catalogs[0] === id (ID row,
    // "also known as" cross-refs). A merged-in alias from a higher-priority family (e.g. an
    // SH2 alias on an Abell-primary object) must not displace it.
    const catalogs: string[] =
      idxCatalogs >= 0 && Array.isArray(row[idxCatalogs])
        ? [...row[idxCatalogs]].sort((a: string, b: string) => {
            if (a === row[idxId]) return -1;
            if (b === row[idxId]) return 1;
            return catalogSortKey(a) - catalogSortKey(b);
          })
        : [row[idxId]];

    const constellation: string | null =
      idxConstellation >= 0 ? (row[idxConstellation] ?? null) : null;
    const rating: number | null = idxRating >= 0 ? (row[idxRating] ?? null) : null;
    const difficulty: number | null = idxDifficulty >= 0 ? (row[idxDifficulty] ?? null) : null;

    const dso: DSO = {
      id: row[idxId],
      ra: row[idxRa],
      dec: row[idxDec],
      type: row[idxType] as DSOType,
      majAxis: row[idxMajAxis],
      minAxis: row[idxMinAxis],
      pa: row[idxPa] ?? 0,
      mag: row[idxMag],
      displayName,
      catalogs,
      emissionLines: idxEmissionLines >= 0 ? (row[idxEmissionLines] ?? null) : null,
      constellation,
      rating,
      difficulty,
      containerId: idxContainerId >= 0 ? (row[idxContainerId] ?? null) : null,
      priority:
        idxPriority >= 0 ? (row[idxPriority] ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER,
      // Catalog prefix is a pure function of the (immutable) id; precompute it once
      // here so the per-frame selection loop reads a field instead of re-running the
      // regex/startsWith chain for every DSO on every render.
      catalog: getDSOCatalogFamily(row[idxId]),
    };
    dsos.push(dso);

    // Capture base values for override/reset support
    baseValues.set(dso.id, {
      ra: dso.ra,
      dec: dso.dec,
      nameFr,
      nameEn,
      nameEs,
      nameDe,
      constellation,
      rating,
      difficulty,
      type: dso.type,
    });

    // Index by primary id and by every catalog alias
    for (const catId of catalogs) {
      dsoById.set(catId.toUpperCase(), dso);
    }
  }

  // Ids that older catalogue versions used, still held by saved photos, plans and overrides
  for (const [oldId, id] of Object.entries(LEGACY_DSO_IDS)) {
    const dso = dsoById.get(id.toUpperCase());
    if (dso && !dsoById.has(oldId.toUpperCase())) dsoById.set(oldId.toUpperCase(), dso);
  }

  // Apply any existing user overrides
  for (const [id, override] of Object.entries(overrides)) {
    const dso = dsoById.get(id.toUpperCase());
    // Keyed by the current id, so an override saved under an old id (LEGACY_DSO_IDS) is found
    userOverrides.set(dso?.id ?? id, override);
    if (dso) applyUserOverrideToDso(dso, override, lang);
  }

  // Fresh catalog: drop any stale importance rank so it rebuilds from the new set.
  invalidateDSOImportanceRank();

  // Already sorted by magnitude in the JSON (brightest first)
}

export function getDSOs(): DSO[] {
  return dsos;
}

export function getDSOById(id: string): DSO | undefined {
  return dsoById.get(id.toUpperCase());
}

/**
 * Intrinsic photographic importance of a DSO (higher = more important). Mirrors the
 * build-time `dsoImportance` in scripts/add-ratings.mjs: photographic rating dominates,
 * brightness (lower mag) breaks ties. Position-independent, so ranking by it and then
 * area-weighting the count gate makes on-screen DSO density track the true sky density
 * (dense regions keep proportionally more of the top-N) with the projection bias removed.
 */
export function dsoImportance(d: DSO): number {
  return (d.rating ?? 0) * 100 - (d.mag ?? 99) * 0.01;
}

/**
 * Global rank of every DSO by {@link dsoImportance} (0 = most important), keyed by id.
 * Built lazily from the current catalog and cached until {@link invalidateDSOImportanceRank}.
 * Used by the area-weighted DSO density gate (see SkyMap.selectRenderedDSOs).
 */
export function getDSOImportanceRank(): Map<string, number> {
  if (!dsoImportanceRank) {
    const sorted = [...dsos].sort((a, b) => dsoImportance(b) - dsoImportance(a));
    dsoImportanceRank = new Map(sorted.map((d, i) => [d.id, i]));
  }
  return dsoImportanceRank;
}

/** Drop the cached importance rank so it rebuilds on next use — call whenever a DSO's
 *  rating changes (user override) so the density gate re-ranks. */
export function invalidateDSOImportanceRank(): void {
  dsoImportanceRank = null;
}

/** Priority order for picking the best display catalog ID (lower = higher priority). */
function catalogSortKey(id: string): number {
  if (/^M\d/.test(id)) return 0; // Messier
  if (id.startsWith('NGC')) return 1;
  if (id.startsWith('IC')) return 2;
  if (id.startsWith('SH2')) return 3;
  if (id.startsWith('LBN')) return 4;
  if (id.startsWith('LDN')) return 5;
  if (id.startsWith('vdB')) return 6;
  if (id.startsWith('Abell')) return 7;
  if (id.startsWith('Barnard')) return 8;
  return 9;
}

/**
 * Orders object ids by catalogue importance (Messier, NGC, IC, SH2, LBN, LDN, vdB, Abell, Barnard, then the
 * others), then by their number within a catalogue (M1 before M42), for the chips that list a photo's objects.
 */
export function compareDsoIdsByImportance(a: string, b: string): number {
  return catalogSortKey(a) - catalogSortKey(b) || a.localeCompare(b, 'en', { numeric: true });
}

/** A copy of the ids, most important catalogue first (see {@link compareDsoIdsByImportance}). */
export function sortDsoIdsByImportance(ids: readonly string[]): string[] {
  return [...ids].sort(compareDsoIdsByImportance);
}

export type DSOCatalog =
  'M' | 'NGC' | 'IC' | 'SH2' | 'LBN' | 'LDN' | 'vdB' | 'Abell' | 'Barnard' | 'Other';

/**
 * Master catalog list — used by both the sky map toggles and the targets view. `Other` gathers
 * every object whose primary id is in none of the named catalogues (WeDe 1, EGB 6…).
 */
export const DSO_CATALOGS_ALL: DSOCatalog[] = [
  'M',
  'NGC',
  'IC',
  'SH2',
  'LBN',
  'LDN',
  'vdB',
  'Abell',
  'Barnard',
  'Other',
];

/** The named catalogue an id belongs to, or null for any other designation (an alias such as "PN G…" too). */
export function getDSOCatalog(id: string): DSOCatalog | null {
  if (/^M\d/.test(id)) return 'M';
  if (id.startsWith('NGC')) return 'NGC';
  if (id.startsWith('IC')) return 'IC';
  if (id.startsWith('SH2')) return 'SH2';
  if (id.startsWith('LBN')) return 'LBN';
  if (id.startsWith('LDN')) return 'LDN';
  if (id.startsWith('vdB')) return 'vdB';
  if (id.startsWith('Abell')) return 'Abell';
  if (id.startsWith('Barnard')) return 'Barnard';
  return null;
}

/** The catalogue family of a DSO's primary id: its named catalogue, else `Other`. */
export function getDSOCatalogFamily(id: string): DSOCatalog {
  return getDSOCatalog(id) ?? 'Other';
}

/**
 * Whether a DSO is in no named catalogue (WeDe 1, Kohoutek 2-2…). Its id is then only a
 * compact key, so the app shows its proper name (`displayName`) instead.
 */
export function isOtherCatalogDso(dso: Pick<DSO, 'id' | 'catalog'>): boolean {
  return (dso.catalog ?? getDSOCatalogFamily(dso.id)) === 'Other';
}

export interface CatalogStat {
  photographed: number;
  total: number;
}

/**
 * Per-catalog photographed/total counts, for the statistics page. Unlike `DSO.catalog`
 * (the single canonical/priority family), this counts a DSO toward *every* catalog
 * family it has an alias in — e.g. an M42/NGC1976/LBN974 object counts toward Messier,
 * NGC and LBN alike — since `catalogs[]` holds every designation, not just the primary.
 *
 * @param photographedIds - canonical DSO ids the user has photographed (already
 *   resolved via getDSOById, so an alias stored on a photo still matches)
 * @param constellationIds - restrict to these 3-letter IAU codes, or null for all
 */
export function computeCatalogStats(
  photographedIds: Set<string>,
  constellationIds: Set<string> | null,
): Record<DSOCatalog, CatalogStat> {
  const stats = Object.fromEntries(
    DSO_CATALOGS_ALL.map((cat) => [cat, { photographed: 0, total: 0 }]),
  ) as Record<DSOCatalog, CatalogStat>;

  for (const d of dsos) {
    if (
      constellationIds !== null &&
      (d.constellation === null || !constellationIds.has(d.constellation))
    )
      continue;

    const families = new Set<DSOCatalog>();
    for (const alias of d.catalogs) {
      const family = getDSOCatalog(alias);
      if (family !== null) families.add(family);
    }
    if (families.size === 0) families.add('Other');

    const photographed = photographedIds.has(d.id);
    for (const family of families) {
      stats[family].total++;
      if (photographed) stats[family].photographed++;
    }
  }

  return stats;
}

/** One object of a catalogue, as the statistics page lists it. */
export interface CatalogEntry {
  dso: DSO;
  /**
   * The object's id in this catalogue: its primary id when that is in this catalogue, else its first alias there (M42
   * is NGC1976 in NGC). A DSO in no named catalogue (`Other`) keeps its primary id.
   */
  designation: string;
  photographed: boolean;
}

/** Which objects of a catalogue are listed: the ones not photographed yet, the photographed ones, or all. */
export type CatalogEntryShow = 'missing' | 'photographed' | 'all';
/** The order of a catalogue's objects: photographic interest, number in the catalogue, or magnitude. */
export type CatalogEntrySort = 'interest' | 'number' | 'magnitude';

/**
 * The objects of one catalogue family, counted as {@link computeCatalogStats} counts them (every object with an alias
 * in it), each with its designation there and whether it is photographed.
 *
 * @param photographedIds - canonical DSO ids the user has photographed
 * @param constellationIds - restrict to these 3-letter IAU codes, or null for all
 */
export function listCatalogEntries(
  catalog: DSOCatalog,
  photographedIds: Set<string>,
  constellationIds: Set<string> | null,
): CatalogEntry[] {
  const entries: CatalogEntry[] = [];
  for (const d of dsos) {
    if (
      constellationIds !== null &&
      (d.constellation === null || !constellationIds.has(d.constellation))
    )
      continue;
    let designation: string | null = null;
    if (catalog === 'Other') {
      if (!d.catalogs.some((alias) => getDSOCatalog(alias) !== null)) designation = d.id;
    } else if (getDSOCatalog(d.id) === catalog) {
      // Its own id first: the eastern Veil is NGC6992 even though NGC6960 is one of its aliases too.
      designation = d.id;
    } else {
      designation = d.catalogs.find((alias) => getDSOCatalog(alias) === catalog) ?? null;
    }
    if (designation !== null)
      entries.push({ dso: d, designation, photographed: photographedIds.has(d.id) });
  }
  return entries;
}

const compactQuery = (s: string) => foldText(s).replace(/[\s-]+/g, '');

/**
 * The entries to show: by `show`, then by the search text, matched against the designation and the object's other
 * ids (spaces and dashes ignored, so "ngc 7000" finds NGC7000) and against its name in the language (case, accents
 * and ligatures ignored, so "coeur" finds "Cœur"; each word on its own, in any order).
 */
export function filterCatalogEntries(
  entries: readonly CatalogEntry[],
  show: CatalogEntryShow,
  query: string,
): CatalogEntry[] {
  const q = foldText(query.trim());
  const qc = compactQuery(q);
  const words = foldedWords(q);
  return entries.filter((e) => {
    if (show === 'missing' && e.photographed) return false;
    if (show === 'photographed' && !e.photographed) return false;
    if (!q) return true;
    return (
      e.dso.catalogs.some((id) => compactQuery(id).includes(qc)) ||
      compactQuery(e.designation).includes(qc) ||
      includesEveryWord(foldText(e.dso.displayName ?? ''), words)
    );
  });
}

const byNumber = (a: CatalogEntry, b: CatalogEntry) =>
  a.designation.localeCompare(b.designation, 'en', { numeric: true });

/**
 * A sorted copy. `interest`: the photographic rating, highest first, then the brighter first ({@link dsoImportance});
 * `magnitude`: the brightest first, objects without a magnitude last; `number`: the number in the catalogue (NGC 2
 * before NGC 10). Ties keep the catalogue's order.
 */
export function sortCatalogEntries(
  entries: readonly CatalogEntry[],
  sort: CatalogEntrySort,
): CatalogEntry[] {
  const out = [...entries];
  if (sort === 'interest') {
    out.sort((a, b) => dsoImportance(b.dso) - dsoImportance(a.dso) || byNumber(a, b));
  } else if (sort === 'magnitude') {
    out.sort((a, b) => (a.dso.mag ?? Infinity) - (b.dso.mag ?? Infinity) || byNumber(a, b));
  } else {
    out.sort(byNumber);
  }
  return out;
}

/** The objects of one constellation in a catalogue: the ones shown, and the photographed / total counts of all. */
export interface CatalogGroup {
  /** The 3-letter IAU code, or null for the objects in no constellation. */
  constellation: string | null;
  entries: CatalogEntry[];
  photographed: number;
  total: number;
}

/**
 * The shown entries grouped by constellation, in their given order inside each group. The counts come from `all` (the
 * whole catalogue in the chosen constellations), so a group says "photographed / total" whatever is shown. A group with
 * nothing shown is left out. Groups are ordered by `nameOf` (the constellation's name in the language), the objects in
 * no constellation last.
 */
export function groupCatalogEntries(
  shown: readonly CatalogEntry[],
  all: readonly CatalogEntry[],
  nameOf: (constellation: string) => string,
  lang: string,
): CatalogGroup[] {
  const groups = new Map<string | null, CatalogGroup>();
  for (const e of shown) {
    const c = e.dso.constellation;
    let g = groups.get(c);
    if (!g) groups.set(c, (g = { constellation: c, entries: [], photographed: 0, total: 0 }));
    g.entries.push(e);
  }
  for (const e of all) {
    const g = groups.get(e.dso.constellation);
    if (!g) continue;
    g.total++;
    if (e.photographed) g.photographed++;
  }
  return [...groups.values()].sort((a, b) => {
    if (a.constellation === null) return b.constellation === null ? 0 : 1;
    if (b.constellation === null) return -1;
    return nameOf(a.constellation).localeCompare(nameOf(b.constellation), lang);
  });
}

export function getDSOsNear(ra: number, dec: number, radiusDeg: number): DSO[] {
  // First pass: bounding box filter
  const decMin = dec - radiusDeg;
  const decMax = dec + radiusDeg;
  const result: DSO[] = [];

  for (const dso of dsos) {
    if (dso.dec < decMin || dso.dec > decMax) continue;
    if (angularDistance(ra, dec, dso.ra, dso.dec) <= radiusDeg) {
      result.push(dso);
    }
  }

  return result;
}

/**
 * Find all DSOs whose center falls within the image boundaries.
 *
 * @param photoToCanvas - Affine matrix mapping photo pixels → stereographic canvas projection units
 * @param imgWidth - Image width in pixels (photo coordinates)
 * @param imgHeight - Image height in pixels (photo coordinates)
 */
export function findDSOsInImage(model: PhotoSkyModel, imgWidth: number, imgHeight: number): DSO[] {
  const result: DSO[] = [];
  for (const dso of dsos) {
    const pt = model.toPixel(dso.ra, dso.dec);
    if (pt && pt.x >= 0 && pt.x <= imgWidth && pt.y >= 0 && pt.y <= imgHeight) {
      result.push(dso);
    }
  }
  return result;
}

/** Photo-pixel placement of a DSO for a photo-detail overlay: centre plus ellipse
 * geometry, all already in photo pixels. */
export interface PhotoDsoPlacement {
  dso: DSO;
  /** Which of `dso.catalogs` to label this placement with — the DSO's own primary
   * id, unless that catalog is filtered out and one of its aliases is shown instead
   * (see {@link findDsoPlacementsInImage}). */
  displayId: string;
  x: number;
  y: number;
  /** Full major/minor axis lengths in photo pixels. 0 when the DSO has no cataloged size. */
  majorPx: number;
  minorPx: number;
  /** Screen angle of the major axis, degrees clockwise from the +x axis. 0 when sizeless. */
  angleDeg: number;
}

/**
 * Photo-pixel vector from a DSO's centre to a point `arcmin` away along
 * `positionAngleDeg` (measured east of north, the catalog's convention). Ports
 * TiffViewer's `SkyCatalogue.offsetPixels`: placing the offset sky point through
 * the same model as the centre means the result inherits the photo's own rotation,
 * mirroring and scale rather than re-deriving them separately.
 */
function offsetPhotoPx(
  model: PhotoSkyModel,
  ra: number,
  dec: number,
  centerPx: Point,
  arcmin: number,
  positionAngleDeg: number,
): Point {
  const radius = arcmin / 60;
  const angle = (positionAngleDeg * Math.PI) / 180;
  const decOffset = dec + radius * Math.cos(angle);
  const raOffset =
    ra + (radius * Math.sin(angle)) / Math.max(Math.cos((dec * Math.PI) / 180), 1e-6);
  const edgePx = model.toPixel(raOffset, decOffset) ?? centerPx;
  return { x: edgePx.x - centerPx.x, y: edgePx.y - centerPx.y };
}

/**
 * Which of `dso`'s catalog ids to display given the enabled `catalogs` — its own
 * primary id when that's enabled, otherwise the first alias (in `dso.catalogs`'
 * existing priority order, e.g. M before NGC before IC) whose own catalog family is
 * enabled, so unchecking Messier still shows an M-object with an enabled NGC alias
 * under its NGC name rather than hiding it outright. Null when none of its catalogs
 * are enabled. The primary id counts under the DSO's own family (`Other` for an
 * object in no named catalogue), an alias only under a named catalogue.
 */
function pickVisibleCatalogAlias(dso: DSO, catalogs: Set<string>): string | null {
  const primaryFamily = dso.catalog ?? getDSOCatalogFamily(dso.id);
  if (catalogs.has(primaryFamily)) return dso.id;
  for (const id of dso.catalogs) {
    const cat = getDSOCatalog(id);
    if (cat && catalogs.has(cat)) return id;
  }
  return null;
}

/**
 * Find every DSO with at least one enabled catalog alias (see
 * {@link pickVisibleCatalogAlias}) whose centre falls within the image, with the
 * photo-pixel geometry (position + ellipse) needed to draw it directly on the photo —
 * the richer sibling of {@link findDSOsInImage}, used by the gallery detail view's
 * "show DSOs" overlay rather than the auto-tagging path.
 *
 * @param model - Where the photo's pixels are on the sky
 * @param catalogs - The enabled catalog families (matches the predicate `dso-render-select.ts` uses for the sky map's own catalog filter, generalised to also check aliases)
 */
export function findDsoPlacementsInImage(
  model: PhotoSkyModel,
  imgWidth: number,
  imgHeight: number,
  catalogs: Set<string>,
): PhotoDsoPlacement[] {
  const result: PhotoDsoPlacement[] = [];
  for (const dso of dsos) {
    const displayId = pickVisibleCatalogAlias(dso, catalogs);
    if (displayId === null) continue;

    const centerPx = model.toPixel(dso.ra, dso.dec);
    if (
      !centerPx ||
      centerPx.x < 0 ||
      centerPx.x > imgWidth ||
      centerPx.y < 0 ||
      centerPx.y > imgHeight
    ) {
      continue;
    }

    const majorArcmin = dso.majAxis ?? 0;
    let majorPx = 0;
    let minorPx = 0;
    let angleDeg = 0;
    if (majorArcmin > 0) {
      const minorArcmin = dso.minAxis ?? majorArcmin;
      const majorOffset = offsetPhotoPx(model, dso.ra, dso.dec, centerPx, majorArcmin / 2, dso.pa);
      const minorOffset = offsetPhotoPx(
        model,
        dso.ra,
        dso.dec,
        centerPx,
        minorArcmin / 2,
        dso.pa + 90,
      );
      majorPx = Math.hypot(majorOffset.x, majorOffset.y) * 2;
      minorPx = Math.hypot(minorOffset.x, minorOffset.y) * 2;
      angleDeg = (Math.atan2(majorOffset.y, majorOffset.x) * 180) / Math.PI;
    }

    result.push({ dso, displayId, x: centerPx.x, y: centerPx.y, majorPx, minorPx, angleDeg });
  }
  return result;
}

/**
 * The catalog families a photo's "show DSOs" overlay starts with: the sky map's selection, plus the catalog of every
 * object the photo lists (`dsoIds`) that none of those families would show. An object the photo is of — Abell 24 on
 * a sky map that only shows Messier, NGC, IC and Sharpless — is then drawn on it; the viewer can still untick it.
 */
export function photoOverlayCatalogs(
  skyCatalogs: readonly string[],
  photoDsoIds: readonly string[],
): string[] {
  const result = [...skyCatalogs];
  const enabled = new Set(result);
  for (const id of photoDsoIds) {
    const dso = getDSOById(id);
    if (!dso?.catalog || pickVisibleCatalogAlias(dso, enabled) !== null) continue;
    enabled.add(dso.catalog);
    result.push(dso.catalog);
  }
  return result;
}

/**
 * Derive the catalog DSO IDs that fall within an image from plate-solve
 * correspondences (each carrying a photo pixel + its sky RA/Dec). Used as a
 * fallback for solvers that don't return DSOs directly (WCS, ASTAP). Fitted on every
 * correspondence, not only the first three, so that the whole frame is covered. Returns []
 * if fewer than 3 correspondences carry RA/Dec, the image size is unknown, or
 * the affine is degenerate.
 */
export function findDSOIdsFromCorrespondences(
  correspondences: PhotoCorrespondence[],
  imgWidth: number,
  imgHeight: number,
): string[] {
  if (!imgWidth || !imgHeight) return [];
  const photoPoints: Point[] = [];
  const sky: { ra: number; dec: number }[] = [];
  for (const c of correspondences) {
    if (c.starRa == null || c.starDec == null) continue;
    photoPoints.push({ x: c.photoX, y: c.photoY });
    sky.push({ ra: c.starRa, dec: c.starDec });
  }
  if (photoPoints.length < 3) return [];
  try {
    const model = fitPhotoSkyModel(photoPoints, sky, imgWidth, imgHeight);
    return findDSOsInImage(model, imgWidth, imgHeight).map((d) => d.id);
  } catch {
    return [];
  }
}
