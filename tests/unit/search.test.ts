import { describe, it, expect, vi, beforeAll } from 'vitest';
import type { Star, DSO } from '@myastrosky/core/types';

vi.mock('@myastrosky/core/i18n/index', () => ({ t: (key: string) => key }));

vi.mock('@myastrosky/core/catalog/star-registry', () => ({
  getStars: vi.fn(),
  getStarByHip: vi.fn(),
}));

vi.mock('@myastrosky/core/catalog/dso-registry', async (importOriginal) => ({
  isOtherCatalogDso: (
    await importOriginal<typeof import('@myastrosky/core/catalog/dso-registry')>()
  ).isOtherCatalogDso,
  getDSOs: vi.fn(),
}));

vi.mock('../../src/api', () => ({
  searchStarsAPI: vi.fn(async () => []),
}));

import { getStars, getStarByHip } from '@myastrosky/core/catalog/star-registry';
import { getDSOs } from '@myastrosky/core/catalog/dso-registry';
import { searchStarsAPI } from '../../src/api';
import {
  searchStars,
  searchDSOs,
  getDSOTypeName,
  searchUnified,
  searchedAlias,
} from '@myastrosky/core/search';

const mockGetStars = vi.mocked(getStars);
const mockGetStarByHip = vi.mocked(getStarByHip);
const mockGetDSOs = vi.mocked(getDSOs);
const mockSearchStarsAPI = vi.mocked(searchStarsAPI);

const TEST_STARS: Star[] = [
  {
    hip: 27989,
    ra: 88.79,
    dec: 7.41,
    mag: 0.45,
    bv: 1.85,
    name: 'Betelgeuse',
    bayer: 'α',
    desig: 'α Ori',
    constellation: 'Ori',
  },
  {
    hip: 32349,
    ra: 101.29,
    dec: -16.71,
    mag: 0.18,
    bv: -0.03,
    name: 'Rigel',
    bayer: 'β',
    desig: 'β Ori',
    constellation: 'Ori',
  },
  {
    hip: 21421,
    ra: 68.98,
    dec: 16.51,
    mag: 0.87,
    bv: 0.44,
    name: 'Aldebaran',
    bayer: 'α',
    constellation: 'Tau',
  },
  {
    hip: 91262,
    ra: 279.23,
    dec: 38.78,
    mag: 0.03,
    bv: 0.0,
    name: 'Vega',
    bayer: 'α',
    constellation: 'Lyr',
  },
  {
    hip: 65477,
    ra: 201.29,
    dec: -11.16,
    mag: 2.75,
    bv: -0.08,
    desig: '67 Vir',
    constellation: 'Vir',
  },
];

const M42: DSO = {
  id: 'M42',
  ra: 83.82,
  dec: -5.39,
  type: 'EN',
  majAxis: 65,
  minAxis: 60,
  pa: 0,
  mag: 4.0,
  displayName: 'Orion Nebula',
  catalogs: ['M42', 'NGC1976'],
  emissionLines: 'Hα',
  constellation: 'Ori',
  rating: 5,
  difficulty: 1,
};
const M31: DSO = {
  id: 'M31',
  ra: 10.68,
  dec: 41.27,
  type: 'GxS',
  majAxis: 190,
  minAxis: 60,
  pa: 35,
  mag: 3.44,
  displayName: 'Andromeda Galaxy',
  catalogs: ['M31', 'NGC224'],
  emissionLines: null,
  constellation: 'And',
  rating: 5,
  difficulty: 2,
};
const N2024: DSO = {
  id: 'NGC2024',
  ra: 85.42,
  dec: -1.84,
  type: 'EN',
  majAxis: 30,
  minAxis: 30,
  pa: 0,
  mag: null,
  displayName: 'Flame Nebula',
  catalogs: ['NGC2024'],
  emissionLines: null,
  constellation: 'Ori',
  rating: 3,
  difficulty: 2,
};

const TEST_DSOS: DSO[] = [M42, M31, N2024];

beforeAll(() => {
  mockGetStars.mockReturnValue(TEST_STARS);
  mockGetStarByHip.mockImplementation((hip: number) => TEST_STARS.find((s) => s.hip === hip));
  mockGetDSOs.mockReturnValue(TEST_DSOS);
});

// ─── searchStars ──────────────────────────────────────────────────────────────

