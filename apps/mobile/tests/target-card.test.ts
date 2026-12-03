import { describe, expect, it } from 'vitest';
import type { DSO } from '@myastrosky/core/types';
import { t } from '@myastrosky/core/i18n/index';
import { targetCard } from '../src/target-card';

const base: DSO = {
  id: 'NGC7000',
  ra: 314.7,
  dec: 44.3,
  type: 'EN',
  majAxis: 120,
  minAxis: 100,
  pa: 0,
  mag: 4,
  displayName: 'Nébuleuse North America',
  catalogs: ['NGC7000'],
  emissionLines: null,
  constellation: 'Cyg',
  rating: 5,
  difficulty: 2,
  containerId: null,
  priority: 0,
};
const figures = { scorePct: 80, fovFitPct: 60 };
const labels = (dso: DSO) => targetCard(dso, figures).facts.map((f) => f.label);

describe('targetCard', () => {
  it('gives a deep-sky object its score and field fit', () => {
    expect(labels(base)).toEqual(
      expect.arrayContaining([t('targets.results.score'), t('targets.results.fov')]),
    );
  });

  it('leaves the field fit out for a double or multiple star, as the desktop', () => {
    const albireo: DSO = {
      ...base,
      id: 'star:95947',
      type: 'MS',
      displayName: 'Albireo',
      catalogs: ['β Cyg'],
      majAxis: null,
      multiplicity: { components: 2, sep: '34.7"' },
    };
    expect(labels(albireo)).toContain(t('targets.results.score'));
    expect(labels(albireo)).not.toContain(t('targets.results.fov'));
  });
});
