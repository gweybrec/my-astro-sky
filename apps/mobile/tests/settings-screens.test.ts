import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Component } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { configureStorage, createMemoryStore, storage } from '@myastrosky/core/platform/storage';
import { configureGearCatalogLoader } from '@myastrosky/core/platform/gear-loader';
import { configureI18n } from '@myastrosky/core/i18n/index';
import { setBackend } from '@myastrosky/app-state/backend';
import { useHorizonProfileStore } from '@myastrosky/app-state/stores/horizon-profile';
import { ionicStubs } from './helpers';

const showError = vi.fn();
const confirm = vi.fn();
const showInfo = vi.fn();
const showNotice = vi.fn();
vi.mock('../src/composables/useErrorToast', () => ({
  useErrorToast: () => ({ showError, showNotice }),
}));
const shareErrorLog = vi.fn();
vi.mock('../src/error-log-share', () => ({ shareErrorLog: () => shareErrorLog() }));
vi.mock('../src/composables/useConfirm', () => ({
  useConfirm: () => ({ confirm }),
  showInfo: (...a: unknown[]) => showInfo(...a),
}));
const { catalogsReady } = vi.hoisted(() => ({ catalogsReady: vi.fn(() => Promise.resolve()) }));
vi.mock('../src/catalogs', () => ({ catalogsReady }));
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
const getCurrentPosition = vi.fn();
const hasPreciseLocation = vi.fn();
const pickFile = vi.fn();
const { LocationDeniedError } = vi.hoisted(() => ({
  LocationDeniedError: class LocationDeniedError extends Error {},
}));
vi.mock('../src/platform-device', () => ({
  LocationDeniedError,
  getCurrentPosition: () => getCurrentPosition(),
  hasPreciseLocation: () => hasPreciseLocation(),
  pickFile: (...a: unknown[]) => pickFile(...a),
  HORIZON_FILE_TYPES: {},
  BACKUP_FILE_TYPES: {},
}));

import SettingsPage from '../src/pages/SettingsPage.vue';
import SetupsPage from '../src/pages/SetupsPage.vue';
import SetupEditPage from '../src/pages/SetupEditPage.vue';
import ObservatoriesPage from '../src/pages/ObservatoriesPage.vue';
import ObservatoryEditPage from '../src/pages/ObservatoryEditPage.vue';
import GotoInitPage from '../src/pages/GotoInitPage.vue';
import BackupPage from '../src/pages/BackupPage.vue';
import RestorePage from '../src/pages/RestorePage.vue';
import { useRestore } from '../src/composables/useRestore';
import AstrometryKeyPage from '../src/pages/AstrometryKeyPage.vue';
import AboutPage from '../src/pages/AboutPage.vue';
import DisplaySettingsPage from '../src/pages/DisplaySettingsPage.vue';
import PrivacyPage from '../src/pages/PrivacyPage.vue';
import DataCreditsPage from '../src/pages/DataCreditsPage.vue';
import StatisticsPage from '../src/pages/StatisticsPage.vue';
import PhoneRadioSheet from '../src/components/PhoneRadioSheet.vue';
import PhoneToggleRow from '../src/components/PhoneToggleRow.vue';
import SkyCheckSheet from '../src/pages/sky/SkyCheckSheet.vue';
import { DSO_CATALOGS_ALL } from '@myastrosky/core/catalog/dso-registry';
import { applySavedTheme } from '../src/app-theme';
import { targetsPrefs } from '../src/composables/useTargets';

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
    {
      id: 't2',
      brand: 'ZWO',
      model: 'Seestar S50',
      aperture_mm: 50,
      focal_length_mm: 250,
      f_ratio: 5,
      is_smart_telescope: true,
      integrated_camera_id: 'c2',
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
    {
      id: 'c2',
      brand: 'ZWO',
      model: 'Seestar Sensor',
      sensor_width_mm: 5.6,
      sensor_height_mm: 3.2,
      pixel_size_um: 2.9,
      resolution_x: 1920,
      resolution_y: 1080,
      color_type: 'OSC',
    },
  ],
  accessory: [{ id: 'a1', brand: 'Celestron', model: 'Reducer', magnification_factor: 0.7 }],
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
  {
    id: 's2',
    name: 'Seestar',
    telescopeId: 't2',
    cameraId: 'c2',
    accessoryId: null,
    enabled: true,
  },
];

const backend = {
  gear: {
    listSetups: vi.fn(),
    createSetup: vi.fn(),
    replaceSetup: vi.fn(),
    removeSetup: vi.fn(),
    listCatalog: vi.fn(),
  },
  plans: { list: vi.fn() },
  settings: { readPublic: vi.fn(), update: vi.fn(), removeApiKey: vi.fn() },
  photos: { listWithSizes: vi.fn() },
  backup: { exportToUser: vi.fn(), preview: vi.fn(), restore: vi.fn() },
  horizon: { getProfile: vi.fn(), getElevation: vi.fn() },
  observatories: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    removeAll: vi.fn(),
  },
  skyRegions: { list: vi.fn() },
  dsoOverrides: { getAll: vi.fn() },
};

function app() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/settings/setups/:id', component: { template: '<div />' } },
      { path: '/settings/observatories/:id', component: { template: '<div />' } },
      { path: '/settings/observatories/:id/goto', component: { template: '<div />' } },
      { path: '/settings/backup/restore/:step', component: { template: '<div />' } },
      { path: '/:p(.*)*', component: { template: '<div />' } },
    ],
  });
  return { router, global: { stubs: ionicStubs, plugins: [router, createPinia()] } };
}

beforeEach(() => {
  localStorage.setItem('lang', 'fr');
  configureStorage(createMemoryStore());
  applySavedTheme();
  setActivePinia(createPinia());
  configureGearCatalogLoader(async (type) => [...GEAR[type]] as object[]);
  vi.clearAllMocks();
  backend.gear.listSetups.mockResolvedValue(setups);
  backend.plans.list.mockResolvedValue([]);
  backend.settings.readPublic.mockResolvedValue({ apiKeySet: true });
  backend.settings.update.mockResolvedValue({ apiKeyChanged: true });
  backend.settings.removeApiKey.mockResolvedValue(undefined);
  backend.photos.listWithSizes.mockResolvedValue([]);
  backend.dsoOverrides.getAll.mockResolvedValue({});
  backend.observatories.list.mockResolvedValue(OBS);
  backend.observatories.create.mockResolvedValue({ id: 'obs-3' });
  backend.observatories.remove.mockResolvedValue(undefined);
  backend.skyRegions.list.mockResolvedValue([]);
  backend.horizon.getElevation.mockResolvedValue({ elevationM: 100 });
  setBackend(backend as never);
  useRestore().reset();
});

