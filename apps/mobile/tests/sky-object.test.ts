import { beforeEach, describe, expect, it, vi } from 'vitest';

// The screens load plans, setups, shared skies and the gear lists: answer them here, never from a server.
vi.mock('@myastrosky/app-state/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getPlans: () => Promise.resolve([]),
  getGearSetups: () => Promise.resolve([]),
  getSharedSkies: () => Promise.resolve([]),
}));
vi.mock('@myastrosky/core/gear-catalog', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getTelescopes: () => Promise.resolve([]),
  getCameras: () => Promise.resolve([]),
  getAccessories: () => Promise.resolve([]),
}));
import { defineComponent, h } from 'vue';
import { mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { createPinia, setActivePinia } from 'pinia';
import { configureStorage, createMemoryStore } from '@myastrosky/core/platform/storage';
import { writeObserverLocation } from '@myastrosky/core/observer-location';
import type { DSO } from '@myastrosky/core/types';
import { useSkyTimeStore } from '@myastrosky/app-state/stores/sky-time';
import { ionicStubs, mapSheetHost } from './helpers';

// The page's own "entered" hooks run at once in these tests; its "leaving" hooks when a test says Ionic fires them.
const leaving = vi.hoisted(() => [] as (() => void)[]);
vi.mock('@ionic/vue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ionic/vue')>()),
  onIonViewDidEnter: (fn: () => void) => fn(),
  onIonViewWillLeave: (fn: () => void) => leaving.push(fn),
}));

import SkyObjectSheet from '../src/pages/sky/SkyObjectSheet.vue';
import PlanPickerSheet from '../src/pages/targets/PlanPickerSheet.vue';
import PhoneRow from '../src/components/PhoneRow.vue';
import type { SkySelection } from '../src/composables/useSkySelection';
import { useBackClose } from '../src/composables/useBackClose';

/** "Ciel, objet sélectionné": the sheet of the selected object, and the back button that closes it. */

const M31 = {
  id: 'M31',
  catalogs: ['M31', 'NGC224'],
  displayName: "Galaxie d'Andromède",
  type: 'GxS',
  constellation: 'And',
  mag: 3.4,
  majAxis: 178,
  minAxis: 63,
  ra: 10.68,
  dec: 41.27,
} as unknown as DSO;

const VEGA = {
  hip: 91262,
  name: 'Vega',
  bayer: 'α',
  constellation: 'Lyr',
  ra: 279.23,
  dec: 38.78,
  mag: 0.03,
  bv: 0,
};
const mountSheet = (
  selection: Exclude<SkySelection, { kind: 'photo' }> = { kind: 'dso', dso: M31 },
) =>
  mount(SkyObjectSheet, {
    props: { selection },
    global: { stubs: ionicStubs, provide: mapSheetHost },
  });
const factsOf = (w: ReturnType<typeof mount>) =>
  w
    .findAll('.mob-figure')
    .map((f) => [f.find('.mob-figure-label').text(), f.find('.mob-figure-value').text()]);