describe('searchStars()', () => {
  it('returns empty array for empty query', () => {
    expect(searchStars('')).toEqual([]);
    // Current implementation trims after the initial guard, so whitespace-only
    // queries behave as an empty string match and return top stars.
    expect(searchStars('   ')).toHaveLength(TEST_STARS.length);
  });

  it('performs HIP lookup with "hip <n>" syntax', () => {
    const results = searchStars('hip 27989');
    expect(results).toHaveLength(1);
    expect(results[0].star.hip).toBe(27989);
    expect(results[0].score).toBe(100);
  });

  it('performs HIP lookup with bare number', () => {
    const results = searchStars('27989');
    expect(results).toHaveLength(1);
    expect(results[0].star.hip).toBe(27989);
  });

  it('returns empty array for unknown HIP number', () => {
    mockGetStarByHip.mockReturnValueOnce(undefined);
    expect(searchStars('99999')).toEqual([]);
  });

  it('exact name match scores 100+ (brightness boost may push higher)', () => {
    const results = searchStars('Betelgeuse');
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].star.hip).toBe(27989);
    expect(results[0].score).toBeGreaterThanOrEqual(100);
  });

  it('prefix name match scores lower than exact match', () => {
    const exact = searchStars('Betelgeuse')[0];
    const prefix = searchStars('Betelgeu')[0];
    expect(prefix.score).toBeLessThan(exact.score);
  });

  it('case-insensitive name matching', () => {
    const results = searchStars('betelgeuse');
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].star.hip).toBe(27989);
  });

  it('normalizes Greek letter names before matching (alpha → α)', () => {
    const results = searchStars('alpha ori');
    const bayer = results.find((r) => r.star.bayer === 'α' && r.star.constellation === 'Ori');
    expect(bayer).toBeDefined();
  });

  it('matches by Bayer designation', () => {
    const results = searchStars('β ori');
    expect(results.length).toBeGreaterThan(0);
    expect(results.some((r) => r.star.hip === 32349)).toBe(true);
  });

  it('matches by constellation prefix', () => {
    const results = searchStars('lyr');
    expect(results.some((r) => r.star.constellation === 'Lyr')).toBe(true);
  });

  it('respects limit parameter', () => {
    expect(searchStars('ori', 1)).toHaveLength(1);
  });

  it('returns results sorted by score descending', () => {
    const results = searchStars('a');
    for (let i = 1; i < results.length; i++) {
      expect(results[i - 1].score).toBeGreaterThanOrEqual(results[i].score);
    }
  });

  it('contains match scores lower than prefix match', () => {
    const prefix = searchStars('Veg')[0]; // "Vega".startsWith("Veg")
    const contains = searchStars('ega')[0]; // "Vega".includes("ega")
    expect(prefix.score).toBeGreaterThan(contains.score);
  });

  it('matches by desig field', () => {
    const results = searchStars('67 vir');
    expect(results.some((r) => r.star.hip === 65477)).toBe(true);
  });

  it('matches by Flamsteed designation when no name/desig exists', () => {
    const flamStar: Star = {
      hip: 12345,
      ra: 160,
      dec: 56,
      mag: 4.2,
      bv: 0.5,
      flam: 47,
      constellation: 'UMa',
    };
    mockGetStars.mockReturnValueOnce([...TEST_STARS, flamStar]);
    const results = searchStars('47 uma');
    expect(results.some((r) => r.star.hip === 12345)).toBe(true);
  });

  it('uses HIP fallback label when name/desig/flam are absent', () => {
    const unnamed: Star = {
      hip: 42,
      ra: 0,
      dec: 0,
      mag: 2.34,
      bv: 0.1,
      constellation: undefined,
    };
    mockGetStarByHip.mockReturnValueOnce(unnamed);
    const results = searchStars('42');
    expect(results).toHaveLength(1);
    expect(results[0].label).toBe('HIP 42 (?, mag 2.3)');
  });
});

// ─── searchDSOs ───────────────────────────────────────────────────────────────