describe('the astrometry.net key page', () => {
  const field = (w: ReturnType<typeof mount>) => w.find('input[type=password]');
  const button = (w: ReturnType<typeof mount>, text: string) =>
    w.findAll('button').find((b) => b.text() === text)!;

  it('never shows a stored key: dots as the placeholder and the line saying one is configured', async () => {
    const w = mount(AstrometryKeyPage, { global: app().global });
    await flushPromises();
    expect(w.find('h1').text()).toBe('Clé astrometry.net');
    expect((field(w).element as HTMLInputElement).value).toBe('');
    expect(field(w).attributes('placeholder')).toBe('••••••••');
    expect(w.text()).toContain('Clé configurée — saisissez une nouvelle clé pour la remplacer');
    expect(button(w, 'Enregistrer').attributes('disabled')).toBeDefined();
    expect(button(w, 'Supprimer la clé API').attributes('disabled')).toBeUndefined();
  });

  it('without a key shows the invitation to type one, no line, and nothing to delete', async () => {
    backend.settings.readPublic.mockResolvedValue({ apiKeySet: false });
    const w = mount(AstrometryKeyPage, { global: app().global });
    await flushPromises();
    expect(field(w).attributes('placeholder')).toBe('Saisir la clé API…');
    expect(w.text()).not.toContain('Clé configurée');
    expect(button(w, 'Supprimer la clé API').attributes('disabled')).toBeDefined();
  });

  it('with a key that can no longer be read asks to enter it again and lets it be deleted', async () => {
    backend.settings.readPublic.mockResolvedValue({ apiKeySet: false, apiKeyUnreadable: true });
    confirm.mockResolvedValue(true);
    const w = mount(AstrometryKeyPage, { global: app().global });
    await flushPromises();
    expect(field(w).attributes('placeholder')).toBe('Saisir la clé API…');
    expect(w.text()).toContain(
      'La clé astrometry.net enregistrée ne peut plus être lue. Saisissez-la à nouveau pour résoudre vos photos en ligne.',
    );
    await button(w, 'Supprimer la clé API').trigger('click');
    await flushPromises();
    expect(backend.settings.removeApiKey).toHaveBeenCalled();
    expect(w.text()).not.toContain('ne peut plus être lue');
  });

  it('stores only the typed key, trimmed, then goes back to Réglages', async () => {
    const { global, router } = app();
    const w = mount(AstrometryKeyPage, { global });
    await flushPromises();
    await field(w).setValue('  abcdef123  ');
    await button(w, 'Enregistrer').trigger('click');
    await flushPromises();
    expect(backend.settings.update).toHaveBeenCalledWith({ apiKey: 'abcdef123' });
    expect(router.currentRoute.value.path).toBe('/tabs/settings');
  });

  it('shows the toast and stays when the key cannot be stored', async () => {
    backend.settings.update.mockRejectedValue(new Error('boom'));
    const w = mount(AstrometryKeyPage, { global: app().global });
    await flushPromises();
    await field(w).setValue('abc');
    await button(w, 'Enregistrer').trigger('click');
    await flushPromises();
    expect(showError).toHaveBeenCalled();
    expect((field(w).element as HTMLInputElement).value).toBe('abc');
  });

  it('asks before deleting the key, and deletes it only after a yes', async () => {
    confirm.mockResolvedValueOnce(false);
    const w = mount(AstrometryKeyPage, { global: app().global });
    await flushPromises();
    await button(w, 'Supprimer la clé API').trigger('click');
    await flushPromises();
    expect(confirm.mock.calls[0][0]).toMatchObject({
      title: 'Supprimer la clé API',
      confirmLabel: 'Supprimer',
      destructive: true,
    });
    expect(backend.settings.removeApiKey).not.toHaveBeenCalled();
    confirm.mockResolvedValueOnce(true);
    await button(w, 'Supprimer la clé API').trigger('click');
    await flushPromises();
    expect(backend.settings.removeApiKey).toHaveBeenCalledTimes(1);
    expect(w.text()).not.toContain('Clé configurée');
  });

  it('opens the explanation as plain paragraphs behind the "i"', async () => {
    const w = mount(AstrometryKeyPage, { global: app().global });
    await flushPromises();
    await w.find('button[aria-label="Informations : Clé API astrometry.net"]').trigger('click');
    const [title, message] = showInfo.mock.calls[0];
    expect(title).toBe('Clé API astrometry.net');
    expect(message).not.toContain('<br');
    expect(message).toContain('nova.astrometry.net');
  });
});

describe('the Réglages page', () => {
  it('shows the board rows with their real values, and disables the ones without a screen yet', async () => {
    const { global } = app();
    const w = mount(SettingsPage, { global });
    await flushPromises();
    const text = w.text();
    expect(text).toContain('Setups');
    const setups = w.findAll('.mob-row').find((r) => r.text().includes('Setups'))!;
    expect(setups.text()).toContain('2');
    const observatories = w.findAll('.mob-row').find((r) => r.text().includes('Observatoires'))!;
    expect(observatories.text()).toContain('2');
    expect(text).toContain('✓ Configurée');
    expect(text).toContain('Froid moderne (défaut)');
    const rows = w.findAll('.mob-row');
    const disabled = rows
      .filter((r) => r.classes().includes('mob-row--inert'))
      .map((r) => r.text());
    expect(disabled.some((t) => t.includes('Thème'))).toBe(false);
    expect(disabled.some((t) => t.includes('Setups'))).toBe(false);
  });

  it('opens the setups page from its row', async () => {
    const { global, router } = app();
    const w = mount(SettingsPage, { global });
    await flushPromises();
    const setups = w.findAll('.mob-row').find((r) => r.text().includes('Setups'))!;
    await setups.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/settings/setups');
  });

  it('starts with the statistics section, above Observation, opening the statistics page', async () => {
    const { global, router } = app();
    const w = mount(SettingsPage, { global });
    await flushPromises();
    const headers = w.findAll('.mob-section-header');
    expect(headers[0].text()).toBe('Statistiques');
    expect(headers[1].text()).toBe('Observation');
    const row = w.findAll('.mob-row')[0];
    expect(row.text()).toBe('Statistiques');
    await row.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/settings/statistics');
  });

  it('opens the about page from its row', async () => {
    const { global, router } = app();
    const w = mount(SettingsPage, { global });
    await flushPromises();
    const about = w.findAll('.mob-row').find((r) => r.text().includes('À propos'));
    expect(about?.classes()).not.toContain('mob-row--inert');
    await about!.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/settings/about');
  });

  it('opens the display page from its row, under the theme', async () => {
    const { global, router } = app();
    const w = mount(SettingsPage, { global });
    await flushPromises();
    const titles = w.findAll('.mob-row').map((r) => r.find('.mob-row-title').text());
    expect(titles.indexOf('Affichage')).toBe(titles.indexOf('Thème') + 1);
    await w
      .findAll('.mob-row')
      .find((r) => r.text().includes('Affichage'))!
      .trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/settings/display');
  });

  it('turns landscape photos on an upright phone until switched off, and keeps the choice', async () => {
    const { global } = app();
    const w = mount(DisplaySettingsPage, { global });
    await flushPromises();
    expect(w.find('.mob-topbar-title').text()).toBe('Affichage');
    expect(w.find('.mob-section-header').text()).toBe('Galerie');
    const row = w.find('.mob-toggle-row');
    expect(row.text()).toContain('Pivoter les photos en paysage');
    expect(row.text()).toContain("sauf si vous l'avez pivotée vous-même");
    expect(row.attributes('checked')).toBe('true');
    w.findComponent(PhoneToggleRow).vm.$emit('update:modelValue', false);
    await flushPromises();
    expect(storage().get('photo-auto-rotate-v1')).toBe('false');
  });

  it('opens the privacy page from its row', async () => {
    const { global, router } = app();
    const w = mount(SettingsPage, { global });
    await flushPromises();
    const privacy = w.findAll('.mob-row').find((r) => r.text().includes('Confidentialité'));
    expect(privacy?.classes()).not.toContain('mob-row--inert');
    await privacy!.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/settings/privacy');
  });

  it('has its own "Ciels partagés" section, before "Sauvegardes", whose row opens the shared skies', async () => {
    const { global, router } = app();
    const w = mount(SettingsPage, { global });
    await flushPromises();
    const headers = w.findAll('.mob-section-header').map((h) => h.text());
    expect(headers.indexOf('Ciels partagés')).toBe(headers.indexOf('Sauvegardes') - 1);
    const crumbs = w.findAll('.mob-section-header, .mob-row').map((e) => e.text());
    const at = crumbs.indexOf('Ciels partagés');
    expect(crumbs[at + 1]).toBe('Ciels partagés');
    const row = w.findAll('.mob-row').find((r) => r.text() === 'Ciels partagés')!;
    await row.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/settings/shared-skies');
  });

  it('ends with the danger zone, whose red row opens the delete data page', async () => {
    const { global, router } = app();
    const w = mount(SettingsPage, { global });
    await flushPromises();
    const headers = w.findAll('.mob-section-header');
    expect(headers.at(-1)!.text()).toBe('Zone de danger');
    expect(headers.at(-1)!.classes()).toContain('mob-status--danger');
    const row = w
      .findAll('.mob-row')
      .find((r) => r.text().includes('Supprimer toutes les données'))!;
    expect(row.classes()).toContain('mob-row--danger');
    // It sits right under the header (the language and theme sheets come later in the page).
    const crumbs = w.findAll('.mob-section-header, .mob-row').map((e) => e.text());
    expect(crumbs.indexOf('Zone de danger') + 1).toBe(crumbs.indexOf(row.text()));
    await row.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/settings/delete');
  });

  it('opens the data credits page from its row, under the privacy row', async () => {
    const { global, router } = app();
    const w = mount(SettingsPage, { global });
    await flushPromises();
    const titles = w.findAll('.mob-row').map((r) => r.text());
    const credits = titles.findIndex((t) => t.includes('Crédits des données'));
    expect(credits).toBe(titles.findIndex((t) => t.includes('Confidentialité')) + 1);
    const row = w.findAll('.mob-row')[credits];
    expect(row.classes()).not.toContain('mob-row--inert');
    await row.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/settings/credits');
  });
});

