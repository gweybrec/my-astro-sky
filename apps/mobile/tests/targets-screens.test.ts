import { describe, it, expect, vi, beforeEach } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { configureStorage, createMemoryStore, storage } from '@myastrosky/core/platform/storage';
import { configureGearCatalogLoader } from '@myastrosky/core/platform/gear-loader';
import { setBackend } from '@myastrosky/app-state/backend';
import type { Component } from 'vue';
import type { DSO } from '@myastrosky/core/types';
import { ionicStubs } from './helpers';

const showError = vi.fn();
const showNotice = vi.fn();
const confirm = vi.fn();
const showInfo = vi.fn();
vi.mock('../src/composables/useErrorToast', () => ({
  useErrorToast: () => ({ showError, showNotice }),
}));
// The shuffle reverses, so that its order can be told.
const shuffleArray = vi.fn(<T>(a: T[]) => [...a].reverse());
vi.mock('@myastrosky/core/targets/sorting', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  shuffleArray: <T>(a: T[]) => shuffleArray(a),
}));
vi.mock('../src/composables/useConfirm', () => ({
  useConfirm: () => ({ confirm }),
  showInfo: (...a: unknown[]) => showInfo(...a),
}));
vi.mock('../src/catalogs', () => ({ catalogsReady: () => Promise.resolve() }));
// Three constellations, out of order and one listed twice, as the registry lists a few.
vi.mock('@myastrosky/core/catalog/star-registry', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getConstellationInfos: () =>
    [
      ['CYG', 'Cygne'],
      ['AND', 'Andromède'],
      ['AQL', 'Aigle'],
      ['AND', 'Andromède'],
    ].map(([id, displayName]) => ({ id, name: id, displayName, ra: 0, dec: 0 })),
}));

const search = vi.fn();
vi.mock('@myastrosky/core/targets/recommend', () => ({
  runTargetRecommendationSliced: (...a: unknown[]) => search(...a),
}));

import TargetsPage from '../src/pages/TargetsPage.vue';
import TargetSummary from '../src/pages/targets/TargetSummary.vue';
import TypesSheet from '../src/pages/targets/TypesSheet.vue';
import SearchSettingsSheet from '../src/pages/targets/SearchSettingsSheet.vue';
import RegionsPage from '../src/pages/RegionsPage.vue';
import { skyRegionDraw, skyRegionView } from '../src/sky-modes';
import { writeObserverLocation } from '@myastrosky/core/observer-location';
import PhoneNativePicker from '../src/components/PhoneNativePicker.vue';
import PhoneDateSheet from '../src/components/PhoneDateSheet.vue';
import PhoneRadioSheet from '../src/components/PhoneRadioSheet.vue';
import SkyCheckSheet from '../src/pages/sky/SkyCheckSheet.vue';
import { DSO_CATALOGS_ALL } from '@myastrosky/core/catalog/dso-registry';
import { reloadTargetsPrefs, updateTargetsPrefs } from '../src/composables/useTargets';

const GEAR = {
  telescope: [
    {
      id: 't1',
      brand: 'Askar',
      model: 'FRA400',
      aperture_mm: 72,
      focal_length_mm: 400,
      f_ratio: 5.6,
      is_smart_telescope: false,
      integrated_camera_id: null,
    },
  ],
  camera: [
    {
      id: 'c1',
      brand: 'ZWO',
      model: 'ASI533MC',
      sensor_width_mm: 11.3,
      sensor_height_mm: 11.3,
      pixel_size_um: 3.76,
      resolution_x: 3008,
      resolution_y: 3008,
      color_type: 'OSC',
    },
  ],
  accessory: [],
  filter: [],
} as const;

const setups = [
  {
    id: 's1',
    name: 'Équipement 1',
    telescopeId: 't1',
    cameraId: 'c1',
    accessoryId: null,
    enabled: true,
  },
];
const regions = [
  { id: 'r1', name: 'Vue depuis le jardin', color: '#4a9eff', points: [] },
  { id: 'r2', name: 'Ciel du nord', color: '#5ec27a', points: [] },
];

// The Targets search's observatory, and another one whose observable sky is a region.
const observatories = [
  {
    id: 'obs-1',
    name: 'Jardin',
    lat: 48.58,
    lon: 7.75,
    elevationM: 142,
    elevationManual: false,
    eyeHeightM: 1.7,
    skyRegionId: null,
  },
  {
    id: 'obs-2',
    name: 'Col du Donon',
    lat: 48.51,
    lon: 7.17,
    elevationM: 142,
    elevationManual: false,
    eyeHeightM: 1.7,
    skyRegionId: 'r2',
  },
];

const backend = {
  observatories: { list: vi.fn() },
  gear: { listSetups: vi.fn(), listCatalog: vi.fn() },
  photos: { listWithSizes: vi.fn() },
  skyRegions: { list: vi.fn(), remove: vi.fn() },
  horizon: { getProfile: vi.fn() },
  plans: { list: vi.fn() },
};

// A plan with its own night, place and setup, a week after the night the Cibles search is set to.
const PLAN = {
  id: 'p1',
  name: 'Nuit du 2026-10-03',
  position: 0,
  nightOf: '2026-10-03',
  setupId: 's2',
  lat: 43.6,
  lon: 1.44,
  sortBy: 'transit',
  entries: [],
  mosaics: [],
};
const setup2 = {
  id: 's2',
  name: 'Lunette 72',
  telescopeId: 't1',
  cameraId: 'c1',
  accessoryId: null,
  enabled: true,
};

const dso = (over: Partial<DSO>): DSO =>
  ({
    id: 'NGC7000',
    ra: 314,
    dec: 44,
    type: 'EN',
    majAxis: 120,
    minAxis: 100,
    pa: 0,
    mag: 4,
    displayName: "Nébuleuse de l'Amérique du Nord",
    catalogs: ['NGC7000'],
    emissionLines: null,
    constellation: 'CYG',
    rating: 5,
    difficulty: 1,
    containerId: null,
    priority: 0,
    ...over,
  }) as DSO;

const suggestion = (d: DSO, maxAltDeg: number, hour: number, outside?: string[]) => ({
  dso: d,
  maxAltDeg,
  bestTimeUtc: new Date(2026, 5, 12, hour, 38),
  score: 1,
  fovFitScore: 1,
  altScore: 1,
  brightnessScore: 1,
  ...(outside ? { outside } : {}),
});

function ok(
  suggestions: ReturnType<typeof suggestion>[],
  outside: ReturnType<typeof suggestion>[] = [],
) {
  return {
    kind: 'ok',
    suggestions,
    outside,
    altRange: { minAltDeg: 20, maxAltDeg: 80 },
    preset: {},
    location: {},
    dateNight: new Date(),
    dateStr: '',
  };
}

// Two objects outside the criteria: M8 too low, IC1805 too big and already photographed.
const outsideTargets = () => [
  suggestion(
    dso({
      id: 'M8',
      displayName: 'Nébuleuse de la Lagune',
      catalogs: ['M8'],
      constellation: 'SGR',
    }),
    19.2,
    21,
    ['too-low'],
  ),
  suggestion(
    dso({
      id: 'IC1805',
      displayName: 'Nébuleuse du Cœur',
      catalogs: ['IC1805'],
      constellation: 'CAS',
    }),
    74,
    1,
    ['too-big', 'photographed'],
  ),
];

