import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import type { DSO } from '@myastrosky/core/types';

vi.mock('../../src/fov-overlay', () => ({
  openFramePicker: vi.fn(),
  openNewMosaicDialog: vi.fn(),
}));

import DSOInfoPanel from '../../src/components/panels/DSOInfoPanel.vue';
import StarInfoPanel from '../../src/components/panels/StarInfoPanel.vue';
import { openFramePicker } from '../../src/fov-overlay';

const M42 = {
  id: 'M42',
  catalogs: ['M42', 'NGC1976', 'SH2-281'],
  displayName: "Nébuleuse d'Orion",
  type: 'EmN',
  constellation: 'Ori',
  mag: 4,
  majAxis: 90,
  minAxis: 60,
  rating: 5,
  difficulty: 1,
  emissionLines: null,
  ra: 83.82,
  dec: -5.39,
} as unknown as DSO;

const figures = (w: ReturnType<typeof mount>) => w.findAll('.info-figure').map((f) => f.text());

describe('the panels of a picked object and a picked star', () => {
  beforeEach(() => {
    localStorage.setItem('lang', 'fr');
    setActivePinia(createPinia());
  });

  it('shows an object in figures, its other names on a line, and its actions, the edit in a menu', async () => {
    const w = mount(DSOInfoPanel, { props: { dso: M42 } });
    expect(w.text()).toContain('M42 · ');
    expect(figures(w)).toEqual(['4.0', "90.0' × 60.0'", '★★★★★', '◆◇◇◇◇']);
    expect(w.text()).toContain('NGC1976, SH2-281');
    expect(w.findAll('button').map((b) => b.text())).toEqual(['Cadre', 'Mosaïque', '']);
    await w.find('button[title="Ajouter un cadre"]').trigger('click');
    expect(openFramePicker).toHaveBeenCalledOnce();
    await w.find('button[title="Actions sur l\'objet"]').trigger('click');
    await w.find('[role="menuitem"]').trigger('click');
    expect(w.emitted('edit')).toHaveLength(1);
    expect(w.find('[role="menuitem"]').exists()).toBe(false);
  });

  it('leaves out the figures the catalogue does not have', () => {
    const bare = { ...M42, mag: null, majAxis: null, rating: null, difficulty: null } as DSO;
    expect(figures(mount(DSOInfoPanel, { props: { dso: bare } }))).toEqual([]);
  });

  it('shows a star the same way, with its two actions', () => {
    const star = {
      hip: 91262,
      name: 'Vega',
      bayer: 'α',
      constellation: 'Lyr',
      ra: 279.2,
      dec: 38.8,
    };
    const w = mount(StarInfoPanel, { props: { star: { ...star, mag: 0.03 } as never } });
    expect(w.text()).toContain('α Lyr · HIP 91262');
    expect(figures(w)).toEqual(['0.03']);
    expect(w.findAll('button').map((b) => b.text())).toEqual(['Cadre', 'Mosaïque']);
  });
});