describe('the language', () => {
  const langSheet = (w: ReturnType<typeof mount>) =>
    w
      .findAllComponents(PhoneRadioSheet as Component)
      .find((c) => (c.props() as { title: string }).title === 'Langue')!;
  const langProps = (w: ReturnType<typeof mount>) =>
    langSheet(w).props() as {
      open: boolean;
      value: string;
      options: { value: string; label: string }[];
    };
  const reload = vi.fn();
  beforeEach(() => {
    configureI18n({
      storedLang: () => localStorage.getItem('lang'),
      storeLang: (l) => localStorage.setItem('lang', l),
      preferredLanguages: () => [],
      reload,
    });
  });

  it('opens the same choice sheet as the theme, with the four languages and the current one chosen', async () => {
    const { global } = app();
    const w = mount(SettingsPage, { global });
    await flushPromises();
    const row = w.findAll('.mob-row').find((r) => r.text().includes('Langue'))!;
    expect(row.text()).toContain('Français');
    expect(langProps(w).open).toBe(false);
    await row.trigger('click');
    expect(langProps(w).open).toBe(true);
    expect(langProps(w).value).toBe('fr');
    expect(langProps(w).options.map((o) => o.value)).toEqual(['fr', 'en', 'es', 'de']);
  });

  it('saves another language and reloads; the current one only closes the sheet', async () => {
    const { global } = app();
    const w = mount(SettingsPage, { global });
    await flushPromises();
    langSheet(w).vm.$emit('update:open', true);
    await flushPromises();
    // a tap on the current language (Français), then on Deutsch
    await langSheet(w).findAll('[role="radio"]')[0].trigger('click');
    await flushPromises();
    expect(reload).not.toHaveBeenCalled();
    expect(langProps(w).open).toBe(false);
    await langSheet(w).findAll('[role="radio"]')[3].trigger('click');
    await flushPromises();
    expect(localStorage.getItem('lang')).toBe('de');
    expect(reload).toHaveBeenCalledTimes(1);
    localStorage.setItem('lang', 'fr');
  });
});

describe('the theme', () => {
  const themeRow = (w: ReturnType<typeof mount>) =>
    w.findAll('.mob-row').find((r) => r.text().includes('Thème'))!;
  const themeSheet = (w: ReturnType<typeof mount>) =>
    w
      .findAllComponents(PhoneRadioSheet as Component)
      .find((c) => (c.props() as { title: string }).title === 'Thème')!;
  const sheetProps = (w: ReturnType<typeof mount>) =>
    themeSheet(w).props() as {
      open: boolean;
      title: string;
      value: string;
      options: { value: string; label: string }[];
    };

  it('shows the current theme in its row and opens the choice of the three themes', async () => {
    const { global } = app();
    const w = mount(SettingsPage, { global });
    await flushPromises();
    expect(themeRow(w).text()).toContain('Froid moderne (défaut)');
    expect(sheetProps(w).open).toBe(false);
    await themeRow(w).trigger('click');
    expect(sheetProps(w).open).toBe(true);
    expect(sheetProps(w).title).toBe('Thème');
    expect(sheetProps(w).value).toBe('cold-blue-v2');
    expect(sheetProps(w).options).toEqual([
      { value: 'cold-blue-v2', label: 'Froid moderne (défaut)' },
      { value: 'warm', label: 'Chaud' },
      { value: 'cold-blue', label: 'Froid classique' },
    ]);
  });

  it('applies a chosen theme at once, saves it, closes the sheet and shows its name', async () => {
    const changed = vi.fn();
    window.addEventListener('app-theme-changed', changed);
    const { global } = app();
    const w = mount(SettingsPage, { global });
    await flushPromises();
    await themeRow(w).trigger('click');
    // a tap on Chaud
    await themeSheet(w).findAll('[role="radio"]')[1].trigger('click');
    await flushPromises();
    expect(document.documentElement.dataset.theme).toBe('warm');
    expect(storage().get('app-theme')).toBe('warm');
    expect(changed).toHaveBeenCalledTimes(1);
    expect(sheetProps(w).open).toBe(false);
    expect(themeRow(w).text()).toContain('Chaud');
    window.removeEventListener('app-theme-changed', changed);
  });

  it('applies the saved theme at start-up', () => {
    storage().set('app-theme', 'cold-blue');
    applySavedTheme();
    expect(document.documentElement.dataset.theme).toBe('cold-blue');
  });

  it('falls back to the default theme when the saved value is unknown', () => {
    storage().set('app-theme', 'night-red');
    applySavedTheme();
    expect(document.documentElement.dataset.theme).toBe('cold-blue-v2');
  });
});

describe('the statistics page', () => {
  it('shows the constellation filter row and one progress row per catalog', async () => {
    const { global } = app();
    const w = mount(StatisticsPage, { global });
    await flushPromises();
    expect(w.find('h1').text()).toBe('Statistiques');
    const filter = w.find('.mob-row');
    expect(filter.text()).toContain('Constellations');
    expect(filter.text()).toContain('3 / 3');
    const rows = w.findAll('.mob-progress-row');
    expect(rows).toHaveLength(DSO_CATALOGS_ALL.length);
    expect(rows[0].find('.mob-progress-value').text()).toBe('0 / 0');
  });

  it("opens a catalogue's page from its row", async () => {
    const { global, router } = app();
    const w = mount(StatisticsPage, { global });
    await flushPromises();
    const ngc = w.findAll('button.mob-progress-row')[DSO_CATALOGS_ALL.indexOf('NGC')];
    expect(ngc.attributes('aria-label')).toBe('Ouvrir NGC');
    await ngc.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/settings/statistics/NGC');
  });

  it('reads the constellations only once the catalogues are loaded', async () => {
    let loaded!: () => void;
    catalogsReady.mockReturnValueOnce(new Promise<void>((resolve) => (loaded = resolve)));
    const { global } = app();
    const w = mount(StatisticsPage, { global });
    await flushPromises();
    expect(w.find('.mob-row').text()).toContain('0 / 0');
    loaded();
    await flushPromises();
    expect(w.find('.mob-row').text()).toContain('3 / 3');
  });

  it('opens the constellation sheet from the filter row, listing each constellation once', async () => {
    const { global } = app();
    const w = mount(StatisticsPage, { global });
    await flushPromises();
    await w.find('.mob-row').trigger('click');
    await flushPromises();
    const sheet = w.getComponent(SkyCheckSheet);
    expect(sheet.props('options').map((o: { label: string }) => o.label)).toEqual([
      'Aigle',
      'Andromède',
      'Cygne',
    ]);
  });
});

