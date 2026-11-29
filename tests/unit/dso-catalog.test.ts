import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { linearPhotoSkyModel, type PhotoSkyModel } from '@myastrosky/core/photo-sky-model';

vi.mock('../../src/i18n', () => ({
  getLang: vi.fn(() => 'en'),
}));

// Simple linear projection mock: project(ra, dec) → {x: ra/360, y: dec/90}
// Makes it easy to reason about which DSOs fall inside a given image region.
vi.mock('@myastrosky/core/projection', () => ({
  project: vi.fn((ra: number, dec: number) => ({ x: ra / 360, y: dec / 90 })),
  invalidateProjections: vi.fn(),
}));

import type { PhotoCorrespondence } from '@myastrosky/core/types';
import {
  loadDSOCatalog,
  getDSOs,
  getDSOById,
  getDSOsNear,
  findDSOsInImage,
  findDsoPlacementsInImage,
  photoOverlayCatalogs,
  findDSOIdsFromCorrespondences,
  getDSOCatalog,
  getDSOCatalogFamily,
  applyAndStoreSingleOverride,
  resetDsoToBaseValues,
  getDSOCatalogBaseValues,
  getUserOverride,
  computeCatalogStats,
  listCatalogEntries,
  filterCatalogEntries,
  sortCatalogEntries,
  groupCatalogEntries,
  DSO_CATALOGS_ALL,
} from '../../src/dso-catalog';

// Columnar fixture — mirrors the real dso.json schema.
// Fields: id, ra, dec, type, majAxis, minAxis, pa, mag, nameFr, nameEn, nameEs, nameDe,
//         catalogs, emissionLines, constellation, rating, difficulty
const FIXTURE = {
  fields: [
    'id',
    'ra',
    'dec',
    'type',
    'majAxis',
    'minAxis',
    'pa',
    'mag',
    'nameFr',
    'nameEn',
    'nameEs',
    'nameDe',
    'catalogs',
    'emissionLines',
    'constellation',
    'rating',
    'difficulty',
    'containerId',
    'priority',
  ],
  data: [
    // M1 / NGC1952 — SNR in Taurus
    [
      'M1',
      83.63,
      22.01,
      'SNR',
      7,
      5,
      0,
      8.4,
      'Nébuleuse du Crabe',
      'Crab Nebula',
      null,
      null,
      ['M1', 'NGC1952'],
      'Hα',
      'Tau',
      4,
      3,
      null,
      1,
    ],
    // M42 / NGC1976 — EN in Orion  (close to M1 for angular-distance tests). A container.
    [
      'M42',
      83.82,
      -5.39,
      'EN',
      65,
      60,
      0,
      4.0,
      "Nébuleuse d'Orion",
      'Orion Nebula',
      null,
      null,
      ['M42', 'NGC1976'],
      'Hα',
      'Ori',
      5,
      1,
      null,
      0,
    ],
    // IC434 — EN in Orion (Horsehead region, near M42). Inner object of M42.
    [
      'IC434',
      84.05,
      -2.45,
      'EN',
      60,
      10,
      0,
      null,
      'Nébuleuse de la Tête de Cheval',
      'Horsehead Nebula',
      null,
      null,
      ['IC434'],
      'Hα',
      'Ori',
      5,
      4,
      'M42',
      5,
    ],
    // SH2-106 — remote field
    [
      'SH2-106',
      308.76,
      37.38,
      'EN',
      3,
      2,
      0,
      null,
      null,
      null,
      null,
      null,
      ['SH2-106'],
      'Hα',
      'Cyg',
      3,
      4,
      null,
      7,
    ],
    // LBN object
    [
      'LBN254',
      83.0,
      -6.0,
      'EN',
      120,
      90,
      0,
      null,
      null,
      null,
      null,
      null,
      ['LBN254'],
      null,
      'Ori',
      2,
      3,
      null,
      9,
    ],
    // LDN object
    [
      'LDN1622',
      84.75,
      1.75,
      'DN',
      40,
      30,
      0,
      null,
      null,
      null,
      null,
      null,
      ['LDN1622'],
      null,
      'Ori',
      2,
      4,
      null,
      8,
    ],
    // vdB object
    [
      'vdB141',
      315.22,
      63.02,
      'RN',
      5,
      5,
      0,
      null,
      null,
      null,
      null,
      null,
      ['vdB141'],
      null,
      'Cep',
      3,
      5,
      null,
      6,
    ],
    // Abell
    [
      'Abell21',
      112.54,
      20.56,
      'PN',
      10,
      8,
      0,
      9.8,
      null,
      'Medusa Nebula',
      null,
      null,
      ['Abell21', 'PK205+14.1'],
      null,
      'Gem',
      3,
      4,
      null,
      3,
    ],
    // Abell35 — id's own prefix ('Abell', priority 7) ranks lower than one of its own
    // aliases ('SH2-313', priority 3). Regression fixture for the catalogs-sort bug where
    // the alias displaced the object's own id from catalogs[0].
    [
      'Abell35',
      193.39,
      -22.87,
      'PN',
      13,
      11,
      0,
      13.3,
      'Abell 35',
      'Abell 35',
      null,
      null,
      ['Abell35', 'PN G303.6+40.0', 'SH2-313'],
      null,
      'Hya',
      3,
      2,
      null,
      10,
    ],
    // In no named catalogue (Other)
    [
      'WeDe1',
      10.0,
      10.0,
      'PN',
      2,
      2,
      0,
      12.0,
      'WeDe 1',
      'WeDe 1',
      null,
      null,
      ['WeDe1', 'PN G197.4-06.4'],
      null,
      'And',
      1,
      5,
      null,
      4,
    ],
    // Origin DSO — at ra=0, dec=0 for findDSOsInImage geometry tests
    [
      'TESTOBJ',
      0.0,
      0.0,
      'PN',
      1,
      1,
      0,
      10.0,
      null,
      'Test Object',
      null,
      null,
      ['TESTOBJ'],
      null,
      'And',
      1,
      5,
      null,
      2,
    ],
  ],
};