describe('searchDSOs()', () => {
  it('returns empty array for empty query', () => {
    expect(searchDSOs('')).toEqual([]);
  });

  it('exact ID match scores highest', () => {
    const results = searchDSOs('M42');
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].dso.id).toBe('M42');
    expect(results[0].score).toBeGreaterThanOrEqual(100);
  });

  it('case-insensitive ID matching', () => {
    expect(searchDSOs('m42')[0].dso.id).toBe('M42');
  });

  it('reads the mistyped prefixes "ngv" and "nhc" as NGC, with the same scores', () => {
    for (const typed of ['ngv1976', 'NHC 1976', '  Ngv1976']) {
      const results = searchDSOs(typed);
      expect(results[0].dso.id).toBe('M42');
      expect(results[0].score).toBe(searchDSOs('NGC1976')[0].score);
    }
    expect(searchDSOs('nhc202').some((r) => r.dso.id === 'NGC2024')).toBe(true);
  });

  it('ID prefix match', () => {
    const ids = searchDSOs('M3').map((r) => r.dso.id);
    expect(ids).toContain('M31');
  });

  it('exact display name match scores high', () => {
    const results = searchDSOs('Orion Nebula');
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].dso.id).toBe('M42');
  });

  it('name prefix match', () => {
    expect(searchDSOs('Orion').some((r) => r.dso.id === 'M42')).toBe(true);
  });

  it('name contains match', () => {
    expect(searchDSOs('nebula').length).toBeGreaterThan(0);
  });

  it('alias match — alternate catalog ID resolves to primary', () => {
    const results = searchDSOs('NGC1976');
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].dso.id).toBe('M42');
  });

  it('partial ID match', () => {
    expect(searchDSOs('ngc202').some((r) => r.dso.id === 'NGC2024')).toBe(true);
  });

  it('respects limit parameter', () => {
    expect(searchDSOs('m', 1)).toHaveLength(1);
  });

  it('returns results sorted by score descending', () => {
    const results = searchDSOs('m');
    for (let i = 1; i < results.length; i++) {
      expect(results[i - 1].score).toBeGreaterThanOrEqual(results[i].score);
    }
  });

  it('exact match scores higher than prefix match', () => {
    const exact = searchDSOs('M42')[0];
    const prefix = searchDSOs('M4')[0];
    expect(exact.score).toBeGreaterThanOrEqual(prefix.score);
  });

  it('exact alias ranks first over other objects whose id merely has the query as a prefix', () => {
    // Regression: searching "Barnard33" returned Barnard330..337 (id-prefix) and
    // never IC434, which carries "Barnard33" as an exact alias.
    const ic434: DSO = {
      id: 'IC434',
      ra: 85.2,
      dec: -2.45,
      type: 'EN',
      majAxis: 90,
      minAxis: 30,
      pa: 0,
      mag: null,
      displayName: 'Horsehead Nebula',
      catalogs: ['IC434', 'LBN953', 'Barnard33'],
      emissionLines: null,
      constellation: 'Ori',
      rating: 5,
      difficulty: 3,
    };
    const b330: DSO = {
      id: 'Barnard330',
      ra: 270,
      dec: -25,
      type: 'DN',
      majAxis: 5,
      minAxis: 5,
      pa: 0,
      mag: null,
      displayName: null,
      catalogs: ['Barnard330'],
      emissionLines: null,
      constellation: 'Sgr',
      rating: 1,
      difficulty: 3,
    };
    mockGetDSOs.mockReturnValueOnce([b330, ic434]);
    const results = searchDSOs('Barnard33');
    expect(results[0].dso.id).toBe('IC434');
  });

  it('matches catalog ids ignoring spaces ("Barnard 33" → IC434, "ngc 1976" → M42)', () => {
    const ic434: DSO = {
      id: 'IC434',
      ra: 85.2,
      dec: -2.45,
      type: 'EN',
      majAxis: 90,
      minAxis: 30,
      pa: 0,
      mag: null,
      displayName: 'Horsehead Nebula',
      catalogs: ['IC434', 'Barnard33'],
      emissionLines: null,
      constellation: 'Ori',
      rating: 5,
      difficulty: 3,
    };
    mockGetDSOs.mockReturnValueOnce([ic434]);
    expect(searchDSOs('Barnard 33')[0]?.dso.id).toBe('IC434');
    expect(searchDSOs('ngc 1976')[0]?.dso.id).toBe('M42');
  });

  it('matches dotted aliases stored with spaces ("PK 217+14.1" → Abell24)', () => {
    // Regression: the canonical "PK 217+14.1" is stored as "PK 217+14  1"
    // (dot → double space). Neither "PK 217+14.1" nor "PK 217" matched because
    // the query stripped spaces while the alias kept them.
    const abell24: DSO = {
      id: 'Abell24',
      ra: 112.3,
      dec: 3.0,
      type: 'PN',
      majAxis: 6,
      minAxis: 6,
      pa: 0,
      mag: null,
      displayName: null,
      catalogs: ['Abell24', 'PK 217+14  1', 'PN G217.1+14.7'],
      emissionLines: null,
      constellation: 'CMi',
      rating: 1,
      difficulty: 5,
    };
    mockGetDSOs.mockReturnValue([...TEST_DSOS, abell24]);
    try {
      expect(searchDSOs('PK 217+14.1')[0]?.dso.id).toBe('Abell24');
      expect(searchDSOs('PK 217+14 1')[0]?.dso.id).toBe('Abell24');
      expect(searchDSOs('PK 217').some((r) => r.dso.id === 'Abell24')).toBe(true);
    } finally {
      mockGetDSOs.mockReturnValue(TEST_DSOS);
    }
  });

  it('does not repeat id and name when the name is just the spaced-out id', () => {
    // Regression: id "Abell24" + displayName "Abell 24" produced the redundant
    // label "Abell24 – Abell 24".
    const abell24: DSO = {
      id: 'Abell24',
      ra: 112.3,
      dec: 3.0,
      type: 'PN',
      majAxis: 6,
      minAxis: 6,
      pa: 0,
      mag: null,
      displayName: 'Abell 24',
      catalogs: ['Abell24', 'PN G217.1+14.7'],
      emissionLines: null,
      constellation: 'CMi',
      rating: 1,
      difficulty: 5,
    };
    mockGetDSOs.mockReturnValueOnce([...TEST_DSOS, abell24]);
    const result = searchDSOs('Abell24')[0];
    expect(result.label).toBe('Abell 24 (PN G217.1+14.7)');
  });

  it('labels an object in no named catalogue by its proper name, else its id', () => {
    const named: DSO = {
      id: 'WeDe1',
      ra: 89.85,
      dec: 10.69,
      type: 'PN',
      majAxis: 22,
      minAxis: 17,
      pa: 0,
      mag: null,
      displayName: 'WeDe 1',
      catalogs: ['WeDe1', 'PN G197.4-06.4'],
      emissionLines: null,
      constellation: 'Ori',
      rating: 3,
      difficulty: 2,
    };
    const unnamed: DSO = {
      id: 'Xyz123',
      ra: 12,
      dec: -3,
      type: 'PN',
      majAxis: 5,
      minAxis: 4,
      pa: 0,
      mag: null,
      displayName: null,
      catalogs: ['Xyz123'],
      emissionLines: null,
      constellation: 'Ori',
      rating: 1,
      difficulty: 5,
    };
    mockGetDSOs.mockReturnValue([...TEST_DSOS, named, unnamed]);
    expect(searchDSOs('WeDe1')[0].label).toBe('WeDe 1 (PN G197.4-06.4)');
    expect(searchDSOs('Xyz123')[0].label).toBe('Xyz123 (dso.types.PN)');
    mockGetDSOs.mockReturnValue(TEST_DSOS);
  });

  it('finds a name typed without its accents or ligatures, with the same score', () => {
    const heart: DSO = {
      ...N2024,
      id: 'IC1805',
      catalogs: ['IC1805'],
      displayName: 'Nébuleuse du Cœur',
    };
    mockGetDSOs.mockReturnValue([...TEST_DSOS, heart]);
    const exact = searchDSOs('Nébuleuse du Cœur')[0];
    expect(exact.dso.id).toBe('IC1805');
    for (const typed of ['nebuleuse du coeur', 'NEBULEUSE DU COEUR', 'nébuleuse du cœur']) {
      expect(searchDSOs(typed)[0].score).toBe(exact.score);
    }
    for (const typed of ['coeur', 'cœur', 'Coeur', 'nebuleuse', 'nèbuleuse']) {
      expect(searchDSOs(typed).map((r) => r.dso.id)).toContain('IC1805');
    }
    expect(searchDSOs('coeurs')).toEqual([]);
    mockGetDSOs.mockReturnValue(TEST_DSOS);
  });

  it('finds a name holding every typed word, in any order, below a name holding the whole text', () => {
    const america: DSO = {
      ...N2024,
      id: 'NGC7000',
      catalogs: ['NGC7000'],
      displayName: "Nébuleuse de l'Amérique du Nord",
    };
    mockGetDSOs.mockReturnValue([...TEST_DSOS, america]);
    for (const typed of ['nebuleuse amerique', 'nord amerique', 'Amérique  NÉBULEUSE']) {
      expect(searchDSOs(typed).map((r) => r.dso.id)).toEqual(['NGC7000']);
    }
    expect(searchDSOs('amerique nebuleuse')[0].score).toBeLessThan(
      searchDSOs("de l'amerique")[0].score,
    );
    expect(searchDSOs('nebuleuse europe')).toEqual([]);
    mockGetDSOs.mockReturnValue(TEST_DSOS);
  });

  it('follows a name that changes with the language', () => {
    const heart: DSO = {
      ...N2024,
      id: 'IC1805',
      catalogs: ['IC1805'],
      displayName: 'Nébuleuse du Cœur',
    };
    mockGetDSOs.mockReturnValue([heart]);
    expect(searchDSOs('coeur')).toHaveLength(1);
    heart.displayName = 'Heart Nebula';
    expect(searchDSOs('coeur')).toEqual([]);
    expect(searchDSOs('heart')).toHaveLength(1);
    mockGetDSOs.mockReturnValue(TEST_DSOS);
  });
});