describe('the about page', () => {
  it("shows the desktop's figures, the author's email as a mail link, the description and the features", async () => {
    vi.stubGlobal('__APP_VERSION__', '0.12.0');
    vi.stubGlobal('__APP_BUILD_TIMESTAMP__', '2026-10-27T09:12:33.412Z');
    vi.stubGlobal('__APP_AUTHOR_NAME__', 'Ada Lovelace');
    vi.stubGlobal('__APP_AUTHOR_EMAIL__', 'ada@example.org');
    vi.stubGlobal('__APP_LICENSE__', 'MIT');
    try {
      const { global } = app();
      const w = mount(AboutPage, { global });
      await flushPromises();
      expect(w.find('h1').text()).toBe('À propos de MyAstroSky');
      const facts = w.findAll('.mob-fact').map((f) => f.text());
      expect(facts).toEqual([
        'Version0.12.0',
        'Build2026-10-27T09:12:33.412Z',
        'AuteurAda Lovelaceada@example.org',
        'LicenceMIT',
      ]);
      const link = w.find('a.mob-link');
      expect(link.attributes('href')).toBe('mailto:ada@example.org');
      expect(link.text()).toBe('ada@example.org');
      expect(w.find('.mob-text').text()).toContain('carte du ciel interactive');
      const features = w.findAll('.mob-bullets li').map((li) => li.text());
      expect(features).toHaveLength(6);
      expect(features[0]).toBe('Projection stéréographique');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shares the error log, says when nothing was logged, and shows a failure', async () => {
    const { global } = app();
    const w = mount(AboutPage, { global });
    await flushPromises();
    const share = () =>
      w
        .findAll('button')
        .find((b) => b.text() === 'Partager le journal des erreurs')!
        .trigger('click');
    shareErrorLog.mockResolvedValueOnce(true);
    await share();
    await flushPromises();
    expect(shareErrorLog).toHaveBeenCalledOnce();
    expect(showNotice).not.toHaveBeenCalled();

    shareErrorLog.mockResolvedValueOnce(false);
    await share();
    await flushPromises();
    expect(showNotice).toHaveBeenCalledWith("Aucune erreur n'a été enregistrée.");

    const failure = new Error('share sheet failed');
    shareErrorLog.mockRejectedValueOnce(failure);
    await share();
    await flushPromises();
    expect(showError).toHaveBeenCalledWith(failure, { category: 'error_log_share_failed' });
  });

  it('shows no mail link when the build carries no email', async () => {
    const { global } = app();
    const w = mount(AboutPage, { global });
    await flushPromises();
    expect(w.find('a.mob-link').exists()).toBe(false);
  });
});

describe('the setups page', () => {
  it('lists each setup with its gear and field of view', async () => {
    const { global } = app();
    const w = mount(SetupsPage, { global });
    await flushPromises();
    const rows = w.findAll('.mob-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].text()).toContain('Équipement 1');
    expect(rows[0].text()).toContain('Askar FRA400 + ZWO ASI533MC');
    expect(rows[0].text()).toContain('Focale effective : 400 mm · FOV');
  });

  it('shows no row and no error when there is no setup', async () => {
    backend.gear.listSetups.mockResolvedValue([]);
    const { global } = app();
    const w = mount(SetupsPage, { global });
    await flushPromises();
    expect(w.findAll('.mob-row')).toHaveLength(0);
    expect(showError).not.toHaveBeenCalled();
  });

  it('shows the error toast when the setups cannot be read', async () => {
    backend.gear.listSetups.mockRejectedValue(new Error('boom'));
    const { global } = app();
    mount(SetupsPage, { global });
    await flushPromises();
    expect(showError).toHaveBeenCalled();
  });
});

describe('the setup editor', () => {
  async function open(id: string) {
    const a = app();
    await a.router.push('/settings/setups');
    await a.router.push(`/settings/setups/${id}`);
    const w = mount(SetupEditPage, { global: a.global });
    await flushPromises();
    return { w, router: a.router };
  }

  it('shows the setup, its facts and the plans that use it, and disables the delete row', async () => {
    backend.plans.list.mockResolvedValue([
      { id: 'p1', name: 'Nuit du 2026-10-03', setupId: 's1', entries: [], mosaics: [] },
    ]);
    const { w } = await open('s1');
    expect((w.find('input').element as HTMLInputElement).value).toBe('Équipement 1');
    expect(w.text()).toContain('Askar FRA400');
    expect(w.text()).toContain('Focale effective');
    expect(w.text()).toContain('Utilisé par ces plans :');
    expect(w.text()).toContain('Nuit du 2026-10-03');
    const del = w.findAll('.mob-row').find((r) => r.text().includes('Supprimer le setup'))!;
    expect(del.classes()).toContain('mob-row--disabled');
    expect(del.text()).toContain('ne peut pas être supprimé');
  });

  it('asks for confirmation before deleting, and deletes only after a yes', async () => {
    const { w, router } = await open('s1');
    const del = () => w.findAll('.mob-row').find((r) => r.text().includes('Supprimer le setup'))!;
    confirm.mockResolvedValueOnce(false);
    await del().trigger('click');
    await flushPromises();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(backend.gear.removeSetup).not.toHaveBeenCalled();
    confirm.mockResolvedValueOnce(true);
    await del().trigger('click');
    await flushPromises();
    expect(backend.gear.removeSetup).toHaveBeenCalledWith('s1');
    await vi.waitFor(() => expect(router.currentRoute.value.path).not.toBe('/settings/setups/s1'));
  });

  it('saves the edited name, and shows the toast when saving fails', async () => {
    const { w } = await open('s1');
    await w.find('input').setValue('Autre nom');
    const save = w.findAll('button').find((b) => b.text() === 'Enregistrer')!;
    await save.trigger('click');
    await flushPromises();
    expect(backend.gear.replaceSetup).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({ name: 'Autre nom', telescopeId: 't1', cameraId: 'c1' }),
    );
    backend.gear.replaceSetup.mockRejectedValueOnce(new Error('boom'));
    await w
      .findAll('button')
      .find((b) => b.text() === 'Enregistrer')!
      .trigger('click');
    await flushPromises();
    expect(showError).toHaveBeenCalled();
  });

  it('adds a setup with the first gear, and cannot save without a name', async () => {
    const { w } = await open('new');
    const save = () => w.findAll('button').find((b) => b.text() === 'Enregistrer')!;
    expect(save().attributes('disabled')).toBeDefined();
    expect(w.text()).not.toContain('Supprimer le setup');
    await w.find('input').setValue('Nouveau');
    expect(save().attributes('disabled')).toBeUndefined();
    await save().trigger('click');
    await flushPromises();
    expect(backend.gear.createSetup).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Nouveau',
        telescopeId: 't1',
        cameraId: 'c1',
        enabled: true,
      }),
    );
  });

  it('locks the camera of a smart telescope', async () => {
    const { w } = await open('s2');
    const cameraField = w
      .findAll('button')
      .find((b) => b.attributes('aria-label')?.startsWith('Caméra'))!;
    expect(cameraField.attributes('disabled')).toBeDefined();
    expect(cameraField.attributes('aria-label')).toContain('Seestar Sensor');
  });
});

const OBS = [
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
    lat: 48.5131,
    lon: 7.165,
    elevationM: 727,
    elevationManual: false,
    eyeHeightM: 1.7,
    skyRegionId: null,
  },
];
const commitField = (w: ReturnType<typeof mount>, index: number) =>
  (
    w.findAllComponents({ name: 'PhoneField' })[index].vm as unknown as {
      $emit: (e: string) => void;
    }
  ).$emit('commit');
const buttonNamed = (w: ReturnType<typeof mount>, text: string) =>
  w.findAll('button').find((b) => b.text().includes(text))!;

describe('the observatories page', () => {
  it('lists each observatory with its position and elevation, searched by name without accents', async () => {
    const { global } = app();
    const w = mount(ObservatoriesPage, { global });
    await flushPromises();
    const rows = () => w.findAll('.mob-row').map((r) => r.text());
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toContain('Jardin');
    expect(rows()[0]).toContain('48° 34′ 48″ N');
    expect(rows()[0]).toContain('142 m');
    await w.find('input').setValue('donon col');
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain('Col du Donon');
  });

  it('opens an observatory from its row, and a new one from the plus', async () => {
    const { global, router } = app();
    const w = mount(ObservatoriesPage, { global });
    await flushPromises();
    await w.findAll('.mob-row')[1].trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/settings/observatories/obs-2');
    await w.find('[aria-label="Ajouter un observatoire"]').trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/settings/observatories/new');
  });

  it("opens an observatory's goto initialisation info from its row's telescope, not its editor", async () => {
    const { global, router } = app();
    const w = mount(ObservatoriesPage, { global });
    await flushPromises();
    await w.findAll('[aria-label="Info initialisation goto"]')[1].trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/settings/observatories/obs-2/goto');
  });

  /** Releases a drag that leaves the rows shown in the order `ids`. */
  async function drop(w: ReturnType<typeof mount>, ids: string[]) {
    w.findComponent({ name: 'PhoneReorderList' }).vm.$emit('reorder', ids);
    await flushPromises();
  }
  const THREE = [
    { ...OBS[0], position: 0 },
    { ...OBS[1], position: 1 },
    { ...OBS[0], id: 'obs-3', name: 'Col de la Schlucht', position: 2 },
  ];

  it('saves the order the rows are dropped in, each with its handle', async () => {
    backend.observatories.list.mockResolvedValue(THREE);
    const { global } = app();
    const w = mount(ObservatoriesPage, { global });
    await flushPromises();
    expect(w.findAll('.mob-drag').map((h) => h.attributes('aria-label'))).toEqual([
      'Déplacer Jardin',
      'Déplacer Col du Donon',
      'Déplacer Col de la Schlucht',
    ]);
    await drop(w, ['obs-2', 'obs-1', 'obs-3']);
    expect(w.findAll('.mob-row')[0].text()).toContain('Col du Donon');
    expect(backend.observatories.update.mock.calls).toEqual([
      ['obs-2', { position: 0 }],
      ['obs-1', { position: 1 }],
    ]);
  });

  it('keeps the place of the observatories a search hides', async () => {
    backend.observatories.list.mockResolvedValue(THREE);
    const { global } = app();
    const w = mount(ObservatoriesPage, { global });
    await flushPromises();
    await w.find('input').setValue('col');
    await drop(w, ['obs-3', 'obs-2']);
    await w.find('input').setValue('');
    const names = w.findAll('.mob-drag').map((h) => h.attributes('data-record'));
    expect(names).toEqual(['obs-1', 'obs-3', 'obs-2']);
  });

  it('has no handle for a single observatory', async () => {
    backend.observatories.list.mockResolvedValue([OBS[0]]);
    const { global } = app();
    const w = mount(ObservatoriesPage, { global });
    await flushPromises();
    expect(w.findAll('.mob-row')).toHaveLength(1);
    expect(w.find('.mob-drag').exists()).toBe(false);
  });
});