beforeAll(async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      json: async () => FIXTURE,
    }),
  );
  await loadDSOCatalog();
});

afterAll(() => {
  vi.unstubAllGlobals();
});

// ─── getDSOs ──────────────────────────────────────────────────────────────────

describe('getDSOs()', () => {
  it('returns all loaded DSOs', () => {
    expect(getDSOs().length).toBe(FIXTURE.data.length);
  });

  it('precomputes the catalog family on every DSO to match getDSOCatalogFamily(id)', () => {
    for (const dso of getDSOs()) {
      expect(dso.catalog).toBe(getDSOCatalogFamily(dso.id));
    }
    expect(getDSOById('WeDe1')?.catalog).toBe('Other');
  });

  it('resolves an id an older catalogue used, without listing it as an alias', () => {
    expect(getDSOById('LPN-WeDe1')?.id).toBe('WeDe1');
    expect(getDSOById('LPN-Abell35')?.id).toBe('Abell35');
    expect(getDSOById('WeDe1')?.catalogs).toEqual(['WeDe1', 'PN G197.4-06.4']);
  });
});

// ─── computeCatalogStats ────────────────────────────────────────────────────────

describe('computeCatalogStats()', () => {
  it('counts each catalog family from every alias, not just the canonical id', () => {
    // M1/NGC1952 and M42/NGC1976 both count toward M and NGC.
    const stats = computeCatalogStats(new Set(), null);
    expect(stats.M.total).toBe(2);
    expect(stats.NGC.total).toBe(2);
    expect(stats.IC.total).toBe(1);
    // SH2-106 plus Abell35's SH2-313 alias — a DSO belongs to every family it has an
    // alias in, so Abell35 counts toward SH2 (and Abell) at once.
    expect(stats.SH2.total).toBe(2);
    expect(stats.LBN.total).toBe(1);
    expect(stats.LDN.total).toBe(1);
    // Other: only objects with no alias in a named catalogue (WeDe1, TESTOBJ)
    expect(stats.Other.total).toBe(2);
  });

  it('counts a photographed object toward every catalog family it belongs to', () => {
    // M1's canonical id photographed → both M and NGC gain one photographed count.
    const stats = computeCatalogStats(new Set(['M1']), null);
    expect(stats.M.photographed).toBe(1);
    expect(stats.NGC.photographed).toBe(1);
    expect(stats.IC.photographed).toBe(0);
  });

  it('restricts totals and photographed counts to the given constellations', () => {
    const stats = computeCatalogStats(new Set(['M1', 'IC434']), new Set(['Ori']));
    // M1 is in Tau, excluded; only M42 (Ori) counts toward M/NGC.
    expect(stats.M.total).toBe(1);
    expect(stats.M.photographed).toBe(0);
    expect(stats.IC.total).toBe(1);
    expect(stats.IC.photographed).toBe(1);
  });
});