describe('the object sheet', () => {
  beforeEach(() => {
    localStorage.setItem('lang', 'fr');
    configureStorage(createMemoryStore());
    setActivePinia(createPinia());
  });

  it('names the object as the board does: name, designation, type and constellation', () => {
    const w = mountSheet();
    expect(w.find('.mob-sheet-title').text()).toBe("Galaxie d'Andromède");
    expect(w.find('.mob-meta').text()).toContain('M31');
    expect(w.find('.mob-badge--type').text()).toBe('Galaxie spirale');
    expect(w.find('.mob-badge--const').text()).toBe('AND');
  });

  it('shows only the magnitude and the size without a location', () => {
    expect(factsOf(mountSheet())).toEqual([
      ['Magnitude', '3.4'],
      ['Taille', "178.0' × 63.0'"],
    ]);
  });

  it('leaves the size out when the catalogue has none', () => {
    const noSize = { ...M31, majAxis: null, minAxis: null } as unknown as DSO;
    expect(factsOf(mountSheet({ kind: 'dso', dso: noSize }))).toEqual([['Magnitude', '3.4']]);
  });

  it('adds the photo interest and the difficulty the catalogue has', () => {
    const rated = { ...M31, rating: 5, difficulty: 1 } as unknown as DSO;
    expect(factsOf(mountSheet({ kind: 'dso', dso: rated })).slice(2)).toEqual([
      ['Intérêt DSO', '★★★★★'],
      ['Difficulté', '◆◇◇◇◇'],
    ]);
  });

  it('adds the altitude and the transit in date mode with a location, local sky or not', () => {
    writeObserverLocation(48.58, 7.75);
    setActivePinia(createPinia());
    expect(factsOf(mountSheet()).map((f) => f[0])).toEqual(['Magnitude', 'Taille']);

    const time = useSkyTimeStore();
    time.setMode('date');
    const date = factsOf(mountSheet());
    expect(date.map((f) => f[0])).toEqual(['Altitude', 'Au plus haut', 'Magnitude', 'Taille']);
    expect(date[0][1]).toMatch(/^-?\d+°$/);
    expect(date[1][1]).toMatch(/^\d{2}:\d{2}$/);

    time.setLocalSkyMode(true);
    expect(factsOf(mountSheet())).toEqual(date);
  });

  /** The buttons over the menu, by their words (the ⋮ button by its name). */
  const actionsOf = (w: ReturnType<typeof mountSheet>) =>
    w.findAll('.mob-object-actions button').map((b) => b.text() || b.attributes('aria-label'));
  const press = (w: ReturnType<typeof mountSheet>, name: string) =>
    w
      .findAll('.mob-object-actions button')
      .find((b) => (b.text() || b.attributes('aria-label')) === name)!
      .trigger('click');
  const pressRow = async (w: ReturnType<typeof mountSheet>, title: string) => {
    await press(w, "Actions sur l'objet");
    w.findAllComponents(PhoneRow)
      .find((r) => r.props('title') === title)!
      .vm.$emit('click');
    await w.vm.$nextTick();
  };

  it('has the plan and the frame as buttons, the mosaic and the edit in the menu', () => {
    const w = mountSheet();
    expect(actionsOf(w)).toEqual(['Ajouter au plan', 'Ajouter un cadre', "Actions sur l'objet"]);
    expect(
      w
        .findAllComponents(PhoneRow)
        .map((r) => r.props('title'))
        .slice(0, 2),
    ).toEqual(['Ajouter une mosaïque', 'Modifier']);
  });

  it("asks the page for the object's corrections page, and opens the plan picker for the object", async () => {
    const w = mountSheet();
    const picker = () => w.findComponent(PlanPickerSheet);
    await pressRow(w, 'Modifier');
    expect(w.emitted('edit')).toHaveLength(1);
    expect(picker().props('open')).toBe(false);
    await press(w, 'Ajouter au plan');
    expect(picker().props('open')).toBe(true);
    expect(picker().props('target')).toMatchObject({ name: "Galaxie d'Andromède" });
  });

  it('asks the page for "Créer un cadre" and "Créer une mosaïque"', async () => {
    const w = mountSheet();
    await press(w, 'Ajouter un cadre');
    expect(w.emitted('addFrame')).toHaveLength(1);
    await pressRow(w, 'Ajouter une mosaïque');
    expect(w.emitted('addMosaic')).toHaveLength(1);
  });

  it("closes from the handle and by Ionic's drag down", async () => {
    const w = mountSheet();
    await w.find('.mob-sheet-grab').trigger('click');
    expect(w.emitted('close')).toHaveLength(1);
    w.findComponent(ionicStubs.IonModal).vm.$emit('didDismiss', { detail: { role: 'gesture' } });
    expect(w.emitted('close')).toHaveLength(2);
  });
});