describe('the observatory editor', () => {
  async function editor(id: string) {
    const { global, router } = app();
    await router.push(`/settings/observatories/${id}`);
    const w = mount(ObservatoryEditPage, { global });
    await flushPromises();
    return { w, router };
  }

  it('looks the elevation up from a typed position and saves a new observatory with it', async () => {
    backend.horizon.getElevation.mockResolvedValue({ elevationM: 978 });
    const { w } = await editor('new');
    const [name, lat, lon] = w.findAll('input');
    await name.setValue('  Champ du Feu ');
    await lat.setValue('48.39');
    await lon.setValue('7.27');
    commitField(w, 2);
    await flushPromises();
    expect(backend.horizon.getElevation).toHaveBeenCalledWith({ lat: 48.39, lon: 7.27 });
    expect((w.find('#obs-elevation').element as HTMLInputElement).value).toBe('978');
    expect(w.text()).toContain("Calculée d'après la position");
    await buttonNamed(w, 'Enregistrer').trigger('click');
    await flushPromises();
    expect(backend.observatories.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Champ du Feu',
        lat: 48.39,
        lon: 7.27,
        elevationM: 978,
        elevationManual: false,
        eyeHeightM: 1.7,
        skyRegionId: null,
      }),
    );
  });

  it('leaves by its arrow at once without changes, other coordinates shown included, and asks first with changes', async () => {
    const { w, router } = await editor('obs-1');
    const leave = async () => {
      await w.find('button[aria-label="Retour"]').trigger('click');
      await flushPromises();
    };
    expect(w.findAll('.mob-footer button').map((b) => b.text())).toEqual(['Enregistrer']);
    await w
      .findAll('[role="radio"]')
      .find((b) => b.text().startsWith('DMS'))!
      .trigger('click');
    await flushPromises();
    await w.find('input').setValue('Autre nom');
    confirm.mockReset().mockResolvedValue(false);
    await leave();
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ destructive: true }));
    expect(router.currentRoute.value.path).toBe('/settings/observatories/obs-1');
    await w.find('input').setValue(OBS[0].name);
    confirm.mockReset();
    await leave();
    expect(confirm).not.toHaveBeenCalled();
    expect(router.currentRoute.value.path).toBe('/settings/observatories');
  });

  it('makes a new observatory made from Cibles the one the search uses', async () => {
    const { w } = await editor('new?targets=1');
    const [name, lat, lon] = w.findAll('input');
    await name.setValue('Champ du Feu');
    await lat.setValue('48.39');
    await lon.setValue('7.27');
    backend.observatories.list.mockResolvedValue([
      ...OBS,
      { ...OBS[0], id: 'obs-3', name: 'Champ du Feu', lat: 48.39, lon: 7.27 },
    ]);
    await buttonNamed(w, 'Enregistrer').trigger('click');
    await flushPromises();
    expect(targetsPrefs).toMatchObject({ observatoryId: 'obs-3', lat: 48.39, lon: 7.27 });
  });

  it("starts on the device's time zone and saves the one chosen in the sheet, found by search", async () => {
    const { w } = await editor('obs-1');
    const field = w.find('[aria-label^="Fuseau horaire"]');
    expect(field.text()).toContain("Celui de l'appareil");
    await field.trigger('click');
    await flushPromises();
    await w.find('input[type="search"]').setValue('tokyo');
    const rows = w
      .findAll('.mob-sheet-body .mob-row, .mob-row')
      .filter((r) => r.text() === 'Asia/Tokyo');
    expect(rows).toHaveLength(1);
    await rows[0].trigger('click');
    await flushPromises();
    expect(w.find('[aria-label^="Fuseau horaire"]').text()).toContain('Asia/Tokyo');
    await buttonNamed(w, 'Enregistrer').trigger('click');
    await flushPromises();
    expect(backend.observatories.update).toHaveBeenCalledWith(
      'obs-1',
      expect.objectContaining({ timeZone: 'Asia/Tokyo' }),
    );
  });

  it('keeps the stored position of an observatory saved as it was shown (rounded)', async () => {
    backend.observatories.list.mockResolvedValue([{ ...OBS[0], lat: 48.5812345678 }]);
    const { w } = await editor('obs-1');
    await buttonNamed(w, 'Enregistrer').trigger('click');
    await flushPromises();
    expect(backend.observatories.update).toHaveBeenCalledWith(
      'obs-1',
      expect.objectContaining({ lat: 48.5812345678, lon: 7.75 }),
    );
  });

  it('explains the precise position before Android asks for it, and asks nothing once it is allowed', async () => {
    getCurrentPosition.mockResolvedValue({ latitude: 45.15, longitude: 5.75 });
    hasPreciseLocation.mockResolvedValue(false);
    confirm.mockResolvedValueOnce(false);
    const { w } = await editor('new');
    await buttonNamed(w, 'Utiliser ma position').trigger('click');
    await flushPromises();
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Position du téléphone', confirmLabel: 'Continuer' }),
    );
    expect(confirm.mock.calls[0][0].message).toContain('choisissez « Précise »');
    // Annuler: no position is asked.
    expect(getCurrentPosition).not.toHaveBeenCalled();
    confirm.mockResolvedValueOnce(true);
    await buttonNamed(w, 'Utiliser ma position').trigger('click');
    await flushPromises();
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    // Allowed already (or a browser): straight to the position.
    confirm.mockClear();
    hasPreciseLocation.mockResolvedValue(true);
    await buttonNamed(w, 'Utiliser ma position').trigger('click');
    await flushPromises();
    expect(confirm).not.toHaveBeenCalled();
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
  });

  it('refuses to save without a name or with a position out of range', async () => {
    const { w } = await editor('new');
    await buttonNamed(w, 'Enregistrer').trigger('click');
    expect(showError).toHaveBeenCalledWith('Le nom est obligatoire.');
    const [name, lat, lon] = w.findAll('input');
    await name.setValue('X');
    await lat.setValue('95');
    await lon.setValue('7');
    await buttonNamed(w, 'Enregistrer').trigger('click');
    expect(showError).toHaveBeenCalledWith('Latitude ou longitude invalide.');
    expect(backend.observatories.create).not.toHaveBeenCalled();
  });

  it('shows the position in degrees, minutes and seconds', async () => {
    const { w } = await editor('obs-1');
    await w
      .findAll('[role="radio"]')
      .find((b) => b.text().startsWith('DMS'))!
      .trigger('click');
    const values = w
      .findAll('.mob-coord-fields input')
      .map((i) => (i.element as HTMLInputElement).value);
    expect(values).toEqual(['48', '34', '48', '7', '45', '0']);
  });

  it('cannot delete an observatory a plan uses, and asks before deleting another', async () => {
    backend.plans.list.mockResolvedValue([
      { id: 'p1', name: 'Nuit au Donon', observatoryId: 'obs-2', entries: [] },
    ]);
    const used = await editor('obs-2');
    expect(used.w.text()).toContain('Nuit au Donon');
    const usedDelete = used.w
      .findAll('.mob-row')
      .find((r) => r.text().includes("Supprimer l'observatoire"))!;
    expect(usedDelete.classes()).toContain('mob-row--disabled');

    const { w } = await editor('obs-1');
    const remove = () =>
      w.findAll('.mob-row').find((r) => r.text().includes("Supprimer l'observatoire"))!;
    confirm.mockResolvedValueOnce(false);
    await remove().trigger('click');
    await flushPromises();
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Supprimer l’observatoire « Jardin » ?',
        destructive: true,
      }),
    );
    expect(backend.observatories.remove).not.toHaveBeenCalled();
    confirm.mockResolvedValueOnce(true);
    await remove().trigger('click');
    await flushPromises();
    expect(backend.observatories.remove).toHaveBeenCalledWith('obs-1');
  });

  it('shows the red toast when the horizon cannot be computed', async () => {
    backend.horizon.getProfile.mockRejectedValue(new Error('x'));
    const { w } = await editor('obs-1');
    await buttonNamed(w, 'Calculer').trigger('click');
    await flushPromises();
    expect(showError).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        message: "Impossible de calculer l'horizon à partir des données d'altitude",
      }),
    );
  });
});