// ─── catalogue entries (statistics page, one catalogue) ─────────────────────────

describe('listCatalogEntries()', () => {
  it('lists every object with an alias in the catalogue, under its designation there', () => {
    const ngc = listCatalogEntries('NGC', new Set(), null);
    expect(ngc.map((e) => e.designation).sort()).toEqual(['NGC1952', 'NGC1976']);
    expect(ngc.find((e) => e.designation === 'NGC1976')?.dso.id).toBe('M42');
    // Abell35's SH2-313 alias puts it in SH2, as computeCatalogStats counts it
    expect(listCatalogEntries('SH2', new Set(), null).map((e) => e.designation)).toEqual([
      'SH2-106',
      'SH2-313',
    ]);
  });

  it('matches the counts of computeCatalogStats for every catalogue', () => {
    const photographed = new Set(['M1', 'IC434', 'WeDe1']);
    const stats = computeCatalogStats(photographed, null);
    for (const cat of DSO_CATALOGS_ALL) {
      const entries = listCatalogEntries(cat, photographed, null);
      expect(entries.length).toBe(stats[cat].total);
      expect(entries.filter((e) => e.photographed).length).toBe(stats[cat].photographed);
    }
  });

  it('keeps the primary id of an object in no named catalogue', () => {
    const other = listCatalogEntries('Other', new Set(['WeDe1']), null);
    expect(other.map((e) => [e.designation, e.photographed])).toEqual([
      ['WeDe1', true],
      ['TESTOBJ', false],
    ]);
  });

  it('restricts to the given constellations', () => {
    const ngc = listCatalogEntries('NGC', new Set(), new Set(['Ori']));
    expect(ngc.map((e) => e.designation)).toEqual(['NGC1976']);
  });
});

describe('filterCatalogEntries()', () => {
  const entries = () => listCatalogEntries('NGC', new Set(['M1']), null);

  it('shows the missing, the photographed or all objects', () => {
    expect(filterCatalogEntries(entries(), 'missing', '').map((e) => e.designation)).toEqual([
      'NGC1976',
    ]);
    expect(filterCatalogEntries(entries(), 'photographed', '').map((e) => e.designation)).toEqual([
      'NGC1952',
    ]);
    expect(filterCatalogEntries(entries(), 'all', '')).toHaveLength(2);
  });

  it('finds an object by a designation typed with a space, by another id, or by its name', () => {
    expect(filterCatalogEntries(entries(), 'all', 'ngc 1976').map((e) => e.dso.id)).toEqual([
      'M42',
    ]);
    expect(filterCatalogEntries(entries(), 'all', 'M42').map((e) => e.dso.id)).toEqual(['M42']);
    const named = filterCatalogEntries(entries(), 'all', entries()[0].dso.displayName.slice(0, 5));
    expect(named.map((e) => e.dso.id)).toContain(entries()[0].dso.id);
  });

  it('finds a name by its words typed in any order, without accents', () => {
    const first = entries()[0].dso;
    const reversed = first.displayName.split(' ').reverse().join(' ');
    const shown = filterCatalogEntries(
      entries(),
      'all',
      reversed.normalize('NFD').replace(/[̀-ͯ]/g, ''),
    );
    expect(shown.map((e) => e.dso.id)).toEqual([first.id]);
  });
});

