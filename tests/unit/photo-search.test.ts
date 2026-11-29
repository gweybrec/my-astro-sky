import { describe, expect, it } from 'vitest';
import type { Photo } from '@myastrosky/core/types';
import { buildPhotoQueryMatches } from '@myastrosky/core/photo-search';

function makePhoto(overrides: Partial<Photo> = {}): Photo {
  return {
    id: 'p1',
    filename: 'p1.jpg',
    originalName: 'M42 Orion',
    width: 1200,
    height: 900,
    createdAt: new Date().toISOString(),
    correspondences: [],
    dsoIds: ['M42', 'NGC1976'],
    labels: ['nebula', 'orion'],
    pointsOfInterest: [],
    notes: 'great winter target',
    ...overrides,
  };
}

describe('buildPhotoQueryMatches', () => {
  it('ignores accents and ligatures in the query and the photo', () => {
    const photo = makePhoto({
      originalName: 'Cœur.jpg',
      dsoIds: [],
      labels: ['nébuleuse'],
      pointsOfInterest: [],
      notes: '',
    });
    expect(buildPhotoQueryMatches([photo], 'coeur')).toHaveLength(1);
    const [match] = buildPhotoQueryMatches([photo], 'Nebuleuse');
    expect(match.matchingLabels).toEqual(['nébuleuse']);
  });

  it('matches every word of the query on its own, in any order, inside one field', () => {
    const photo = makePhoto({
      originalName: 'Orion_2024-01_stack.jpg',
      dsoIds: [],
      labels: ['north america'],
      notes: '',
    });
    expect(buildPhotoQueryMatches([photo], 'stack orion')).toHaveLength(1);
    expect(buildPhotoQueryMatches([photo], 'america north')[0].matchingLabels).toEqual([
      'north america',
    ]);
    expect(buildPhotoQueryMatches([photo], 'orion america')).toEqual([]);
  });

  it('returns empty list for empty query', () => {
    const matches = buildPhotoQueryMatches([makePhoto()], '   ');
    expect(matches).toEqual([]);
  });

  it('matches on original name', () => {
    const photos = [
      makePhoto({ id: 'a', originalName: 'M42 Orion', dsoIds: [], labels: [], notes: '' }),
      makePhoto({ id: 'b', originalName: 'M31 Andromeda', dsoIds: [], labels: [], notes: '' }),
    ];

    const matches = buildPhotoQueryMatches(photos, 'orion');
    expect(matches).toHaveLength(1);
    expect(matches[0].photo.id).toBe('a');
  });

  it('includes only chips matching the query', () => {
    const photo = makePhoto({ dsoIds: ['M42', 'NGC1976'], labels: ['orion', 'nebula'] });
    const matches = buildPhotoQueryMatches([photo], 'ngc');

    expect(matches).toHaveLength(1);
    expect(matches[0].matchingDsoIds).toEqual(['NGC1976']);
    expect(matches[0].matchingLabels).toEqual([]);
    expect(matches[0].matchingPois).toEqual([]);
  });

  it('reads the mistyped prefixes "ngv" and "nhc" as NGC in the objects', () => {
    const photo = makePhoto({
      originalName: 'Orion',
      dsoIds: ['M42', 'NGC1976'],
      labels: [],
      notes: '',
    });
    expect(buildPhotoQueryMatches([photo], 'ngv1976')[0].matchingDsoIds).toEqual(['NGC1976']);
    expect(buildPhotoQueryMatches([photo], 'nhc')[0].matchingDsoIds).toEqual(['NGC1976']);
  });

  it('matches on a point-of-interest name and returns only matching POIs', () => {
    const photo = makePhoto({
      dsoIds: [],
      labels: [],
      notes: '',
      pointsOfInterest: [
        { name: 'C/2023 A3 (Tsuchinshan-ATLAS)', categoryId: 'cat-comet' },
        { name: 'SN 2023ixf', categoryId: 'cat-supernova' },
      ],
    });

    const matches = buildPhotoQueryMatches([photo], 'tsuchinshan');
    expect(matches).toHaveLength(1);
    expect(matches[0].matchingPois).toEqual([
      { name: 'C/2023 A3 (Tsuchinshan-ATLAS)', categoryId: 'cat-comet' },
    ]);
    expect(matches[0].matchingDsoIds).toEqual([]);
  });

  it('keeps POI matches empty when the match came from the name', () => {
    const photo = makePhoto({
      originalName: 'Comet night',
      dsoIds: [],
      labels: [],
      notes: '',
      pointsOfInterest: [{ name: 'C/2023 A3', categoryId: 'cat-comet' }],
    });

    const matches = buildPhotoQueryMatches([photo], 'night');
    expect(matches).toHaveLength(1);
    expect(matches[0].matchingPois).toEqual([]);
  });

  it('matches by notes while keeping chip matches empty when no chips match', () => {
    const photo = makePhoto({
      notes: 'captured with filter',
      dsoIds: ['M42'],
      labels: ['widefield'],
    });
    const matches = buildPhotoQueryMatches([photo], 'filter');

    expect(matches).toHaveLength(1);
    expect(matches[0].matchingDsoIds).toEqual([]);
    expect(matches[0].matchingLabels).toEqual([]);
  });
});