describe('the goto initialisation page', () => {
  it('shows what a mount asks for at the chosen observatory', async () => {
    const { global, router } = app();
    await router.push('/settings/observatories/obs-1/goto');
    const w = mount(GotoInitPage, { global });
    await flushPromises();
    const text = w.text();
    expect(text).toContain('Jardin');
    expect(text).toContain('48° 34′ 48″ N');
    expect(text).toContain('7° 45′ 00″ E');
    expect(text).toContain('142 m');
    expect(text).toContain('466 ft');
    expect(text).toMatch(/UTC[+−-]\d\d:\d\d/);
    expect(text).toContain('sans heure d’été');
    w.unmount();
  });

  it('turns the dial half a turn for the upside-down view of the polar scope, remembered', async () => {
    const { global, router } = app();
    await router.push('/settings/observatories/obs-1/goto');
    const w = mount(GotoInitPage, { global });
    await flushPromises();
    const reading = () => w.find('.goto-polar-text .goto-bright').text();
    const hours = (s: string) => Number(s.split(':')[0]) % 12;
    const box = w
      .findAll('[role="checkbox"]')
      .find((c) => c.text().includes('Vue renversée, comme dans le viseur polaire'))!;
    expect(box.attributes('aria-checked')).toBe('false');
    expect(w.text()).toContain('Vue renversée, comme dans le viseur polaire');
    const before = hours(reading());
    await box.trigger('click');
    await flushPromises();
    expect((hours(reading()) - before + 12) % 12).toBe(6);
    expect(storage().get('goto-scope-inverted-v1')).toBe('1');
    w.unmount();
  });
});