describe('sortCatalogEntries()', () => {
  const all = () =>
    listCatalogEntries('Other', new Set(), null).concat(listCatalogEntries('NGC', new Set(), null));

  it('sorts by photographic interest, then brighter first', () => {
    // M42 rating 5, M1 rating 4, TESTOBJ / WeDe1 rating 1 (mag 10 before mag 12)
    expect(sortCatalogEntries(all(), 'interest').map((e) => e.dso.id)).toEqual([
      'M42',
      'M1',
      'TESTOBJ',
      'WeDe1',
    ]);
  });

  it('sorts by magnitude, brightest first', () => {
    expect(sortCatalogEntries(all(), 'magnitude').map((e) => e.dso.id)).toEqual([
      'M42',
      'M1',
      'TESTOBJ',
      'WeDe1',
    ]);
  });

  it('sorts by number in the catalogue, numerically', () => {
    const sorted = sortCatalogEntries(
      [{ designation: 'NGC10' }, { designation: 'NGC2' }, { designation: 'NGC1' }].map((e) => ({
        ...e,
        dso: getDSOById('M1')!,
        photographed: false,
      })),
      'number',
    );
    expect(sorted.map((e) => e.designation)).toEqual(['NGC1', 'NGC2', 'NGC10']);
  });
});

describe('groupCatalogEntries()', () => {
  it('groups the shown objects by constellation, counting the whole catalogue', () => {
    const all = listCatalogEntries('LDN', new Set(), null)
      .concat(listCatalogEntries('IC', new Set(['IC434']), null))
      .concat(listCatalogEntries('SH2', new Set(), null));
    const shown = filterCatalogEntries(all, 'missing', '');
    const names: Record<string, string> = { Ori: 'Orion', Cyg: 'Cygne', Hya: 'Hydre' };
    const groups = groupCatalogEntries(shown, all, (c) => names[c] ?? c, 'fr');
    expect(groups.map((g) => g.constellation)).toEqual(['Cyg', 'Hya', 'Ori']);
    const ori = groups.find((g) => g.constellation === 'Ori')!;
    // IC434 is photographed: not shown, but counted
    expect(ori.entries.map((e) => e.designation)).toEqual(['LDN1622']);
    expect([ori.photographed, ori.total]).toEqual([1, 2]);
  });
});

// ─── getDSOById ───────────────────────────────────────────────────────────────

describe('getDSOById()', () => {
  it('finds DSO by its primary id', () => {
    const dso = getDSOById('M1');
    expect(dso).toBeDefined();
    expect(dso!.id).toBe('M1');
  });

  it('lookup is case-insensitive', () => {
    expect(getDSOById('m1')).toBeDefined();
    expect(getDSOById('M1')).toStrictEqual(getDSOById('m1'));
  });

  it('finds M42 via its NGC alias', () => {
    const byM42 = getDSOById('M42');
    const byNGC = getDSOById('NGC1976');
    expect(byM42).toBeDefined();
    expect(byNGC).toBeDefined();
    expect(byNGC).toStrictEqual(byM42);
  });

  it('returns undefined for unknown id', () => {
    expect(getDSOById('DOES_NOT_EXIST')).toBeUndefined();
  });

  it('reads containerId (inner object → container id; container → null)', () => {
    expect(getDSOById('IC434')!.containerId).toBe('M42');
    expect(getDSOById('M42')!.containerId).toBeNull();
  });

  it('reads the precomputed render priority', () => {
    expect(getDSOById('M42')!.priority).toBe(0);
    expect(getDSOById('IC434')!.priority).toBe(5);
  });

  it('sets displayName to English value (lang=en)', () => {
    const dso = getDSOById('M42');
    expect(dso!.displayName).toBe('Orion Nebula');
  });

  it('catalogs array is sorted by priority (M before NGC)', () => {
    // M1 has catalogs: ['M1', 'NGC1952'] — M should come first
    const dso = getDSOById('M1');
    expect(dso!.catalogs[0]).toMatch(/^M\d/);
    expect(dso!.catalogs[1]).toBe('NGC1952');
  });

  it("catalogs[0] is always the object's own id, even when an alias outranks its prefix", () => {
    // Abell35's catalogs include 'SH2-313', whose family (SH2) sorts ahead of 'Abell' in
    // catalogSortKey — the id must still win the tiebreak so it stays the primary designation.
    const dso = getDSOById('Abell35');
    expect(dso!.catalogs[0]).toBe('Abell35');
    expect(dso!.catalogs).toContain('SH2-313');
  });
});

// ─── getDSOsNear ──────────────────────────────────────────────────────────────