describe('the sheet of a star', () => {
  beforeEach(() => {
    localStorage.setItem('lang', 'fr');
    configureStorage(createMemoryStore());
    setActivePinia(createPinia());
  });
  const star = (over: object = {}): Exclude<SkySelection, { kind: 'photo' }> => ({
    kind: 'star',
    star: { ...VEGA, ...over },
  });

  it('names the star with its designation and constellation, and no type badge', () => {
    const w = mountSheet(star());
    expect(w.find('.mob-sheet-title').text()).toBe('Vega');
    expect(w.find('.mob-meta').text()).toContain('α Lyr');
    expect(w.find('.mob-badge--type').exists()).toBe(false);
    expect(w.find('.mob-badge--const').text()).toBe('LYR');
  });

  it('writes the magnitude with two decimals, as the desktop does for stars', () => {
    expect(factsOf(mountSheet(star()))).toEqual([['Magnitude', '0.03']]);
  });

  it('takes the Bayer name for the title when the star has no name, then HIP', () => {
    expect(
      mountSheet(star({ name: undefined }))
        .find('.mob-sheet-title')
        .text(),
    ).toBe('α Lyr');
    expect(
      mountSheet(star({ name: undefined, bayer: undefined, constellation: undefined }))
        .find('.mob-sheet-title')
        .text(),
    ).toBe('HIP 91262');
  });

  it('gives a multiple star its multiplicity in the badge', () => {
    const w = mountSheet(star({ multiplicity: { components: 2, sep: 3.2 } }));
    expect(w.find('.mob-badge--type').text()).toContain('3.2');
  });

  it('has the desktop actions of a star: a frame and a mosaic (the desktop has no star editor)', () => {
    const labels = mountSheet(star())
      .findAll('.mob-object-actions button')
      .map((b) => b.text());
    expect(labels).toEqual(['Ajouter un cadre', 'Ajouter une mosaïque']);
    expect(mountSheet(star()).find('.mob-sheet-modal:not(.mob-sheet-modal--map)').exists()).toBe(
      false,
    );
  });

  it('shows the altitude and the transit in date mode with a location, like an object; no size', () => {
    writeObserverLocation(48.58, 7.75);
    setActivePinia(createPinia());
    useSkyTimeStore().setMode('date');
    expect(factsOf(mountSheet(star())).map((f) => f[0])).toEqual([
      'Altitude',
      'Au plus haut',
      'Magnitude',
    ]);
  });
});

describe('the back button with the sheet open', () => {
  const press = () => {
    let handler: ((processNext: () => void) => void) | undefined;
    document.dispatchEvent(
      new CustomEvent('ionBackButton', {
        detail: { register: (_priority: number, h: typeof handler) => (handler = h) },
      }),
    );
    const next = vi.fn();
    handler?.(next);
    return { next, registered: handler !== undefined };
  };
  const mountHost = (isOpen: () => boolean, close: () => void) =>
    mount(
      defineComponent({
        setup() {
          useBackClose(isOpen, close);
          return () => h('div');
        },
      }),
    );

  it('closes the sheet instead of going on', () => {
    const close = vi.fn();
    const w = mountHost(() => true, close);
    const { next } = press();
    expect(close).toHaveBeenCalledTimes(1);
    expect(next).not.toHaveBeenCalled();
    w.unmount();
  });

  it('goes on to the next handler when the sheet is closed', () => {
    const close = vi.fn();
    const w = mountHost(() => false, close);
    const { next } = press();
    expect(close).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
    w.unmount();
  });

  it('stops listening when the page is gone', () => {
    const w = mountHost(() => true, vi.fn());
    w.unmount();
    expect(press().registered).toBe(false);
  });

  it('leaves the press to a page pushed above it, as the back arrow of that page does', async () => {
    // The map's tab keeps its sheet open under a page pushed above the tabs, and is not told it was left.
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:p(.*)*', component: { template: '<div />' } }],
    });
    await router.push('/tabs/sky');
    const close = vi.fn();
    const w = mount(
      defineComponent({
        setup() {
          useBackClose(() => true, close);
          return () => h('div');
        },
      }),
      { global: { plugins: [router] } },
    );
    expect(press().next).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
    await router.push('/sky/draw-order');
    const { next } = press();
    expect(close).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledTimes(1);
    w.unmount();
  });

  it('closes the sheet again once the page pushed above it is gone, though nothing told the tab it is back', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:p(.*)*', component: { template: '<div />' } }],
    });
    await router.push('/tabs/sky');
    const close = vi.fn();
    const w = mount(
      defineComponent({
        setup() {
          useBackClose(() => true, close);
          return () => h('div');
        },
      }),
      { global: { plugins: [router] } },
    );
    // Ionic tells the tab's page it leaves when a page is pushed above the tabs, and nothing when that page is gone.
    await router.push('/sky/draw-order');
    leaving.splice(0).forEach((fn) => fn());
    await router.replace('/tabs/sky');
    expect(press().next).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
    w.unmount();
  });
});