describe('the backup page', () => {
  const photo = (id: string, originalName: string, fileSize: number, extra: object = {}) => ({
    id,
    originalName,
    fileSize,
    dsoIds: [],
    ...extra,
  });

  /** A promise and the function that settles it, to hold an action running. */
  function held<T>() {
    let settle!: (v: T) => void;
    const promise = new Promise<T>((resolve) => (settle = resolve));
    return { promise, settle };
  }
  const button = (w: ReturnType<typeof mount>, label: string) =>
    w.findAll('button').find((b) => b.text() === label)!;
  const isBusy = (b: ReturnType<ReturnType<typeof mount>['find']>) =>
    b.classes().includes('mob-btn--busy') && b.find('.mob-spinner').exists();
  const radios = (w: ReturnType<typeof mount>) => w.findAll('[role="radio"]');

  it('exports with the ticked contents', async () => {
    backend.photos.listWithSizes.mockResolvedValue([photo('p1', 'M31.jpg', 1000)]);
    const { global } = app();
    const w = mount(BackupPage, { global });
    await flushPromises();
    expect(w.text()).toContain('Taille estimée');
    await button(w, 'Créer une sauvegarde').trigger('click');
    await flushPromises();
    expect(backend.backup.exportToUser).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          includeSetups: true,
          includePlans: true,
          includeImages: true,
          includeDsoOverrides: false,
          includeObservatories: true,
        }),
        ids: ['p1'],
      }),
      expect.anything(),
    );
  });

  it('blocks the page with its progress while the backup is written; the red button stops it', async () => {
    backend.photos.listWithSizes.mockResolvedValue([photo('p1', 'M31.jpg', 1000)]);
    let transfer: { onProgress?: (f: number) => void; cancel?: { aborted: boolean } } = {};
    let stop!: (e: unknown) => void;
    backend.backup.exportToUser.mockImplementation((_request: unknown, t: typeof transfer) => {
      transfer = t;
      return new Promise((_resolve, reject) => (stop = reject));
    });
    const { global } = app();
    const w = mount(BackupPage, { global });
    await flushPromises();
    const dialog = () => w.find('[data-test="progress-dialog"]');
    expect(dialog().attributes('is-open')).toBe('false');
    await button(w, 'Créer une sauvegarde').trigger('click');
    await flushPromises();
    expect(dialog().attributes('is-open')).toBe('true');
    transfer.onProgress?.(0.42);
    await flushPromises();
    expect(dialog().text()).toContain('Création de la sauvegarde…');
    expect(dialog().text()).toContain('42 %');
    await button(w, 'Interrompre la sauvegarde').trigger('click');
    expect(transfer.cancel?.aborted).toBe(true);
    stop(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    await flushPromises();
    // Stopped: the dialog closes, nothing is said.
    expect(dialog().attributes('is-open')).toBe('false');
    expect(showInfo).not.toHaveBeenCalled();
  });

  it('once made, says where the backup is', async () => {
    backend.photos.listWithSizes.mockResolvedValue([photo('p1', 'M31.jpg', 1000)]);
    backend.backup.exportToUser.mockResolvedValue({
      name: 'sky-export-1.zip',
      path: 'Documents/MyAstroSky/sky-export-1.zip',
    });
    const { global } = app();
    const w = mount(BackupPage, { global });
    await flushPromises();
    await button(w, 'Créer une sauvegarde').trigger('click');
    await flushPromises();
    expect(showInfo).toHaveBeenCalledWith(
      'Créer une sauvegarde',
      'Sauvegarde créée : 1 photo(s) dans Documents/MyAstroSky/sky-export-1.zip',
      'settings.exportBtn',
    );
    expect(w.find('[data-test="progress-dialog"]').attributes('is-open')).toBe('false');
  });

  it('lists the observatories after the sky regions, ticked, and leaves them out once unticked', async () => {
    const { global } = app();
    const w = mount(BackupPage, { global });
    await flushPromises();
    const titles = w
      .findAll('.mob-list')[0]
      .findAll('.mob-row-title')
      .map((r) => r.text());
    expect(titles.indexOf('Inclure les observatoires')).toBe(
      titles.indexOf('Inclure les régions du ciel enregistrées') + 1,
    );
    const box = w
      .findAll('.mob-list')[0]
      .findAll('[role="checkbox"]')
      .find((c) => c.text() === 'Inclure les observatoires')!;
    expect(box.attributes('aria-checked')).toBe('true');
    await box.trigger('click');
    await button(w, 'Créer une sauvegarde').trigger('click');
    await flushPromises();
    expect(backend.backup.exportToUser).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({ includeObservatories: false }),
      }),
      expect.anything(),
    );
  });

  it("lists the photos to save in the gallery's order and saves only the ticked ones", async () => {
    backend.photos.listWithSizes.mockResolvedValue([
      photo('p3', 'Lune.jpg', 3000),
      photo('p2', 'NGC7000.tif', 2000),
      photo('p1', 'M31.jpg', 1000),
    ]);
    const { global } = app();
    const w = mount(BackupPage, { global });
    await flushPromises();
    expect(w.text()).toContain('3 / 3');
    const rows = () => w.findAll('.mob-list').at(-1)!.findAll('.mob-row-title');
    expect(rows().map((r) => r.text())).toEqual([
      'Tout sélectionner',
      'M31.jpg',
      'NGC7000.tif',
      'Lune.jpg',
    ]);
    await w.findAll('.mob-list').at(-1)!.findAll('[role="checkbox"]')[2].trigger('click');
    expect(w.text()).toContain('2 / 3');
    await button(w, 'Créer une sauvegarde').trigger('click');
    await flushPromises();
    expect(backend.backup.exportToUser).toHaveBeenCalledWith(
      expect.objectContaining({ ids: ['p1', 'p3'] }),
      expect.anything(),
    );
  });

  const previewOf = (over: object = {}) => ({
    hasMetadata: false,
    photos: 0,
    hasDsoOverrides: false,
    hasCustomGear: false,
    hasSetups: true,
    hasPoiCategories: false,
    hasSkyRegions: false,
    hasPlans: false,
    hasShortcuts: false,
    images: [],
    plans: [],
    setups: [{ id: 'sB', name: 'B', exists: true, conflict: 'different' as const }],
    gear: [],
    ...over,
  });

  /** Chooses a backup on the backup page; the router is then on the first step of the restore. */
  async function chooseBackup(preview: object = previewOf()) {
    backend.backup.preview.mockResolvedValue(preview);
    backend.backup.restore.mockResolvedValue({ imported: 1, skipped: 0 });
    pickFile.mockResolvedValue(new File(['x'], 'sauvegarde.zip'));
    const { global, router } = app();
    const w = mount(BackupPage, { global });
    await flushPromises();
    await button(w, 'Choisir un fichier').trigger('click');
    await flushPromises();
    return { w, router, global };
  }
  /** Opens the restore step the router is on. */
  async function stepPage(ctx: Awaited<ReturnType<typeof chooseBackup>>) {
    const w = mount(RestorePage, { global: ctx.global });
    await flushPromises();
    return w;
  }

  it('reads the chosen file and opens the first step of the restore', async () => {
    const ctx = await chooseBackup();
    expect(ctx.router.currentRoute.value.path).toBe('/settings/backup/restore/setups');
    expect(ctx.w.text()).not.toContain('Setups (1)');
  });

  it('skips the steps the backup has nothing for, and counts only the others', async () => {
    const ctx = await chooseBackup(
      previewOf({
        images: [{ filename: 'a.jpg', originalName: 'a.jpg', size: 10, exists: false }],
        setups: [],
        plans: [{ id: 'pl', name: 'Nuit', exists: false, setupId: null }],
      }),
    );
    expect(ctx.router.currentRoute.value.path).toBe('/settings/backup/restore/photos');
    const w = await stepPage(ctx);
    expect(w.text()).toContain('sauvegarde.zip');
    expect(w.text()).toContain('1 / 2');
    await button(w, 'Suivant').trigger('click');
    await flushPromises();
    expect(ctx.router.currentRoute.value.path).toBe('/settings/backup/restore/plans');
    const plans = await stepPage(ctx);
    expect(plans.text()).toContain('2 / 2');
    expect(plans.text()).toContain('Plans (1)');
    expect(button(plans, 'Restaurer une sauvegarde').exists()).toBe(true);
  });

  it("lists the backup's photos in the gallery's order", async () => {
    const ctx = await chooseBackup(
      previewOf({
        setups: [],
        images: [
          { filename: 'c', originalName: 'Andromeda.jpg', size: 1, exists: false, dsoIds: ['M31'] },
          { filename: 'a', originalName: 'Lune.jpg', size: 1, exists: false },
          { filename: 'b', originalName: 'M8.jpg', size: 1, exists: false },
        ],
      }),
    );
    const w = await stepPage(ctx);
    expect(w.findAll('.mob-row-title').map((r) => r.text())).toEqual([
      'sauvegarde.zip',
      'Tout sélectionner',
      'M8.jpg',
      'Andromeda.jpg',
      'Lune.jpg',
    ]);
  });

  it('offers two choices for a different setup, none chosen at first, "Suivant" waiting for one', async () => {
    const ctx = await chooseBackup(
      previewOf({ plans: [{ id: 'pl', name: 'Nuit', exists: false, setupId: null }] }),
    );
    const w = await stepPage(ctx);
    expect(w.text()).toContain('Setups (1)');
    expect(w.text()).toContain('choisissez une option');
    expect(w.text()).not.toContain('sera remplacé');
    expect(radios(w).map((r) => r.text())).toEqual(['Remplacer', 'Garder les deux']);
    expect(radios(w).every((r) => r.attributes('aria-checked') === 'false')).toBe(true);
    expect(w.find('.restore-choices').exists()).toBe(true);
    expect(button(w, 'Suivant').attributes('disabled')).toBeDefined();
    await radios(w)
      .find((r) => r.text() === 'Remplacer')!
      .trigger('click');
    expect(w.text()).toContain('sera remplacé');
    expect(button(w, 'Suivant').attributes('disabled')).toBeUndefined();
  });

  it('names the ticked plan that brings a setup in', async () => {
    const ctx = await chooseBackup(
      previewOf({
        setups: [{ id: 'sA', name: 'A', exists: false, conflict: 'none' as const }],
        plans: [{ id: 'pl', name: 'Nuit', exists: false, setupId: 'sA' }],
      }),
    );
    const w = await stepPage(ctx);
    expect(w.text()).toContain('Importé avec le plan « Nuit »');
  });

  it('sends "Remplacer" to the import call and reports the result', async () => {
    const ctx = await chooseBackup();
    const w = await stepPage(ctx);
    await radios(w)
      .find((r) => r.text() === 'Remplacer')!
      .trigger('click');
    expect(w.find('.restore-choices input').exists()).toBe(false);
    await button(w, 'Restaurer une sauvegarde').trigger('click');
    await flushPromises();
    expect(backend.backup.restore).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ selectedSetups: ['sB'], setupConflicts: { sB: 'replace' } }),
      expect.anything(),
    );
    expect(showInfo).toHaveBeenCalled();
  });

  it('"Garder les deux" asks the name of the kept copy, filled with its own, and sends the one typed', async () => {
    const ctx = await chooseBackup();
    const w = await stepPage(ctx);
    await radios(w)
      .find((r) => r.text() === 'Garder les deux')!
      .trigger('click');
    expect(w.text()).toContain('les deux seront gardés');
    expect(w.text()).toContain('Nom du setup importé');
    const field = w.find<HTMLInputElement>('.restore-choices input');
    expect(field.element.value).toBe('B');
    await field.setValue('  ');
    expect(button(w, 'Restaurer une sauvegarde').attributes('disabled')).toBeDefined();
    await field.setValue('B bis');
    await button(w, 'Restaurer une sauvegarde').trigger('click');
    await flushPromises();
    expect(backend.backup.restore).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        setupConflicts: { sB: 'keepBoth' },
        setupNames: { sB: 'B bis' },
      }),
      expect.anything(),
    );
  });

  it('asks nothing for a different setup once unticked: it is not imported', async () => {
    const ctx = await chooseBackup(
      previewOf({ plans: [{ id: 'pl', name: 'Nuit', exists: false, setupId: 'sB' }] }),
    );
    const w = await stepPage(ctx);
    await w
      .findAll('[role="checkbox"]')
      .find((c) => c.text().startsWith('B'))!
      .trigger('click');
    expect(radios(w)).toHaveLength(0);
    expect(w.text()).not.toContain('choisissez une option');
    expect(button(w, 'Suivant').attributes('disabled')).toBeUndefined();
  });

  it('shows the spinner on "Créer une sauvegarde" while the backup is built, and only once', async () => {
    backend.photos.listWithSizes.mockResolvedValue([photo('p1', 'M31.jpg', 1000)]);
    const run = held<void>();
    backend.backup.exportToUser.mockReturnValue(run.promise);
    const { global } = app();
    const w = mount(BackupPage, { global });
    await flushPromises();
    await button(w, 'Créer une sauvegarde').trigger('click');
    await flushPromises();
    expect(isBusy(button(w, 'Créer une sauvegarde'))).toBe(true);
    await button(w, 'Créer une sauvegarde').trigger('click');
    expect(backend.backup.exportToUser).toHaveBeenCalledTimes(1);
    run.settle();
    await flushPromises();
    expect(isBusy(button(w, 'Créer une sauvegarde'))).toBe(false);
  });

  it('shows the spinner on "Choisir un fichier" while the chosen file is read', async () => {
    const run = held<ReturnType<typeof previewOf>>();
    backend.backup.preview.mockReturnValue(run.promise);
    pickFile.mockResolvedValue(new File(['x'], 'sauvegarde.zip'));
    const { global, router } = app();
    const w = mount(BackupPage, { global });
    await flushPromises();
    await button(w, 'Choisir un fichier').trigger('click');
    await flushPromises();
    expect(isBusy(button(w, 'Choisir un fichier'))).toBe(true);
    run.settle(previewOf());
    await flushPromises();
    expect(w.find('.mob-btn--busy').exists()).toBe(false);
    expect(router.currentRoute.value.path).toBe('/settings/backup/restore/setups');
  });

  it('blocks the page with its progress while restoring; the red button stops it, and says what was kept', async () => {
    const ctx = await chooseBackup();
    const w = await stepPage(ctx);
    let transfer: { onProgress?: (f: number) => void; cancel?: { aborted: boolean } } = {};
    const run = held<{ imported: number; skipped: number; stopped?: boolean }>();
    backend.backup.restore.mockImplementation((_f: unknown, _o: unknown, t: typeof transfer) => {
      transfer = t;
      return run.promise;
    });
    await radios(w)
      .find((r) => r.text() === 'Remplacer')!
      .trigger('click');
    const dialog = () => w.find('[data-test="progress-dialog"]');
    expect(dialog().attributes('is-open')).toBe('false');
    await button(w, 'Restaurer une sauvegarde').trigger('click');
    await flushPromises();
    // Board "Réglages, restauration en cours, avec progression".
    expect(dialog().attributes('is-open')).toBe('true');
    transfer.onProgress?.(0.42);
    await flushPromises();
    expect(dialog().text()).toContain('Restauration de la sauvegarde…');
    expect(dialog().text()).toMatch(/42\s%/);
    expect(dialog().find('[data-test="progress-note"]').text()).toBe(
      'Si vous interrompez, ce qui est déjà restauré est conservé. Restaurez à nouveau le même fichier pour terminer.',
    );
    await button(w, 'Interrompre la restauration').trigger('click');
    expect(transfer.cancel?.aborted).toBe(true);
    run.settle({ imported: 3, skipped: 0, stopped: true });
    await flushPromises();
    expect(dialog().attributes('is-open')).toBe('false');
    expect(showInfo).toHaveBeenCalledWith(
      'Restaurer une sauvegarde',
      'Restauration interrompue : 3 photo(s) restaurée(s). Restaurez à nouveau le même fichier pour terminer.',
    );
  });

  it('shows the toast when the restore fails', async () => {
    const ctx = await chooseBackup();
    const w = await stepPage(ctx);
    backend.backup.restore.mockRejectedValue(new Error('bad'));
    await radios(w)
      .find((r) => r.text() === 'Remplacer')!
      .trigger('click');
    await button(w, 'Restaurer une sauvegarde').trigger('click');
    await flushPromises();
    expect(showError).toHaveBeenCalled();
    expect(showInfo).not.toHaveBeenCalled();
  });

  it('offers the observatories in the last step when the backup has some, and reads them again after', async () => {
    const ctx = await chooseBackup(
      previewOf({ setups: [], hasSkyRegions: true, hasObservatories: true }),
    );
    expect(ctx.router.currentRoute.value.path).toBe('/settings/backup/restore/other');
    const w = await stepPage(ctx);
    const titles = w.findAll('.mob-row-title').map((r) => r.text());
    expect(titles).toEqual(['Régions du ciel enregistrées', 'Observatoires']);
    const box = w.findAll('[role="checkbox"]').find((c) => c.text() === 'Observatoires')!;
    expect(box.attributes('aria-checked')).toBe('true');
    backend.observatories.list.mockClear();
    await button(w, 'Restaurer une sauvegarde').trigger('click');
    await flushPromises();
    expect(backend.backup.restore).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ importObservatories: true }),
      expect.anything(),
    );
    expect(backend.observatories.list).toHaveBeenCalled();
  });

  it('sends no observatories when their row is unticked, and shows no row when the backup has none', async () => {
    const ctx = await chooseBackup(
      previewOf({ setups: [], hasSkyRegions: true, hasObservatories: true }),
    );
    const w = await stepPage(ctx);
    await w
      .findAll('[role="checkbox"]')
      .find((c) => c.text() === 'Observatoires')!
      .trigger('click');
    await button(w, 'Restaurer une sauvegarde').trigger('click');
    await flushPromises();
    expect(backend.backup.restore).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ importObservatories: false, importSkyRegions: true }),
      expect.anything(),
    );

    useRestore().reset();
    const none = await chooseBackup(previewOf({ setups: [], hasSkyRegions: true }));
    const v = await stepPage(none);
    expect(v.text()).not.toContain('Observatoires');
  });

  it('goes back to the backup page when a step is opened with no backup read', async () => {
    const { global, router } = app();
    await router.push('/settings/backup/restore/plans');
    mount(RestorePage, { global });
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/settings/backup');
  });

  it('shows the toast when the file cannot be read', async () => {
    backend.backup.preview.mockRejectedValue(new Error('bad'));
    pickFile.mockResolvedValue(new File(['x'], 'x.zip'));
    const { global, router } = app();
    const w = mount(BackupPage, { global });
    await flushPromises();
    await button(w, 'Choisir un fichier').trigger('click');
    await flushPromises();
    expect(showError).toHaveBeenCalled();
    expect(router.currentRoute.value.path).not.toContain('restore');
  });
});