describe('getDSOsNear()', () => {
  it('returns DSOs within radius of query point', () => {
    // Query near M42 (83.82, -5.39) with 10° radius
    // Should include M42, IC434, LBN254 but NOT M1 (dec=22) or SH2-106 (far)
    const results = getDSOsNear(83.82, -5.39, 10);
    const ids = results.map((d) => d.id);
    expect(ids).toContain('M42');
    expect(ids).toContain('IC434');
    expect(ids).not.toContain('SH2-106');
    expect(ids).not.toContain('vdB141');
  });

  it('excludes DSOs outside radius', () => {
    // SH2-106 is at RA=308, Dec=37 — far from M42
    const results = getDSOsNear(83.82, -5.39, 5);
    expect(results.some((d) => d.id === 'SH2-106')).toBe(false);
  });

  it('returns empty array when nothing is nearby', () => {
    const results = getDSOsNear(0, -85, 0.1); // South polar region
    expect(results).toEqual([]);
  });

  it('returns all DSOs when radius is very large', () => {
    const results = getDSOsNear(180, 0, 180);
    expect(results.length).toBe(FIXTURE.data.length);
  });
});

// ─── getDSOCatalog ────────────────────────────────────────────────────────────

describe('getDSOCatalog()', () => {
  it.each([
    ['M1', 'M'],
    ['NGC224', 'NGC'],
    ['IC434', 'IC'],
    ['SH2-106', 'SH2'],
    ['LBN254', 'LBN'],
    ['LDN1622', 'LDN'],
    ['vdB141', 'vdB'],
    ['Abell21', 'Abell'],
    ['Barnard33', 'Barnard'],
    ['Barnard67a', 'Barnard'],
  ])('getDSOCatalog(%s) === %s', (id, expected) => {
    expect(getDSOCatalog(id)).toBe(expected);
  });

  it('returns null for unrecognized id format', () => {
    expect(getDSOCatalog('TESTOBJ')).toBeNull();
    expect(getDSOCatalog('')).toBeNull();
  });

  it('puts an id in no named catalogue in the Other family', () => {
    expect(getDSOCatalogFamily('WeDe1')).toBe('Other');
    expect(getDSOCatalogFamily('NGC224')).toBe('NGC');
  });
});

// ─── findDSOsInImage ─────────────────────────────────────────────────────────

/**
 * A square photo of `sizePx` pixels covering `fieldDeg` of sky, centred on (ra, dec), north up and east left as a
 * photo of the sky is.
 */
function fieldAround(ra: number, dec: number, fieldDeg: number, sizePx = 1000): PhotoSkyModel {
  const s = (fieldDeg * Math.PI) / 180 / sizePx;
  return linearPhotoSkyModel({ ra, dec }, { a: -s, b: 0, c: 0, d: -s }, sizePx, sizePx);
}

describe('findDSOsInImage()', () => {
  it('returns DSOs whose centre falls within the image', () => {
    const inside = findDSOsInImage(fieldAround(0, 0, 1), 1000, 1000);
    expect(inside.some((d) => d.id === 'TESTOBJ')).toBe(true);
  });

  it('excludes DSOs outside the image bounds', () => {
    const inside = findDSOsInImage(fieldAround(0, 0, 1), 1000, 1000);
    expect(inside.some((d) => d.id === 'M42')).toBe(false);
  });

  it('excludes DSOs on the far side of the sky from the photo', () => {
    // TESTOBJ (0°, 0°) is opposite the photo's centre: it has no pixel at all, not a mirrored one inside it.
    expect(findDSOsInImage(fieldAround(180, 0, 1), 1000, 1000)).toEqual([]);
  });
});

// ─── findDsoPlacementsInImage ────────────────────────────────────────────────