// ─── getDSOTypeName ───────────────────────────────────────────────────────────

describe('getDSOTypeName()', () => {
  it('delegates to t() with the dso.types.<type> key pattern', () => {
    expect(getDSOTypeName('EN')).toBe('dso.types.EN');
    expect(getDSOTypeName('GxS')).toBe('dso.types.GxS');
    expect(getDSOTypeName('PN')).toBe('dso.types.PN');
  });
});

// ─── searchUnified ────────────────────────────────────────────────────────────

describe('searchUnified()', () => {
  it('merges star API results into unified list', async () => {
    mockSearchStarsAPI.mockResolvedValueOnce([
      {
        hip: 1,
        ra: 10,
        dec: 20,
        mag: 1.2,
        name: 'Test Star',
        label: 'Test Star',
        score: 77,
      },
    ]);
    const results = await searchUnified('test');
    expect(results.some((r) => r.type === 'star' && r.star?.hip === 1)).toBe(true);
  });

  it('returns empty array for empty query', async () => {
    expect(await searchUnified('')).toEqual([]);
  });

  it('merges DSO results into unified list (stars API mocked empty)', async () => {
    const results = await searchUnified('Orion Nebula');
    expect(results.length).toBeGreaterThan(0);
    expect(results.every((r) => r.type === 'dso' || r.type === 'star')).toBe(true);
  });

  it('returns results sorted by score descending', async () => {
    const results = await searchUnified('m');
    for (let i = 1; i < results.length; i++) {
      expect(results[i - 1].score).toBeGreaterThanOrEqual(results[i].score);
    }
  });

  it('respects the unified limit parameter', async () => {
    mockSearchStarsAPI.mockResolvedValueOnce([
      { hip: 10, ra: 1, dec: 1, mag: 2, label: 'S1', score: 95 },
      { hip: 11, ra: 2, dec: 2, mag: 2, label: 'S2', score: 94 },
    ] as any);
    const results = await searchUnified('m', 1);
    expect(results).toHaveLength(1);
  });
});

describe('searchedAlias', () => {
  const m31 = { id: 'M31', catalogs: ['M31', 'NGC224', 'UGC454'] } as unknown as DSO;

  it('gives the alias the text names, exactly or as its start, spaces and case ignored', () => {
    expect(searchedAlias(m31, 'NGC224')).toBe('NGC224');
    expect(searchedAlias(m31, 'ngc 22')).toBe('NGC224');
    expect(searchedAlias(m31, 'ugc')).toBe('UGC454');
  });

  it('gives nothing when the main designation matches, or no alias does', () => {
    expect(searchedAlias(m31, 'M31')).toBeUndefined();
    expect(searchedAlias(m31, 'm3')).toBeUndefined();
    expect(searchedAlias(m31, 'andromeda')).toBeUndefined();
    expect(searchedAlias(m31, '  ')).toBeUndefined();
  });

  it('prefers the alias named exactly over one the text only starts', () => {
    const d = { id: 'X', catalogs: ['X', 'LBN9740', 'LBN974'] } as unknown as DSO;
    expect(searchedAlias(d, 'LBN974')).toBe('LBN974');
  });

  it('reads a mistyped catalogue prefix as the search does', () => {
    expect(searchedAlias(m31, 'ngv224')).toBe('NGC224');
  });
});