describe('the privacy page', () => {
  it("shows the desktop's texts: local storage, then each feature that goes online", async () => {
    const { global } = app();
    const w = mount(PrivacyPage, { global });
    await flushPromises();
    expect(w.find('h1').text()).toBe('Confidentialité');
    expect(w.findAll('.mob-text-title').map((h) => h.text())).toEqual([
      'Solveur astrometry.net',
      "Calcul de l'horizon et de l'altitude",
      'Identification des astéroïdes, comètes et supernovae',
      'Horloge précise (info initialisation goto)',
      'Ciels partagés',
      "Partage d'une photo",
      'Journal des erreurs',
    ]);
    const texts = w.findAll('.mob-text').map((p) => p.text());
    expect(texts).toHaveLength(8);
    expect(texts[6]).toContain('mais jamais les coordonnées GPS');
    expect(texts[7]).toContain('Aucune donnée personnelle');
    expect(texts[0]).toContain('stockées localement sur votre appareil');
    expect(texts[1]).toContain('nova.astrometry.net');
    expect(texts[2]).toContain("seules fonctions qui envoient la position d'un lieu");
    expect(texts[3]).toContain('IMCCE SkyBoT');
    expect(texts[4]).toContain('pool.ntp.org');
    expect(texts[5]).toContain('Les coordonnées GPS enregistrées dans les images en sont retirées');
  });

  it('leaves out the IP geolocation block: the phone takes its position from the device', async () => {
    const { global } = app();
    const w = mount(PrivacyPage, { global });
    await flushPromises();
    expect(w.text()).not.toContain('ip-api.com');
  });
});

describe('the data credits page', () => {
  it("shows the desktop's sections, the online data with the line saying it is downloaded", async () => {
    const { global } = app();
    const w = mount(DataCreditsPage, { global });
    await flushPromises();
    expect(w.find('h1').text()).toBe('Crédits des données');
    expect(w.findAll('.mob-section-header').map((h) => h.text())).toEqual([
      'Catalogues',
      'Documents de référence',
      'Données en ligne',
    ]);
    expect(w.findAll('.mob-helper').map((p) => p.text())).toEqual([
      "Ces données ne sont pas incluses dans l'application : elles sont téléchargées depuis ces services quand vous calculez l'horizon d'un lieu.",
    ]);
    const names = w.findAll('.mob-credit > .mob-row-title').map((n) => n.text());
    expect(names).toHaveLength(13);
    expect(names).toContain('Stars — d3-celestial');
    expect(names).toContain('Finest NGC Chart/Log System');
    expect(names.slice(-2)).toEqual(['Peak names — OpenStreetMap', 'Elevation — Terrain Tiles']);
  });

  it('opens the links and the licences in the browser, and shows a licence without a page as a plain chip', async () => {
    const { global } = app();
    const w = mount(DataCreditsPage, { global });
    await flushPromises();
    const credit = (name: string) =>
      w.findAll('.mob-credit').find((c) => c.find('.mob-row-title').text() === name)!;

    const osm = credit('Peak names — OpenStreetMap');
    expect(osm.text()).toContain('© OpenStreetMap contributors');
    const [link, licence] = osm.findAll('.mob-credit-links a');
    expect(link.attributes('href')).toBe('https://www.openstreetmap.org/copyright');
    expect(link.text()).toBe('openstreetmap.org/copyright');
    expect(licence.classes()).toContain('mob-badge');
    expect(licence.text()).toBe('ODbL 1.0');
    expect(licence.attributes('href')).toBe('https://opendatacommons.org/licenses/odbl/1-0/');
    for (const a of w.findAll('.mob-credit a')) {
      expect(a.attributes('target')).toBe('_blank');
      expect(a.attributes('rel')).toBe('noopener noreferrer');
    }

    const boundaries = credit('Constellation boundaries');
    expect(boundaries.findAll('a')).toHaveLength(0);
    expect(boundaries.find('span.mob-badge').text()).toBe('Domaine public');

    const largePn = credit('Large PN Observing Atlas');
    expect(largePn.find('span.mob-badge').text()).toBe('Tous droits réservés');
    expect(largePn.text()).toContain('Source des grandes nébuleuses planétaires');

    expect(credit('Elevation — Terrain Tiles').find('.mob-badge').exists()).toBe(false);
  });
});