describe('findDsoPlacementsInImage()', () => {
  const ALL_CATALOGS = new Set([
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
  ]);

  it('returns DSOs whose centre falls within the image, with photo-pixel geometry', () => {
    const placements = findDsoPlacementsInImage(fieldAround(0, 0, 1), 1000, 1000, ALL_CATALOGS);
    const testObj = placements.find((p) => p.dso.id === 'TESTOBJ');
    expect(testObj).toBeDefined();
    expect(testObj!.x).toBeCloseTo(500);
    expect(testObj!.y).toBeCloseTo(500);
    // majAxis = 1′ on a field of 60′ over 1000 px: about 17 px.
    expect(testObj!.majorPx).toBeCloseTo(1000 / 60, 1);
    expect(testObj!.minorPx).toBeCloseTo(1000 / 60, 1);
    expect(Number.isFinite(testObj!.angleDeg)).toBe(true);
  });

  it('excludes DSOs outside the image bounds', () => {
    const placements = findDsoPlacementsInImage(fieldAround(0, 0, 1), 1000, 1000, ALL_CATALOGS);
    expect(placements.some((p) => p.dso.id === 'M42')).toBe(false);
  });

  it('filters by the given catalog set, same predicate as the sky map', () => {
    // SH2-106 has only one catalog family (no alias), so this is the plain
    // exclusion case: disabling SH2 hides it outright.
    const field = fieldAround(308.76, 37.38, 2);
    const withSH2 = findDsoPlacementsInImage(field, 1000, 1000, new Set(['SH2']));
    const withoutSH2 = findDsoPlacementsInImage(field, 1000, 1000, new Set(['NGC']));
    expect(withSH2.some((p) => p.dso.id === 'SH2-106')).toBe(true);
    expect(withoutSH2.some((p) => p.dso.id === 'SH2-106')).toBe(false);
  });

  it('falls back to an enabled catalog alias instead of hiding the DSO entirely', () => {
    // M1's catalogs are ['M1', 'NGC1952']. Unchecking Messier but leaving NGC
    // enabled must still show it — labelled with its NGC alias, not hidden.
    const ngcOnly = findDsoPlacementsInImage(
      fieldAround(83.63, 22.01, 2),
      1000,
      1000,
      new Set(['NGC']),
    );
    const placed = ngcOnly.find((p) => p.dso.id === 'M1');
    expect(placed).toBeDefined();
    expect(placed!.displayId).toBe('NGC1952');
  });

  it('uses the primary id as displayId when its own catalog is enabled', () => {
    const withM = findDsoPlacementsInImage(
      fieldAround(83.63, 22.01, 2),
      1000,
      1000,
      new Set(['M']),
    );
    const placed = withM.find((p) => p.dso.id === 'M1');
    expect(placed).toBeDefined();
    expect(placed!.displayId).toBe('M1');
  });

  it('hides a DSO entirely when none of its catalog aliases are enabled', () => {
    const neither = findDsoPlacementsInImage(
      fieldAround(83.63, 22.01, 2),
      1000,
      1000,
      new Set(['IC', 'LBN']),
    );
    expect(neither.some((p) => p.dso.id === 'M1')).toBe(false);
  });
});

// ─── photoOverlayCatalogs ────────────────────────────────────────────────────

describe('photoOverlayCatalogs()', () => {
  it("adds the catalog of a listed object that the sky map's catalogs would not show", () => {
    // WeDe1 is only in Other, which the default sky map selection leaves off.
    expect(photoOverlayCatalogs(['M', 'NGC', 'IC', 'SH2'], ['WeDe1'])).toEqual([
      'M',
      'NGC',
      'IC',
      'SH2',
      'Other',
    ]);
  });

  it('adds nothing when an enabled alias already shows the object', () => {
    // Abell 35 is also SH2-313, so Sharpless already draws it.
    expect(photoOverlayCatalogs(['SH2'], ['Abell35'])).toEqual(['SH2']);
  });

  it("adds the object's own catalog when none of its aliases is enabled", () => {
    expect(photoOverlayCatalogs(['M', 'NGC'], ['Abell35'])).toEqual(['M', 'NGC', 'Abell']);
  });

  it('resolves an object listed under an alias, and adds each catalog once', () => {
    // NGC1952 is M1, whose own catalog is Messier.
    expect(photoOverlayCatalogs(['IC'], ['NGC1952', 'M1'])).toEqual(['IC', 'M']);
  });

  it('ignores objects the catalog does not know', () => {
    expect(photoOverlayCatalogs(['M'], ['NOT-A-DSO'])).toEqual(['M']);
  });
});

// ─── findDSOIdsFromCorrespondences ───────────────────────────────────────────