function app() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/plans/:id/targets', component: { template: '<div />' } },
      { path: '/:p(.*)*', component: { template: '<div />' } },
    ],
  });
  return { router, global: { stubs: ionicStubs, plugins: [router, createPinia()] } };
}

/** Lets the page's own paint-yielding timer run after the promises. */
const settle = async () => {
  await flushPromises();
  await new Promise((r) => setTimeout(r, 10));
  await flushPromises();
};

const mounted: { unmount: () => void }[] = [];
const show = (...a: Parameters<typeof mount>) => {
  const w = mount(...a);
  mounted.push(w);
  return w;
};

const prefsOf = () => JSON.parse(storage().get('targets-prefs-v3')!);

beforeEach(() => {
  mounted.splice(0).forEach((w) => w.unmount());
  localStorage.setItem('lang', 'fr');
  configureStorage(createMemoryStore());
  storage().set(
    'targets-prefs-v3',
    JSON.stringify({
      setupId: 's1',
      observatoryId: 'obs-1',
      lat: 48.58,
      lon: 7.75,
      lastDateISO: null,
      enabledTypes: ['EN'],
    }),
  );
  reloadTargetsPrefs();
  setActivePinia(createPinia());
  configureGearCatalogLoader(async (type) => [...GEAR[type]] as object[]);
  vi.clearAllMocks();
  backend.gear.listSetups.mockResolvedValue(setups);
  backend.photos.listWithSizes.mockResolvedValue([]);
  backend.skyRegions.list.mockResolvedValue(regions);
  backend.skyRegions.remove.mockResolvedValue(undefined);
  backend.horizon.getProfile.mockResolvedValue(null);
  backend.plans.list.mockResolvedValue([PLAN]);
  backend.observatories.list.mockResolvedValue(observatories);
  search.mockResolvedValue(
    ok([
      suggestion(dso({}), 86, 21),
      suggestion(
        dso({
          id: 'M27',
          displayName: "Nébuleuse de l'Haltère",
          catalogs: ['M27'],
          type: 'PN',
          constellation: 'VUL',
          mag: 7.4,
          rating: 4,
        }),
        64,
        20,
      ),
    ]),
  );
  setBackend(backend as never);
});

