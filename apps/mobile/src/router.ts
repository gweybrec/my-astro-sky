import { createRouter, createWebHistory } from '@ionic/vue-router';
import type { RouteRecordRaw } from 'vue-router';
import TabsPage from './pages/TabsPage.vue';

// The five top-level tabs, in the order of the tab bar. A screen opened from a tab is added under it by the
// card that builds that screen.
const routes: RouteRecordRaw[] = [
  { path: '/', redirect: '/tabs/sky' },
  {
    path: '/tabs/',
    component: TabsPage,
    children: [
      { path: '', redirect: '/tabs/sky' },
      { path: 'sky', component: () => import('./pages/SkyPage.vue') },
      { path: 'gallery', component: () => import('./pages/GalleryPage.vue') },
      { path: 'targets', component: () => import('./pages/TargetsPage.vue') },
      { path: 'plans', component: () => import('./pages/PlansPage.vue') },
      { path: 'settings', component: () => import('./pages/SettingsPage.vue') },
    ],
  },
  // The pages pushed from the Ciel tab: full screen, without the tab bar (boards "Ciel, recherche", "Ciel, ordre
  // d'affichage").
  { path: '/sky/search', component: () => import('./pages/SkySearchPage.vue') },
  { path: '/sky/draw-order', component: () => import('./pages/SkyDrawOrderPage.vue') },
  // A deep-sky object's corrections, from its sheet on the map (board "Objet, modifier").
  { path: '/sky/object/:id/edit', component: () => import('./pages/sky/ObjectEditPage.vue') },
  // The pages pushed from the Réglages tab: full screen, without the tab bar (boards "Réglages, setups", "Équipement,
  // modifier le setup", "Réglages, lieu d'observation", "Réglages, exporter et importer").
  // The pages pushed from the Galerie tab: full screen, without the tab bar (boards "Importer des photos" and
  // "Photo, détail").
  { path: '/gallery/import', component: () => import('./pages/ImportPhotosPage.vue') },
  { path: '/gallery/photo/:id', component: () => import('./pages/PhotoPage.vue') },
  { path: '/gallery/photo/:id/edit', component: () => import('./pages/PhotoEditPage.vue') },
  // A photo not stored yet: its placement methods and metadata (boards "Photo à ajouter", "…, placée").
  { path: '/gallery/pending/:id', component: () => import('./pages/PendingPhotoPage.vue') },
  // The identifications of a solved photo and "Ajouter un point d'intérêt" (boards "Identifier un astéroïde",
  // "Identifier des supernovae", "Identifier des comètes", "Ajouter un point d'intérêt", "Types de points d'intérêt").
  {
    path: '/gallery/photo/:id/identify/asteroid',
    component: () => import('./pages/identify/IdentifyAsteroidPage.vue'),
  },
  {
    path: '/gallery/photo/:id/identify/supernova',
    component: () => import('./pages/identify/IdentifySupernovaPage.vue'),
  },
  {
    path: '/gallery/photo/:id/identify/comet',
    component: () => import('./pages/identify/IdentifyCometPage.vue'),
  },
  { path: '/gallery/photo/:id/poi', component: () => import('./pages/identify/PoiAddPage.vue') },
  { path: '/gallery/poi-types', component: () => import('./pages/PoiTypesPage.vue') },
  // A waiting photo placed by naming 2 or 3 of its stars (board "Identifier les étoiles").
  { path: '/gallery/identify/:id', component: () => import('./pages/IdentifyStarsPage.vue') },
  { path: '/gallery/reuse/:id', component: () => import('./pages/ReuseSolutionPage.vue') },
  // The page pushed from the Cibles tab: full screen, without the tab bar (board "Cibles, régions du ciel").
  { path: '/targets/regions', component: () => import('./pages/RegionsPage.vue') },
  { path: '/targets/:dsoId', component: () => import('./pages/TargetDetailPage.vue') },
  // The pages pushed from the Plans tab: full screen, without the tab bar (boards "Détail du plan" and "Plan, détail d'une cible").
  { path: '/plans/:id', component: () => import('./pages/PlanDetailPage.vue') },
  // The Cibles list and target page opened from a plan's plus, adding to that plan (boards "Plan, ajouter une cible").
  { path: '/plans/:id/targets', component: () => import('./pages/TargetsPage.vue') },
  {
    path: '/plans/:id/targets/:dsoId',
    component: () => import('./pages/TargetDetailPage.vue'),
  },
  // A mosaic of a plan (board "Plan, détail d'une mosaïque"), before the entries' path that would take "mosaics".
  {
    path: '/plans/:id/mosaics/:mosaicId',
    component: () => import('./pages/PlanMosaicPage.vue'),
  },
  { path: '/plans/:id/:entryId', component: () => import('./pages/PlanEntryPage.vue') },
  { path: '/settings/setups', component: () => import('./pages/SetupsPage.vue') },
  { path: '/settings/setups/:id', component: () => import('./pages/SetupEditPage.vue') },
  { path: '/settings/gear/:type', component: () => import('./pages/gear/GearManagePage.vue') },
  { path: '/settings/gear/:type/new', component: () => import('./pages/gear/GearAddPage.vue') },
  // The observatories (boards "Réglages, observatoires", "Observatoire, modifier", "…, info initialisation goto").
  { path: '/settings/location', redirect: '/settings/observatories' },
  { path: '/settings/observatories', component: () => import('./pages/ObservatoriesPage.vue') },
  {
    path: '/settings/observatories/:id/goto',
    component: () => import('./pages/GotoInitPage.vue'),
  },
  {
    path: '/settings/observatories/:id',
    component: () => import('./pages/ObservatoryEditPage.vue'),
  },
  { path: '/settings/statistics', component: () => import('./pages/StatisticsPage.vue') },
  {
    path: '/settings/statistics/:catalog',
    component: () => import('./pages/StatisticsCatalogPage.vue'),
  },
  {
    path: '/settings/astrometry-key',
    component: () => import('./pages/AstrometryKeyPage.vue'),
  },
  { path: '/settings/backup', component: () => import('./pages/BackupPage.vue') },
  // The steps of a restore (boards "Restaurer, photos", "…, setups", "…, plans", "…, le reste"), one page each.
  {
    path: '/settings/backup/restore/:step(photos|setups|plans|other)',
    component: () => import('./pages/RestorePage.vue'),
  },
  // The shared skies (boards "Ciels visités", "Ouvrir un ciel partagé…") and "Partager mon ciel".
  { path: '/settings/shared-skies', component: () => import('./pages/SharedSkiesPage.vue') },
  { path: '/settings/shared-skies/share', component: () => import('./pages/ShareSkyPage.vue') },
  { path: '/settings/delete', component: () => import('./pages/DeleteDataPage.vue') },
  { path: '/settings/display', component: () => import('./pages/DisplaySettingsPage.vue') },
  { path: '/settings/about', component: () => import('./pages/AboutPage.vue') },
  { path: '/settings/privacy', component: () => import('./pages/PrivacyPage.vue') },
  { path: '/settings/credits', component: () => import('./pages/DataCreditsPage.vue') },
];

// The gallery of the shared components, for the checks: development builds and the alignment check's build (mode
// "check") only. Both conditions are replaced at build time, so the page and its route are not in the app's bundle.
if (import.meta.env.DEV || import.meta.env.MODE === 'check') {
  routes.push({
    path: '/dev/components',
    component: () => import('./pages/DevComponentsPage.vue'),
  });
}

export default createRouter({ history: createWebHistory(import.meta.env.BASE_URL), routes });