describe('findDSOIdsFromCorrespondences()', () => {
  // Three points of a 1000 × 1000 photo of 1° centred on TESTOBJ (0°, 0°), their sky positions from that field.
  const field = fieldAround(0, 0, 1);
  const corr = (pointIndex: number, photoX: number, photoY: number): PhotoCorrespondence => {
    const sky = field.toSky(photoX, photoY);
    return {
      pointIndex,
      photoX,
      photoY,
      starHip: 0,
      starName: `s${pointIndex}`,
      starRa: sky.ra,
      starDec: sky.dec,
    };
  };

  const fieldCorrespondences: PhotoCorrespondence[] = [
    corr(0, 100, 100),
    corr(1, 900, 150),
    corr(2, 400, 900),
  ];

  it('derives DSO ids inside the solved field', () => {
    const ids = findDSOIdsFromCorrespondences(fieldCorrespondences, 1000, 1000);
    expect(ids).toContain('TESTOBJ');
    expect(ids).not.toContain('M42');
  });

  it('returns [] when fewer than 3 correspondences carry RA/Dec', () => {
    expect(findDSOIdsFromCorrespondences(fieldCorrespondences.slice(0, 2), 1000, 1000)).toEqual([]);
  });

  it('ignores correspondences missing RA/Dec when counting the 3 needed', () => {
    const withGaps: PhotoCorrespondence[] = [
      fieldCorrespondences[0],
      { pointIndex: 1, photoX: 5, photoY: 5, starHip: 42, starName: 'noradec' },
      fieldCorrespondences[1],
      fieldCorrespondences[2],
    ];
    expect(findDSOIdsFromCorrespondences(withGaps, 1000, 1000)).toContain('TESTOBJ');
  });

  it('returns [] when image dimensions are unknown', () => {
    expect(findDSOIdsFromCorrespondences(fieldCorrespondences, 0, 0)).toEqual([]);
  });
});

// ─── DSO override system ────────────────────────────────────────────────────────