describe('the Cibles page', () => {
  it('shows the board row for each target and the context fields', async () => {
    const w = show(TargetsPage, { global: app().global });
    await settle();
    const rows = w.findAll('.mob-row--roomy');
    expect(rows).toHaveLength(2);
    expect(rows[0].text()).toContain("Nébuleuse de l'Amérique du Nord");
    expect(rows[0].text()).toContain('NGC7000');
    expect(rows[0].text()).toContain('Nébuleuse en émission');
    expect(rows[0].text()).toContain('CYG');
    expect(rows[0].find('.mob-target-head .mob-rating').text()).toBe('★★★★★');
    // The figures, label over value: the highest point with its altitude, magnitude, size, score and field fit.
    expect(rows[0].findAll('.mob-fact-label').map((l) => l.text())).toEqual([
      'Au plus haut',
      'Mag',
      'Taille',
      'Score',
      'Champ',
    ]);
    expect(rows[0].findAll('.mob-fact-value').map((v) => v.text())).toEqual([
      '21:38 (86°)',
      '4.0',
      '2.0°',
      '100 %',
      '100 %',
    ]);
    expect(rows[1].find('.mob-target-head .mob-rating').text()).toBe('★★★★☆');
    // One row under the search field: the setup, and the number of types alone.
    const fields = w.findAll('.mob-context > button');
    expect(fields.map((b) => b.text())).toEqual(['Équipement 1', '1 types']);
    expect(fields[1].attributes('aria-label')).toBe("Types d'objets : 1 types");
    // Beside the search field: the shuffle, and the search settings (which hold the filters too).
    expect(w.findAll('.mob-topbar button').map((b) => b.attributes('aria-label'))).toEqual([
      'Cibles aléatoires',
      'Paramètres de recherche',
    ]);
  });

  it('opens the search settings from their button, and searches again when they close', async () => {
    const w = show(TargetsPage, { global: app().global });
    await settle();
    const settings = w.findComponent(SearchSettingsSheet);
    expect(settings.props('open')).toBe(false);
    await w.find('button[aria-label="Paramètres de recherche"]').trigger('click');
    expect(settings.props('open')).toBe(true);
    updateTargetsPrefs({ minAltDeg: 40, enabledRatings: [5] });
    settings.vm.$emit('update:open', false);
    await settle();
    expect(search).toHaveBeenCalledTimes(2);
    expect(search.mock.calls[1][0].prefs).toMatchObject({ minAltDeg: 40, enabledRatings: [5] });
  });

  it('does not search again when the search settings close unchanged', async () => {
    const w = show(TargetsPage, { global: app().global });
    await settle();
    w.findComponent(SearchSettingsSheet).vm.$emit('update:open', false);
    await settle();
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('with photographed objects left out, searches again only when they have changed', async () => {
    updateTargetsPrefs({ excludePhotographed: true });
    backend.photos.listWithSizes.mockResolvedValue([{ id: 'p', dsoIds: ['M31'] }]);
    const w = show(TargetsPage, { global: app().global });
    await settle();
    const settings = w.findComponent(SearchSettingsSheet);
    settings.vm.$emit('update:open', false);
    await settle();
    expect(search).toHaveBeenCalledTimes(1);
    backend.photos.listWithSizes.mockResolvedValue([{ id: 'p', dsoIds: ['M31', 'M42'] }]);
    settings.vm.$emit('update:open', false);
    await settle();
    expect(search).toHaveBeenCalledTimes(2);
    expect(search.mock.calls[1][0].photographedIds).toEqual(new Set(['M31', 'M42']));
  });

  it('searches with the stored preferences, the setups and the gear', async () => {
    show(TargetsPage, { global: app().global });
    await settle();
    expect(search).toHaveBeenCalledTimes(1);
    const input = search.mock.calls[0][0];
    expect(input.prefs).toMatchObject({ setupId: 's1', lat: 48.58, enabledTypes: ['EN'] });
    expect(input.gear.setups).toEqual(setups);
    expect(input.gear.telescopes).toHaveLength(1);
    expect(input.photographedIds).toBeNull();
  });

  it('reads the photos only when the filter that excludes photographed objects is on', async () => {
    storage().set(
      'targets-prefs-v3',
      JSON.stringify({
        setupId: 's1',
        lat: 1,
        lon: 1,
        lastDateISO: null,
        excludePhotographed: true,
      }),
    );
    backend.photos.listWithSizes.mockResolvedValue([{ id: 'p', dsoIds: ['M31'] }]);
    show(TargetsPage, { global: app().global });
    await settle();
    expect(backend.photos.listWithSizes).toHaveBeenCalled();
    expect(search.mock.calls[0][0].photographedIds).toEqual(new Set(['M31']));
  });

  it('picks the first setup when none is chosen', async () => {
    storage().set(
      'targets-prefs-v3',
      JSON.stringify({ setupId: null, lat: 48.58, lon: 7.75, lastDateISO: null }),
    );
    show(TargetsPage, { global: app().global });
    await settle();
    expect(prefsOf().setupId).toBe('s1');
  });

  it('lists the setups from the first field and searches again with the chosen one', async () => {
    backend.gear.listSetups.mockResolvedValue([
      ...setups,
      { id: 's2', name: 'Lunette 72', telescopeId: 't1', cameraId: 'c1', accessoryId: null },
    ]);
    const w = show(TargetsPage, { global: app().global });
    await settle();
    await w.find('button[aria-label^="Équipement"]').trigger('click');
    const sheet = w
      .findAllComponents(PhoneRadioSheet as Component)
      .find((c) => (c.props() as { title: string }).title === 'Setup')!;
    const props = sheet.props() as { open: boolean; options: { label: string }[] };
    expect(props.open).toBe(true);
    expect(props.options.map((o) => o.label)).toEqual(['Équipement 1', 'Lunette 72']);
    sheet.vm.$emit('update:value', 's2');
    sheet.vm.$emit('update:open', false);
    await settle();
    expect(prefsOf().setupId).toBe('s2');
    expect(search).toHaveBeenCalledTimes(2);
    expect(search.mock.calls[1][0].prefs.setupId).toBe('s2');
    expect(w.find('button[aria-label^="Équipement"]').text()).toContain('Lunette 72');
  });

  it('searches for the night stored by the search settings, and for today when none is', async () => {
    const w = show(TargetsPage, { global: app().global });
    await settle();
    const today = search.mock.calls[0][0].dateStr;
    expect(today).toMatch(/^\d{4}-\d\d-\d\d$/);
    updateTargetsPrefs({ lastDateISO: '2031-03-09' });
    w.findComponent(SearchSettingsSheet).vm.$emit('update:open', false);
    await settle();
    expect(search.mock.calls[1][0].dateStr).toBe('2031-03-09');
  });

  it('sorts again from what the search found, so a sort chosen twice gives the same order', async () => {
    const w = show(TargetsPage, { global: app().global });
    await settle();
    const names = () => w.findAll('.mob-row--roomy .mob-row-title').map((r) => r.text());
    const filters = w.findComponent(SearchSettingsSheet);
    // The two test targets have the ratings 5 and 4: by interest the first one leads, by name the second (M27).
    const byRating = names();
    updateTargetsPrefs({ sortBy: 'name' });
    filters.vm.$emit('update:open', false);
    await settle();
    expect(names()).toEqual([...byRating].reverse());
    updateTargetsPrefs({ sortBy: 'rating' });
    filters.vm.$emit('update:open', false);
    await settle();
    expect(names()).toEqual(byRating);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('filters the rows by the typed text', async () => {
    const w = show(TargetsPage, { global: app().global });
    await settle();
    await w.find('input[type="search"]').setValue('m27');
    expect(w.findAll('.mob-row--roomy')).toHaveLength(1);
    expect(w.findAll('.mob-row--roomy')[0].text()).toContain('M27');
  });

  it('follows the main designation with the one searched when it is another', async () => {
    search.mockResolvedValue(
      ok([
        suggestion(
          dso({ id: 'M31', catalogs: ['M31', 'NGC224'], displayName: 'Andromède' }),
          80,
          23,
        ),
      ]),
    );
    const w = show(TargetsPage, { global: app().global });
    await settle();
    const designation = () => w.find('.mob-row--roomy .mob-meta > span').text();
    expect(designation()).toBe('M31');
    await w.find('input[type="search"]').setValue('ngc 224');
    expect(designation()).toBe('M31 · NGC224');
  });

  it('asks the search for the objects outside the criteria', async () => {
    show(TargetsPage, { global: app().global });
    await settle();
    expect(search.mock.calls[0][0]).toMatchObject({ includeOutside: true });
  });

  it('lists the objects outside the criteria after the targets, under their title, dimmed with their warnings', async () => {
    search.mockResolvedValue(ok([suggestion(dso({}), 86, 21)], outsideTargets()));
    const w = show(TargetsPage, { global: app().global });
    await settle();
    const lists = w.findAll('.mob-cols2');
    expect(lists).toHaveLength(2);
    expect(lists[0].findAll('.mob-row--roomy')).toHaveLength(1);
    expect(lists[0].find('.mob-target--outside').exists()).toBe(false);
    expect(lists[0].find('.mob-badge--warn').exists()).toBe(false);
    expect(w.find('.mob-page-fill .mob-section-header').text()).toBe('Hors de vos critères (2)');
    const outside = lists[1].findAll('.mob-row--roomy');
    expect(outside.map((r) => r.classes('mob-target--outside'))).toEqual([true, true]);
    expect(outside[0].findAll('.mob-badge--warn').map((b) => b.text())).toEqual([
      'Trop basse · 19° < 20°',
    ]);
    expect(outside[1].findAll('.mob-badge--warn').map((b) => b.text())).toEqual([
      'Trop grande pour le champ',
      'Déjà photographiée',
    ]);
  });

  it('puts the violet "Mosaïque" badge after the constellation of a target needing the mosaic mode', async () => {
    const m42 = { ...suggestion(dso({ id: 'M42', catalogs: ['M42'] }), 38, 23), needsMosaic: true };
    search.mockResolvedValue(ok([m42, suggestion(dso({}), 86, 21)]));
    const w = show(TargetsPage, { global: app().global });
    await settle();
    const rows = w.findAll('.mob-row--roomy');
    const badges = rows[0].findAll('.mob-meta .mob-badge');
    expect(badges.map((b) => b.text())).toEqual(['Nébuleuse en émission', 'CYG', 'Mosaïque']);
    expect(badges[2].classes('mob-badge--mosaic')).toBe(true);
    expect(rows[1].find('.mob-badge--mosaic').exists()).toBe(false);
  });

  it('says when the night has no full darkness, with the darkest hours searched', async () => {
    search.mockResolvedValue({
      ...ok([suggestion(dso({}), 86, 21)]),
      noAstroDarkness: { start: new Date(2026, 5, 12, 23, 40), end: new Date(2026, 5, 13, 1, 20) },
    });
    const w = show(TargetsPage, { global: app().global });
    await settle();
    expect(w.find('.mob-status-line').text()).toBe(
      'Pas de nuit noire : cibles calculées pour les heures les plus sombres (23:40–01:20)',
    );
  });

  it('has no darkness line on a night that gets dark', async () => {
    search.mockResolvedValue({ ...ok([suggestion(dso({}), 86, 21)]), noAstroDarkness: null });
    const w = show(TargetsPage, { global: app().global });
    await settle();
    expect(w.find('.mob-status-line').exists()).toBe(false);
  });

  it('has no title for the objects outside the criteria when there are none', async () => {
    const w = show(TargetsPage, { global: app().global });
    await settle();
    expect(w.find('.mob-page-fill .mob-section-header').exists()).toBe(false);
    expect(w.findAll('.mob-cols2')).toHaveLength(1);
  });

  it('lists the objects outside the criteria without the no-target message when only they match', async () => {
    search.mockResolvedValue(ok([suggestion(dso({}), 86, 21)], outsideTargets()));
    const w = show(TargetsPage, { global: app().global });
    await settle();
    // Typing an object that is only outside the criteria: the full-height message would push it below the screen.
    await w.find('input[type="search"]').setValue('IC1805');
    expect(w.find('.mob-page-fill .mob-empty').exists()).toBe(false);
    expect(w.findAll('.mob-page-fill .mob-cols2')).toHaveLength(1);
    expect(w.find('.mob-page-fill .mob-section-header').text()).toBe('Hors de vos critères (1)');
    expect(w.findAll('.mob-target--outside')).toHaveLength(1);
  });

  it('says no target matches when neither list has a match', async () => {
    search.mockResolvedValue(ok([suggestion(dso({}), 86, 21)], outsideTargets()));
    const w = show(TargetsPage, { global: app().global });
    await settle();
    await w.find('input[type="search"]').setValue('zzz');
    expect(w.find('.mob-page-fill .mob-empty').text()).toContain('Aucune cible trouvée');
    expect(w.find('.mob-page-fill .mob-section-header').exists()).toBe(false);
  });

  it('filters the objects outside the criteria by the typed text too, and opens one on a tap', async () => {
    search.mockResolvedValue(ok([suggestion(dso({}), 86, 21)], outsideTargets()));
    const { global, router } = app();
    const w = show(TargetsPage, { global });
    await settle();
    await w.find('input[type="search"]').setValue('lagune');
    expect(w.find('.mob-page-fill .mob-section-header').text()).toBe('Hors de vos critères (1)');
    const rows = w.findAll('.mob-target--outside');
    expect(rows).toHaveLength(1);
    await rows[0].trigger('click');
    await settle();
    expect(router.currentRoute.value.path).toBe('/targets/M8');
  });

  it("opens a target's page on a tap", async () => {
    const { global, router } = app();
    const w = show(TargetsPage, { global });
    await settle();
    await w.find('input[type="search"]').setValue('m27');
    await w.find('.mob-row--roomy').trigger('click');
    await settle();
    expect(router.currentRoute.value.path).toBe('/targets/M27');
  });

  it('shows the no-setup board with its button leading to the setups', async () => {
    backend.gear.listSetups.mockResolvedValue([]);
    search.mockResolvedValue({ kind: 'empty', reason: 'no-setup' });
    const { global, router } = app();
    const w = show(TargetsPage, { global });
    await settle();
    expect(w.text()).toContain('Aucun setup configuré.');
    await w.find('.mob-empty button').trigger('click');
    await settle();
    expect(router.currentRoute.value.path).toBe('/settings/setups');
  });

  it('offers "Ajouter un setup" first in the setup sheet, also with no setup, leading to a new setup', async () => {
    backend.gear.listSetups.mockResolvedValue([]);
    search.mockResolvedValue({ kind: 'empty', reason: 'no-setup' });
    const { global, router } = app();
    const w = show(TargetsPage, { global });
    await settle();
    await w.find('button[aria-label^="Équipement"]').trigger('click');
    const sheet = w
      .findAllComponents(PhoneRadioSheet as Component)
      .find((c) => (c.props() as { title: string }).title === 'Setup')!;
    expect((sheet.props() as { open: boolean }).open).toBe(true);
    const add = sheet.findAll('.mob-row').find((r) => r.text() === 'Ajouter un setup')!;
    await add.trigger('click');
    await settle();
    expect((sheet.props() as { open: boolean }).open).toBe(false);
    expect(router.currentRoute.value.path).toBe('/settings/setups/new');
  });

  it('asks for the observing location when none is set, with its button leading to it', async () => {
    search.mockResolvedValue({ kind: 'empty', reason: 'no-location' });
    const { global, router } = app();
    const w = show(TargetsPage, { global });
    await settle();
    expect(w.text()).toContain('Aucun observatoire choisi');
    expect(w.text()).toContain('Choisir un observatoire');
    expect(w.text()).not.toContain('Aucune cible trouvée');
    await w.find('.mob-empty button').trigger('click');
    await settle();
    expect(router.currentRoute.value.path).toBe('/settings/observatories');
  });

  it('opens the editor of a new observatory for the search when there is none yet', async () => {
    backend.observatories.list.mockResolvedValue([]);
    search.mockResolvedValue({ kind: 'empty', reason: 'no-location' });
    const { global, router } = app();
    const w = show(TargetsPage, { global });
    await settle();
    await w.find('.mob-empty button').trigger('click');
    await settle();
    expect(router.currentRoute.value.fullPath).toBe('/settings/observatories/new?targets=1');
  });

  it('says when the observation window is outside the night, with a button to the search settings', async () => {
    search.mockResolvedValue({ kind: 'empty', reason: 'no-window-overlap' });
    const w = show(TargetsPage, { global: app().global });
    await settle();
    expect(w.text()).toContain('Pas de ciel noir pendant la fenêtre horaire sélectionnée.');
    await w.find('.mob-empty button').trigger('click');
    await settle();
    expect(w.findComponent(SearchSettingsSheet).props('open')).toBe(true);
  });

  it('shows the no-result board when nothing matches', async () => {
    search.mockResolvedValue(ok([]));
    const w = show(TargetsPage, { global: app().global });
    await settle();
    expect(w.text()).toContain('Aucune cible trouvée pour ces paramètres.');
    expect(w.findAll('.mob-row--roomy')).toHaveLength(0);
  });

  it('shows the error toast when the search fails', async () => {
    search.mockRejectedValue(new Error('boom'));
    const w = show(TargetsPage, { global: app().global });
    await settle();
    expect(showError).toHaveBeenCalledWith(expect.objectContaining({ message: 'boom' }));
    expect(w.findAll('.mob-row--roomy')).toHaveLength(0);
  });

  it('shows the newest search when an older one ends after it', async () => {
    let endFirst!: (r: unknown) => void;
    search.mockReturnValueOnce(new Promise((r) => (endFirst = r)));
    search.mockResolvedValueOnce(ok([suggestion(dso({}), 86, 21)]));
    const w = show(TargetsPage, { global: app().global });
    await settle();
    // A sheet closes with other settings while the first search still runs.
    updateTargetsPrefs({ minAltDeg: 40 });
    w.findComponent(SearchSettingsSheet).vm.$emit('update:open', false);
    await settle();
    expect(search).toHaveBeenCalledTimes(2);
    endFirst(ok([suggestion(dso({ id: 'M27', catalogs: ['M27'], displayName: '' }), 64, 20)]));
    await settle();
    const titles = w.findAll('.mob-row--roomy .mob-row-title').map((r) => r.text());
    expect(titles).toEqual(["Nébuleuse de l'Amérique du Nord"]);
    // The settings are unchanged since the newest search: closing a sheet again does not search.
    w.findComponent(SearchSettingsSheet).vm.$emit('update:open', false);
    await settle();
    expect(search).toHaveBeenCalledTimes(2);
  });

  it('keeps the rows built in chunks as the list is scrolled', async () => {
    search.mockResolvedValue(
      ok(
        Array.from({ length: 40 }, (_, i) =>
          suggestion(dso({ id: `M${i}`, catalogs: [`M${i}`] }), 50, 22),
        ),
      ),
    );
    const w = show(TargetsPage, { global: app().global });
    await settle();
    expect(w.findAll('.mob-row--roomy')).toHaveLength(15);
  });
});

describe('the shuffle of the Cibles page ("Cibles, au hasard")', () => {
  // Found in this order: two five-star targets, then a four-star one.
  const three = () =>
    ok([
      suggestion(dso({ id: 'A', catalogs: ['A'], displayName: 'Alpha', rating: 5 }), 80, 21),
      suggestion(dso({ id: 'B', catalogs: ['B'], displayName: 'Bêta', rating: 5 }), 70, 22),
      suggestion(dso({ id: 'C', catalogs: ['C'], displayName: 'Gamma', rating: 4 }), 60, 23),
    ]);
  const names = (w: ReturnType<typeof show>) =>
    w.findAll('.mob-row--roomy .mob-row-title').map((r) => r.text());
  const shuffleButton = (w: ReturnType<typeof show>) =>
    w.find('button[aria-label="Cibles aléatoires"]');

  beforeEach(() => search.mockResolvedValue(three()));

  it('mixes the targets that tie on the sort, keeps the sort, and says so', async () => {
    const w = show(TargetsPage, { global: app().global });
    await settle();
    expect(names(w)).toEqual(['Alpha', 'Bêta', 'Gamma']);
    await shuffleButton(w).trigger('click');
    // Reversed to C, B, A, then sorted by rating: the five-star ones swap, the four-star one stays last.
    expect(names(w)).toEqual(['Bêta', 'Alpha', 'Gamma']);
    expect(showNotice).toHaveBeenCalledWith(
      'Cibles correspondant aux critères, présentées au hasard',
    );
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('shuffles again on each tap, with no selected state', async () => {
    const w = show(TargetsPage, { global: app().global });
    await settle();
    await shuffleButton(w).trigger('click');
    await shuffleButton(w).trigger('click');
    expect(shuffleArray).toHaveBeenCalledTimes(2);
    // Each shuffle starts from what the search found, not from the last shuffle.
    expect((shuffleArray.mock.calls[1][0] as { dso: DSO }[]).map((s) => s.dso.id)).toEqual([
      'A',
      'B',
      'C',
    ]);
    expect(showNotice).toHaveBeenCalledTimes(2);
    expect(shuffleButton(w).attributes('aria-pressed')).not.toBe('true');
  });

  it('keeps the shuffle when only the sort changes', async () => {
    const w = show(TargetsPage, { global: app().global });
    await settle();
    await shuffleButton(w).trigger('click');
    const settings = w.findComponent(SearchSettingsSheet);
    updateTargetsPrefs({ sortBy: 'name' });
    settings.vm.$emit('update:open', false);
    await settle();
    updateTargetsPrefs({ sortBy: 'rating' });
    settings.vm.$emit('update:open', false);
    await settle();
    expect(names(w)).toEqual(['Bêta', 'Alpha', 'Gamma']);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('lists in the sort order again after a new search', async () => {
    const w = show(TargetsPage, { global: app().global });
    await settle();
    await shuffleButton(w).trigger('click');
    updateTargetsPrefs({ minAltDeg: 40 });
    w.findComponent(SearchSettingsSheet).vm.$emit('update:open', false);
    await settle();
    expect(search).toHaveBeenCalledTimes(2);
    expect(names(w)).toEqual(['Alpha', 'Bêta', 'Gamma']);
  });

  it('keeps the shuffle when the same settings are searched again for the photos', async () => {
    updateTargetsPrefs({ excludePhotographed: true });
    backend.photos.listWithSizes.mockResolvedValue([]);
    const w = show(TargetsPage, { global: app().global });
    await settle();
    await shuffleButton(w).trigger('click');
    backend.photos.listWithSizes.mockResolvedValue([{ id: 'p', dsoIds: ['M31'] }]);
    w.findComponent(SearchSettingsSheet).vm.$emit('update:open', false);
    await settle();
    expect(search).toHaveBeenCalledTimes(2);
    expect(names(w)).toEqual(['Bêta', 'Alpha', 'Gamma']);
  });

  it('cannot be used while the list is empty', async () => {
    search.mockResolvedValue(ok([]));
    const w = show(TargetsPage, { global: app().global });
    await settle();
    expect(shuffleButton(w).attributes('disabled')).toBeDefined();
  });

  it('cannot be used while the typed text matches no target', async () => {
    const w = show(TargetsPage, { global: app().global });
    await settle();
    expect(shuffleButton(w).attributes('disabled')).toBeUndefined();
    await w.find('input[type="search"]').setValue('zzzz');
    expect(shuffleButton(w).attributes('disabled')).toBeDefined();
  });
});

describe('the Cibles list of a plan ("Plan, ajouter une cible")', () => {
  /** The page as the phone is held: portrait unless told otherwise. */
  async function showForPlan(landscape = false) {
    backend.gear.listSetups.mockResolvedValue([...setups, setup2]);
    const made = app();
    await made.router.push('/plans/p1/targets');
    const media = vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: landscape,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as never);
    const w = show(TargetsPage, { global: made.global });
    media.mockRestore();
    await settle();
    return { w, router: made.router };
  }

  it("has a title bar with the plan's name and its back arrow over the search", async () => {
    const { w } = await showForPlan();
    const bars = w.findAll('.mob-topbar');
    expect(bars).toHaveLength(2);
    expect(bars[0].find('.mob-topbar-title').text()).toBe('Nuit du 2026-10-03');
    expect(bars[0].find('.mob-back-btn').exists()).toBe(true);
    expect(bars[1].find('input[type="search"]').exists()).toBe(true);
  });

  it('puts the back arrow, the name and the search in one bar in landscape', async () => {
    const { w } = await showForPlan(true);
    const bars = w.findAll('.mob-topbar');
    expect(bars).toHaveLength(1);
    expect(bars[0].find('.mob-back-btn').exists()).toBe(true);
    expect(bars[0].find('.mob-topbar-title').text()).toBe('Nuit du 2026-10-03');
    expect(bars[0].find('input[type="search"]').exists()).toBe(true);
  });

  it("searches for the plan's night, place and setup, leaving the Cibles settings as they are", async () => {
    await showForPlan();
    expect(search).toHaveBeenCalledTimes(1);
    const input = search.mock.calls[0][0];
    expect(input.dateStr).toBe('2026-10-03');
    expect(input.prefs).toMatchObject({
      setupId: 's2',
      lat: 43.6,
      lon: 1.44,
      enabledTypes: ['EN'],
    });
    expect(prefsOf()).toMatchObject({ setupId: 's1', lat: 48.58, lon: 7.75, lastDateISO: null });
  });

  it("shows the plan's setup as text, with no field to change it", async () => {
    const { w } = await showForPlan();
    expect(w.find('button[aria-label^="Équipement"]').exists()).toBe(false);
    expect(w.find('.mob-context-setup').text()).toBe('Lunette 72');
    expect(w.findAll('.mob-context > button').map((b) => b.text())).toEqual(['1 types']);
  });

  it("opens a target's page for the plan on a tap", async () => {
    const { w, router } = await showForPlan();
    await w.find('input[type="search"]').setValue('m27');
    await w.find('.mob-row--roomy').trigger('click');
    await settle();
    expect(router.currentRoute.value.path).toBe('/plans/p1/targets/M27');
  });

  it('leaves the night and the place out of its search settings', async () => {
    const { w } = await showForPlan();
    expect(w.findComponent(SearchSettingsSheet).props('planMode')).toBe(true);
  });
});

describe('the types sheet', () => {
  it('ticks the stored types and stores a change at once', async () => {
    const w = show(TypesSheet, { props: { open: true }, global: app().global });
    await settle();
    const boxes = w.findAll('[role="checkbox"]');
    expect(boxes).toHaveLength(16);
    expect(boxes[0].text()).toContain('Tous');
    expect(boxes[0].attributes('aria-checked')).toBe('false');
    const en = boxes.find((b) => b.text().includes('Nébuleuses en émission'))!;
    expect(en.attributes('aria-checked')).toBe('true');
    const pn = boxes.find((b) => b.text().includes('Nébuleuses planétaires'))!;
    await pn.trigger('click');
    expect(prefsOf().enabledTypes).toEqual(['EN', 'PN']);
    await en.trigger('click');
    expect(prefsOf().enabledTypes).toEqual(['PN']);
  });

  it('"Tous" ticks every type and "Réinitialiser" ticks them again', async () => {
    const w = show(TypesSheet, { props: { open: true }, global: app().global });
    await settle();
    await w.findAll('[role="checkbox"]')[0].trigger('click');
    expect(prefsOf().enabledTypes).toHaveLength(15);
    await w.findAll('[role="checkbox"]')[0].trigger('click');
    expect(prefsOf().enabledTypes).toEqual([]);
    const reset = w.findAll('button').find((b) => b.text() === 'Réinitialiser')!;
    await reset.trigger('click');
    expect(prefsOf().enabledTypes).toHaveLength(15);
  });

  it('closes on "Appliquer"', async () => {
    const w = show(TypesSheet, { props: { open: true }, global: app().global });
    await settle();
    await w
      .findAll('button')
      .find((b) => b.text() === 'Appliquer')!
      .trigger('click');
    expect(w.emitted('update:open')?.[0]).toEqual([false]);
  });
});

describe('the search settings sheet', () => {
  const mountSheet = () => {
    const made = app();
    const w = show(SearchSettingsSheet, { props: { open: true }, global: made.global });
    return { w, router: made.router };
  };

  it('shows every control of the board, in its order, without the "Options" title', async () => {
    const { w } = mountSheet();
    await settle();
    const text = w.text();
    const labels = [
      'Paramètres de recherche',
      'Trier par',
      'Intérêt photo',
      'Nuit',
      'Ce soir',
      'Observatoire',
      'Jardin',
      'Ciel observable',
      'Directions',
      'Région',
      'Nord',
      'Ouest',
      'Altitude',
      'Min',
      'Max',
      "Fenêtre d'observation",
      'Filtres',
      'Intérêt DSO',
      'Difficulté',
      'Catalogues',
      '10 / 10',
      'Constellations',
      '3 / 3',
      'Exclure les objets trop grands pour le champ',
      'Exclure les objets déjà photographiés',
      "Respecter l'horizon",
      'Réinitialiser',
      'Appliquer',
    ];
    const places = labels.map((label) => text.indexOf(label));
    expect(places.every((at) => at >= 0)).toBe(true);
    expect([...places].sort((a, b) => a - b)).toEqual(places);
    expect(text).toContain('20°');
    expect(text).toContain('80°');
    expect(w.findAll('.mob-section-header').map((h) => h.text())).toEqual([
      'Ciel',
      "Fenêtre d'observation",
      'Filtres',
    ]);
  });

  it("leaves out the night and the place for a plan's list: they are the plan's", async () => {
    const made = app();
    const w = show(SearchSettingsSheet, {
      props: { open: true, planMode: true },
      global: made.global,
    });
    await settle();
    expect(w.text()).not.toContain('Ce soir');
    expect(w.text()).not.toContain('48.58, 7.75');
    expect(w.text()).toContain('Trier par');
    expect(w.text()).toContain('Ciel observable');
  });

  it('has an "i" for the three switches and none for the sky directions', async () => {
    const { w } = mountSheet();
    await settle();
    const infos = w
      .findAll('button')
      .map((b) => b.attributes('aria-label') ?? '')
      .filter((label) => label.startsWith('Informations'));
    expect(infos).toEqual([
      'Informations : Exclure les objets trop grands pour le champ',
      'Informations : Exclure les objets déjà photographiés',
      "Informations : Respecter l'horizon",
    ]);
    await w
      .findAll('button')
      .find((b) => b.attributes('aria-label') === "Informations : Respecter l'horizon")!
      .trigger('click');
    expect(showInfo).toHaveBeenCalledWith(
      "Respecter l'horizon",
      'Exclure les cibles cachées par le relief à leur culmination',
      // No build here writes the title's key (scripts/vue-piece-keys.mjs).
      undefined,
    );
  });

  it('stores the night chosen in the calendar sheet and shows it', async () => {
    const { w } = mountSheet();
    await settle();
    const night = w.findComponent(PhoneDateSheet);
    await w.find('button[aria-label^="Nuit"]').trigger('click');
    expect(night.props('open')).toBe(true);
    night.vm.$emit('pick', '2031-03-09');
    await settle();
    expect(prefsOf().lastDateISO).toBe('2031-03-09');
    const field = w.find('button[aria-label^="Nuit"]');
    expect(field.text()).not.toContain('Ce soir');
    expect(field.text()).toContain('2031');
  });

  it('searches from the observatory chosen in the "Observatoire" field, at its position', async () => {
    const { w } = mountSheet();
    await settle();
    await w.find('button[aria-label^="Observatoire"]').trigger('click');
    const list = w
      .findAllComponents(PhoneRadioSheet as Component)
      .find((s) => (s.props() as { title: string }).title === 'Observatoire')!;
    const props = list.props() as { open: boolean; options: { label: string }[] };
    expect(props.open).toBe(true);
    expect(props.options.map((o) => o.label)).toEqual(['Jardin', 'Col du Donon']);
    list.vm.$emit('update:value', 'obs-2');
    await settle();
    expect(prefsOf()).toMatchObject({ observatoryId: 'obs-2', lat: 48.51, lon: 7.17 });
    expect(w.find('button[aria-label^="Observatoire"]').text()).toContain('Col du Donon');
  });

  it("uses the observatory's own sky on its side of the switch, greyed out without an observatory", async () => {
    storage().set(
      'targets-prefs-v3',
      JSON.stringify({
        setupId: 's1',
        observatoryId: 'obs-2',
        lat: 48.51,
        lon: 7.17,
        lastDateISO: null,
      }),
    );
    reloadTargetsPrefs();
    const { w } = mountSheet();
    await settle();
    await skySwitch(w, 'Observatoire').trigger('click');
    expect(prefsOf().skyAreaMode).toBe('observatory');
    expect(w.find('.mob-helper').text().replace(/\s+/g, ' ')).toBe(
      'Le ciel observable de Col du Donon : région Ciel du nord',
    );
    expect(w.find('button[aria-label="Ouest"]').exists()).toBe(false);

    storage().set(
      'targets-prefs-v3',
      JSON.stringify({ setupId: 's1', lat: 1, lon: 1, lastDateISO: null }),
    );
    reloadTargetsPrefs();
    const none = mountSheet().w;
    await settle();
    expect(skySwitch(none, 'Observatoire').attributes('disabled')).toBeDefined();
  });

  it('stores a direction at once', async () => {
    const { w } = mountSheet();
    await settle();
    await w.find('button[aria-label="Ouest"]').trigger('click');
    expect(prefsOf().horizonDirs).toEqual(['N', 'S', 'E']);
  });

  const skySwitch = (w: ReturnType<typeof mountSheet>['w'], label: string) =>
    w
      .find('[role="radiogroup"][aria-label="Ciel observable"]')
      .findAll('[role="radio"]')
      .find((b) => b.text() === label)!;

  it('shows the directions by default, and the region field only on the Région side', async () => {
    storage().set(
      'targets-prefs-v3',
      JSON.stringify({
        setupId: 's1',
        lat: 1,
        lon: 1,
        lastDateISO: null,
        skyRegionId: 'r1',
        skyAreaMode: 'directions',
      }),
    );
    reloadTargetsPrefs();
    const { w } = mountSheet();
    await settle();
    expect(skySwitch(w, 'Directions').attributes('aria-checked')).toBe('true');
    expect(w.find('button[aria-label="Nord"]').exists()).toBe(true);
    expect(w.find('button[aria-label^="Région du ciel"]').exists()).toBe(false);
    await skySwitch(w, 'Région').trigger('click');
    await settle();
    expect(prefsOf()).toMatchObject({ skyAreaMode: 'region', skyRegionId: 'r1' });
    expect(w.find('button[aria-label="Nord"]').exists()).toBe(false);
    // A region is chosen already: the switch only changes the side, it does not leave for the regions page.
    expect(w.find('button[aria-label^="Région du ciel"]').exists()).toBe(true);
    expect(w.emitted('update:open')).toBeUndefined();
    await skySwitch(w, 'Directions').trigger('click');
    await settle();
    expect(prefsOf().skyAreaMode).toBe('directions');
    expect(w.find('button[aria-label="Nord"]').exists()).toBe(true);
  });

  it('opens the regions at once when Région is chosen with no region', async () => {
    const { w, router } = mountSheet();
    await settle();
    await skySwitch(w, 'Région').trigger('click');
    await settle();
    expect(prefsOf().skyAreaMode).toBe('region');
    expect(router.currentRoute.value.path).toBe('/targets/regions');
    expect(w.emitted('update:open')?.at(-1)).toEqual([false]);
  });

  it('opens an older record that names a region on the Région side', async () => {
    storage().set(
      'targets-prefs-v3',
      JSON.stringify({
        setupId: 's1',
        lat: 1,
        lon: 1,
        lastDateISO: null,
        skyRegionId: 'r1',
        horizonDirs: ['N'],
      }),
    );
    reloadTargetsPrefs();
    const { w } = mountSheet();
    await settle();
    expect(skySwitch(w, 'Région').attributes('aria-checked')).toBe('true');
  });

  it("stores the two times of the observation window chosen in the phone's time picker", async () => {
    const { w } = mountSheet();
    await settle();
    const [from, to] = w.findAllComponents(PhoneNativePicker);
    expect([from.props('type'), to.props('type')]).toEqual(['time', 'time']);
    from.vm.$emit('pick', '22:00');
    to.vm.$emit('pick', '02:00');
    await settle();
    expect(prefsOf()).toMatchObject({ obsStartTime: '22:00', obsEndTime: '02:00' });
    // The picker's own "Effacer" empties a time, as the empty choice of the desktop's list does.
    from.vm.$emit('clear');
    await settle();
    expect(prefsOf().obsStartTime).toBeUndefined();
    expect(prefsOf().obsEndTime).toBe('02:00');
  });

  it('"Réinitialiser" puts the sky, the window, the filters and the switches back, and keeps the sort, the night and the place', async () => {
    storage().set(
      'targets-prefs-v3',
      JSON.stringify({
        setupId: 's1',
        lat: 48.58,
        lon: 7.75,
        lastDateISO: '2031-03-09',
        enabledTypes: ['EN'],
        horizonDirs: ['N'],
        minAltDeg: 30,
        obsStartTime: '22:00',
        respectHorizon: true,
        skyRegionId: 'r1',
        skyAreaMode: 'region',
        enabledRatings: [5],
        enabledDifficulties: [1],
        enabledCatalogs: ['M'],
        enabledConstellations: ['CYG'],
        sortBy: 'name',
      }),
    );
    reloadTargetsPrefs();
    const { w } = mountSheet();
    await settle();
    await w
      .findAll('button')
      .find((b) => b.text() === 'Réinitialiser')!
      .trigger('click');
    const stored = prefsOf();
    expect(stored).toMatchObject({
      setupId: 's1',
      lat: 48.58,
      lastDateISO: '2031-03-09',
      enabledTypes: ['EN'],
      sortBy: 'name',
    });
    for (const key of [
      'skyAreaMode',
      'horizonDirs',
      'minAltDeg',
      'obsStartTime',
      'respectHorizon',
      'skyRegionId',
      'enabledRatings',
      'enabledDifficulties',
      'enabledCatalogs',
      'enabledConstellations',
    ]) {
      expect(stored).not.toHaveProperty(key);
    }
  });

  it("offers the desktop's nine sorts and stores the chosen one", async () => {
    const { w } = mountSheet();
    await settle();
    const sortRow = () => w.findAll('.mob-row').find((r) => r.text().includes('Trier par'))!;
    expect(sortRow().text()).toContain('Intérêt photo');
    await sortRow().trigger('click');
    const list = w
      .findAllComponents(PhoneRadioSheet as Component)
      .find((s) => (s.props() as { title: string }).title === 'Trier par')!;
    const props = list.props() as { open: boolean; title: string; options: { label: string }[] };
    expect([props.open, props.title]).toEqual([true, 'Trier par']);
    expect(props.options.map((o) => o.label)).toEqual([
      'Intérêt photo',
      'Score global',
      'Altitude max.',
      'Heure au plus haut',
      'Luminosité',
      'Taille',
      'Remplissage du champ',
      'Nom',
      'Difficulté',
    ]);
    list.vm.$emit('update:value', 'fov-fit');
    await settle();
    expect(prefsOf().sortBy).toBe('fov-fit');
    expect(sortRow().text()).toContain('Remplissage du champ');
  });

  it('stores a rating and a difficulty at once', async () => {
    const { w } = mountSheet();
    await settle();
    await w.find('button[aria-label="Intérêt 1 sur 5"]').trigger('click');
    expect(prefsOf().enabledRatings).toEqual([2, 3, 4, 5]);
    await w.find('button[aria-label="Difficulté 5 sur 5"]').trigger('click');
    expect(prefsOf().enabledDifficulties).toEqual([1, 2, 3, 4]);
  });

  it('lists the catalogues by name from their field, stores a change at once and shows the count', async () => {
    const { w } = mountSheet();
    await settle();
    const field = () => w.find('button[aria-label^="Catalogues"]');
    expect(field().attributes('aria-label')).toBe('Catalogues : 10 sur 10');
    await field().trigger('click');
    const list = w.findAllComponents(SkyCheckSheet)[0];
    expect(list.props('open')).toBe(true);
    expect(list.props('title')).toBe('Catalogues');
    const labels = list.props('options').map((o) => o.label);
    expect(labels.slice(0, 4)).toEqual(['Messier', 'NGC', 'IC', 'Sharpless']);
    list.vm.$emit('update:selected', ['M', 'NGC']);
    await settle();
    expect(prefsOf().enabledCatalogs).toEqual(['M', 'NGC']);
    expect(field().text()).toContain('2 / 10');
    // Every catalogue ticked again is no filter at all.
    list.vm.$emit('update:selected', [...DSO_CATALOGS_ALL]);
    await settle();
    expect(prefsOf()).not.toHaveProperty('enabledCatalogs');
  });

  it('lists each constellation once, by name, from its field, and stores a change at once', async () => {
    const { w } = mountSheet();
    await settle();
    await w.find('button[aria-label^="Constellations"]').trigger('click');
    const list = w.findAllComponents(SkyCheckSheet)[1];
    expect(list.props('open')).toBe(true);
    expect(list.props('title')).toBe('Constellations');
    expect(list.props('options')).toEqual([
      { value: 'AQL', label: 'Aigle' },
      { value: 'AND', label: 'Andromède' },
      { value: 'CYG', label: 'Cygne' },
    ]);
    expect(list.props('selected')).toEqual(['AQL', 'AND', 'CYG']);
    list.vm.$emit('update:selected', ['CYG']);
    await settle();
    expect(prefsOf().enabledConstellations).toEqual(['CYG']);
    expect(w.find('button[aria-label^="Constellations"]').text()).toContain('1 / 3');
    list.vm.$emit('update:selected', []);
    await settle();
    expect(prefsOf().enabledConstellations).toEqual([]);
  });
});

describe('the regions page', () => {
  it('lists "Tout le ciel" and the saved regions, with the chosen one marked', async () => {
    storage().set(
      'targets-prefs-v3',
      JSON.stringify({ setupId: 's1', lat: 1, lon: 1, lastDateISO: null, skyRegionId: 'r1' }),
    );
    reloadTargetsPrefs();
    const w = show(RegionsPage, { global: app().global });
    await settle();
    const radios = w.findAll('[role="radio"]');
    expect(radios.map((r) => r.text())).toEqual([
      'Tout le ciel',
      'Vue depuis le jardin',
      'Ciel du nord',
    ]);
    expect(radios.map((r) => r.attributes('aria-checked'))).toEqual(['false', 'true', 'false']);
  });

  it('chooses a region at once, and "Tout le ciel" clears it', async () => {
    const w = show(RegionsPage, { global: app().global });
    await settle();
    await w.findAll('[role="radio"]')[2].trigger('click');
    expect(prefsOf()).toMatchObject({ skyRegionId: 'r2', skyAreaMode: 'region' });
    await w.findAll('[role="radio"]')[0].trigger('click');
    expect(prefsOf()).not.toHaveProperty('skyRegionId');
    expect(prefsOf().skyAreaMode).toBe('region');
  });

  it('opens the map to draw a region, or to show one, and comes back here when it ends', async () => {
    writeObserverLocation(48.58, 7.75);
    const { router, global } = app();
    const replace = vi.spyOn(router, 'replace');
    const w = show(RegionsPage, { global });
    await settle();
    await w.find('button[aria-label="Dessiner une nouvelle région"]').trigger('click');
    expect(skyRegionDraw.value).toEqual({ returnTo: '/targets/regions' });
    expect(replace).toHaveBeenCalledWith('/tabs/sky');
    skyRegionDraw.value = null;
    await w.find('button[aria-label="Voir la région « Vue depuis le jardin »"]').trigger('click');
    expect(skyRegionView.value).toEqual({ region: regions[0], returnTo: '/targets/regions' });
    skyRegionView.value = null;
  });

  it('says the location is missing instead of opening the map without one', async () => {
    writeObserverLocation(null, null);
    const { router, global } = app();
    const replace = vi.spyOn(router, 'replace');
    const w = show(RegionsPage, { global });
    await settle();
    await w.find('button[aria-label="Dessiner une nouvelle région"]').trigger('click');
    await w.find('button[aria-label="Voir la région « Vue depuis le jardin »"]').trigger('click');
    expect(skyRegionDraw.value).toBeNull();
    expect(skyRegionView.value).toBeNull();
    expect(replace).not.toHaveBeenCalled();
    expect(showError).toHaveBeenCalledWith("Définissez d'abord une position d'observation");
  });

  it('asks before deleting, deletes after the yes, and keeps the region after the no', async () => {
    const w = show(RegionsPage, { global: app().global });
    await settle();
    confirm.mockResolvedValueOnce(false);
    await w.find('button[aria-label="Supprimer la région « Ciel du nord »"]').trigger('click');
    await settle();
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Supprimer la région', destructive: true }),
    );
    expect(backend.skyRegions.remove).not.toHaveBeenCalled();
    confirm.mockResolvedValueOnce(true);
    await w.find('button[aria-label="Supprimer la région « Ciel du nord »"]').trigger('click');
    await settle();
    expect(backend.skyRegions.remove).toHaveBeenCalledWith('r2');
  });

  it('clears the filter when the chosen region is deleted, and shows the toast on a failure', async () => {
    storage().set(
      'targets-prefs-v3',
      JSON.stringify({ setupId: 's1', lat: 1, lon: 1, lastDateISO: null, skyRegionId: 'r2' }),
    );
    reloadTargetsPrefs();
    const w = show(RegionsPage, { global: app().global });
    await settle();
    confirm.mockResolvedValue(true);
    await w.find('button[aria-label="Supprimer la région « Ciel du nord »"]').trigger('click');
    await settle();
    expect(prefsOf()).not.toHaveProperty('skyRegionId');
    backend.skyRegions.remove.mockRejectedValue(new Error('nope'));
    await w
      .find('button[aria-label="Supprimer la région « Vue depuis le jardin »"]')
      .trigger('click');
    await settle();
    expect(showError).toHaveBeenCalled();
  });
});

describe("a target's detail", () => {
  const scores = (needsMosaic: boolean) => ({
    scorePct: 87,
    fovFitPct: 70,
    needsMosaic,
    recipe: { filters: [], totalHours: 2, noteKeys: [] },
  });

  it('shows "Mosaïque recommandée" on a line of its own under the designation when the mosaic mode is needed', () => {
    const w = show(TargetSummary, {
      props: {
        dso: dso({ id: 'M42', catalogs: ['M42'] }),
        info: null,
        night: null,
        scores: scores(true),
      },
      global: app().global,
    });
    const line = w.find('.mob-sheet-header .mob-row-badges');
    expect(line.find('.mob-badge--mosaic').text()).toBe('Mosaïque recommandée');
    expect(w.find('.mob-meta .mob-badge--mosaic').exists()).toBe(false);
  });

  it('has no such line otherwise', () => {
    const w = show(TargetSummary, {
      props: { dso: dso({}), info: null, night: null, scores: scores(false) },
      global: app().global,
    });
    expect(w.find('.mob-badge--mosaic').exists()).toBe(false);
  });
});