describe('DSO override system', () => {
  afterEach(() => {
    // Restore any overrides applied during a test to prevent state leakage.
    resetDsoToBaseValues('M1');
    resetDsoToBaseValues('M42');
  });

  // ── getDSOCatalogBaseValues ─────────────────────────────────────────────────

  describe('getDSOCatalogBaseValues()', () => {
    it('returns all original catalog fields for a known DSO', () => {
      const base = getDSOCatalogBaseValues('M1');
      expect(base).not.toBeNull();
      expect(base!.ra).toBe(83.63);
      expect(base!.dec).toBe(22.01);
      expect(base!.nameFr).toBe('Nébuleuse du Crabe');
      expect(base!.nameEn).toBe('Crab Nebula');
      expect(base!.nameEs).toBeNull();
      expect(base!.type).toBe('SNR');
      expect(base!.constellation).toBe('Tau');
      expect(base!.rating).toBe(4);
      expect(base!.difficulty).toBe(3);
    });

    it('returns null for an unknown id', () => {
      expect(getDSOCatalogBaseValues('NONEXISTENT')).toBeNull();
    });

    it('base values are immutable — applying an override does not change them', () => {
      applyAndStoreSingleOverride('M1', { names: { en: 'Changed' }, type: 'RN', rating: 1 });
      const base = getDSOCatalogBaseValues('M1');
      expect(base!.nameEn).toBe('Crab Nebula');
      expect(base!.type).toBe('SNR');
      expect(base!.rating).toBe(4);
    });
  });

  // ── getUserOverride ─────────────────────────────────────────────────────────

  describe('getUserOverride()', () => {
    it('returns undefined when no override is active', () => {
      expect(getUserOverride('M1')).toBeUndefined();
    });

    it('returns the stored override after applyAndStoreSingleOverride', () => {
      applyAndStoreSingleOverride('M1', { names: { en: 'Renamed' }, type: 'RN' });
      const ov = getUserOverride('M1');
      expect(ov).toBeDefined();
      expect(ov!.names?.en).toBe('Renamed');
      expect(ov!.type).toBe('RN');
    });

    it('returns undefined after resetDsoToBaseValues', () => {
      applyAndStoreSingleOverride('M1', { rating: 1 });
      resetDsoToBaseValues('M1');
      expect(getUserOverride('M1')).toBeUndefined();
    });
  });

  // ── applyAndStoreSingleOverride ───────────────────────────────────────────

  describe('applyAndStoreSingleOverride()', () => {
    it('updates displayName for the current language (en)', () => {
      const dso = getDSOById('M1')!;
      applyAndStoreSingleOverride('M1', { names: { en: 'Renamed Crab' } });
      expect(dso.displayName).toBe('Renamed Crab');
    });

    it('fr-only name override does not change displayName when lang=en', () => {
      const dso = getDSOById('M1')!;
      // en base is 'Crab Nebula'; overriding fr only should not affect en displayName
      applyAndStoreSingleOverride('M1', { names: { fr: 'FR seulement' } });
      expect(dso.displayName).toBe('Crab Nebula');
    });

    it('overrides the DSO type', () => {
      const dso = getDSOById('M1')!;
      expect(dso.type).toBe('SNR');
      applyAndStoreSingleOverride('M1', { type: 'RN' });
      expect(dso.type).toBe('RN');
    });

    it('overrides ra and dec', () => {
      const dso = getDSOById('M42')!;
      applyAndStoreSingleOverride('M42', { ra: 90.0, dec: -10.0 });
      expect(dso.ra).toBe(90.0);
      expect(dso.dec).toBe(-10.0);
    });

    it('overrides constellation', () => {
      const dso = getDSOById('M1')!;
      applyAndStoreSingleOverride('M1', { constellation: 'Ori' });
      expect(dso.constellation).toBe('Ori');
    });

    it('overrides rating and difficulty', () => {
      const dso = getDSOById('M1')!;
      applyAndStoreSingleOverride('M1', { rating: 1, difficulty: 5 });
      expect(dso.rating).toBe(1);
      expect(dso.difficulty).toBe(5);
    });

    it('only modifies the specified fields; others remain unchanged', () => {
      const dso = getDSOById('M1')!;
      const origRa = dso.ra;
      const origType = dso.type;
      applyAndStoreSingleOverride('M1', { rating: 2 });
      expect(dso.ra).toBe(origRa); // unaffected
      expect(dso.type).toBe(origType); // unaffected
      expect(dso.rating).toBe(2); // changed
    });

    it('second call replaces the first override entirely', () => {
      applyAndStoreSingleOverride('M1', { rating: 1, difficulty: 5 });
      applyAndStoreSingleOverride('M1', { rating: 3 });
      const dso = getDSOById('M1')!;
      // New override wins for rating
      expect(dso.rating).toBe(3);
      // Difficulty from the first override is NOT preserved (override is replaced, not merged)
      expect(getUserOverride('M1')!.difficulty).toBeUndefined();
    });
  });

  // ── resetDsoToBaseValues ─────────────────────────────────────────────────

  describe('resetDsoToBaseValues()', () => {
    it('restores the original display name', () => {
      applyAndStoreSingleOverride('M1', { names: { en: 'Changed' } });
      resetDsoToBaseValues('M1');
      expect(getDSOById('M1')!.displayName).toBe('Crab Nebula');
    });

    it('restores the original type', () => {
      applyAndStoreSingleOverride('M1', { type: 'DN' });
      resetDsoToBaseValues('M1');
      expect(getDSOById('M1')!.type).toBe('SNR');
    });

    it('restores ra and dec', () => {
      const dso = getDSOById('M42')!;
      applyAndStoreSingleOverride('M42', { ra: 99, dec: -50 });
      resetDsoToBaseValues('M42');
      expect(dso.ra).toBeCloseTo(83.82);
      expect(dso.dec).toBeCloseTo(-5.39);
    });

    it('restores constellation, rating, and difficulty', () => {
      const dso = getDSOById('M1')!;
      applyAndStoreSingleOverride('M1', { constellation: 'Ori', rating: 1, difficulty: 5 });
      resetDsoToBaseValues('M1');
      expect(dso.constellation).toBe('Tau');
      expect(dso.rating).toBe(4);
      expect(dso.difficulty).toBe(3);
    });

    it('clears the stored user override', () => {
      applyAndStoreSingleOverride('M1', { type: 'RN' });
      expect(getUserOverride('M1')).toBeDefined();
      resetDsoToBaseValues('M1');
      expect(getUserOverride('M1')).toBeUndefined();
    });

    it('is a no-op on a DSO with no active override', () => {
      const dso = getDSOById('M1')!;
      const snapshot = { ra: dso.ra, type: dso.type, displayName: dso.displayName };
      resetDsoToBaseValues('M1'); // no override — must not throw or corrupt state
      expect(dso.ra).toBe(snapshot.ra);
      expect(dso.type).toBe(snapshot.type);
      expect(dso.displayName).toBe(snapshot.displayName);
    });
  });
});
