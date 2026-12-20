import { describe, expect, it } from 'vitest';
import {
  codeFilesOf,
  createShown,
  framesOf,
  importersOf,
  importsOf,
  resolveImport,
  statesToReplay,
  textsIn,
} from '../journeys/lib/affected.mjs';

// A small phone app: two tab pages, a sheet over the first, a shared row, the map with a mode over it.
const at = 'apps/mobile/src/';
const sources: Record<string, string> = {
  [`${at}App.vue`]: `<template><IonApp><ion-router-outlet /></IonApp></template>`,
  [`${at}router.ts`]: `import TabsPage from './pages/TabsPage.vue';
const routes = [
  {
    path: '/tabs/',
    component: TabsPage,
    children: [
      { path: 'targets', component: () => import('./pages/TargetsPage.vue') },
      { path: 'plans', component: () => import('./pages/PlansPage.vue') },
    ],
  },
];`,
  [`${at}pages/TabsPage.vue`]: `<template><IonPage class="mob-tabs-page"><ion-tab-bar /></IonPage></template>`,
  [`${at}pages/TargetsPage.vue`]: `<script setup lang="ts">
import PhoneRow from '../components/PhoneRow.vue';
import { rank } from '@myastrosky/core/targets/rank';
import PickSheet from '../components/PickSheet.vue';
const Sheet = () => import('./targets/SortSheet.vue');
</script><template><IonPage><div class="mob-scroll" /></IonPage></template>`,
  [`${at}pages/targets/SortSheet.vue`]: `<script setup>import type { Sort } from '@myastrosky/core/targets/sort';</script><template><PhoneSheet>{{ t('targets.sort.label') }}</PhoneSheet></template>`,
  [`${at}pages/PlansPage.vue`]: `<script setup>import PhoneRow from '../components/PhoneRow.vue';</script><template><IonPage>{{ t('plans.label') }}</IonPage></template>`,
  [`${at}pages/SkyPage.vue`]: `<script setup>import Draw from './sky/Draw.vue';</script><template><IonPage class="mob-sky" /></template><style>.mob-sky { top: 0; }</style>`,
  [`${at}pages/sky/Draw.vue`]: `<template><Teleport to="#map"><p class="mob-draw" /></Teleport></template>`,
  [`${at}components/PhoneRow.vue`]: `<script setup>import { vPiece } from '../piece';</script><template><IonItem class="mob-row" /></template>`,
  [`${at}components/PhoneSheet.vue`]: `<template><IonModal class="mob-sheet" /></template>`,
  [`${at}components/PickSheet.vue`]: `<template><PhoneSheet><p class="mob-pick" /></PhoneSheet></template>`,
  [`${at}piece.ts`]: `export const vPiece = {};`,
  'packages/core/src/targets/rank.ts': `export * from './sort';\nimport { ref } from 'vue';`,
  'packages/core/src/targets/sort.ts': `export type Sort = string;`,
  [`${at}theme/phone-components.css`]: `:root { --gap: 4px; --ion-font: a; }
ion-item.mob-row { margin: var(--gap); }
.mob-row:active { color: red; }
.mob-pick { color: blue; }
@media (orientation: landscape) { .mob-tabs-page .mob-scroll { width: 500px; } }`,
  [`${at}composables/useConfirm.ts`]: `const a = await alertController.create({});`,
  'packages/core/src/i18n/fr.ts': `const fr = {
  targets: {
    sort: {
      label: 'Trier',
    },
  },
  plans: {
    label: 'Plans',
  },
};`,
};
const files = Object.keys(sources);
const exists = (f: string) => f in sources;
const read = (f: string) => sources[f] ?? '';
const importers = importersOf(files, read, exists);
const css = `${at}theme/phone-components.css`;

const base = [
  { id: 'targets', code: `${at}pages/TargetsPage.vue:420` },
  { id: 'targets.sort', from: 'targets', code: 'SortSheet.vue' },
  { id: 'plans', code: `${at}pages/PlansPage.vue` },
  { id: 'sky', code: 'SkyPage.vue' },
  { id: 'sky.draw', from: 'targets', code: 'Draw.vue' },
  { id: 'gallery', code: `${at}pages/gallery/` },
];
type State = { id: string; from?: string; code: string; orientation?: string };
const states: State[] = [
  ...base,
  ...base.map((s) => ({ ...s, id: `${s.id}~paysage`, orientation: 'landscape' })),
];
const byId = new Map(states.map((s) => [s.id, s]));
/** What is found when these files, as they are now, were otherwise before (null: they did not exist). */
const pick = (was: Record<string, string | null>, options: object = {}) =>
  statesToReplay({
    app: 'phone',
    states,
    byId,
    changed: Object.keys(was),
    files,
    importers,
    read,
    before: (f: string) => was[f] ?? null,
    ...options,
  });
const upright = (found: { ids: string[] }) => found.ids.filter((id) => !id.includes('~'));
const sideways = (found: { ids: string[] }) => found.ids.filter((id) => id.includes('~'));

describe('the states a change can alter', () => {
  it('reads every kind of import line', () => {
    expect(importsOf(sources['apps/mobile/src/pages/TargetsPage.vue'])).toEqual([
      '../components/PhoneRow.vue',
      '@myastrosky/core/targets/rank',
      '../components/PickSheet.vue',
      './targets/SortSheet.vue',
    ]);
    expect(importsOf(`export * from './sort';\nimport 'x.css';\n@import url("a.css");`)).toEqual([
      'x.css',
      './sort',
      'a.css',
    ]);
  });

  it('resolves relative names, the shared packages and the icons, and leaves libraries out', () => {
    const from = 'apps/mobile/src/pages/TargetsPage.vue';
    expect(resolveImport('../piece', 'apps/mobile/src/components/PhoneRow.vue', exists)).toBe(
      'apps/mobile/src/piece.ts',
    );
    expect(resolveImport('@myastrosky/core/targets/rank', from, exists)).toBe(
      'packages/core/src/targets/rank.ts',
    );
    expect(resolveImport('vue', from, exists)).toBeNull();
  });

  it('finds the files a state names, by path, by bare name, as a folder, with a function after them', () => {
    const all = [
      ...files,
      'apps/mobile/src/pages/gallery/A.vue',
      'apps/mobile/src/composables/useConfirm.ts',
    ];
    expect(codeFilesOf(states[1], all, 'apps/mobile/src/')).toEqual([
      'apps/mobile/src/pages/targets/SortSheet.vue',
    ]);
    expect(codeFilesOf(states[5], all, 'apps/mobile/src/')).toEqual([
      'apps/mobile/src/pages/gallery/A.vue',
    ]);
    expect(
      codeFilesOf(
        { code: 'apps/mobile/src/composables/useConfirm.ts (confirmX)' },
        all,
        'apps/mobile/src/',
      ),
    ).toEqual(['apps/mobile/src/composables/useConfirm.ts']);
  });

  it('lists the screens drawn with a changed component, upright and sideways', () => {
    const row = pick({ [`${at}components/PhoneRow.vue`]: '<template><p /></template>' });
    expect(upright(row)).toEqual(['targets', 'plans']);
    expect(sideways(row)).toEqual(['targets~paysage', 'plans~paysage']);
    expect(row.by.get('plans')).toEqual([`${at}components/PhoneRow.vue`]);
    // A sheet that is a state of its own: that state, not the page that can open it.
    expect(upright(pick({ [`${at}pages/targets/SortSheet.vue`]: null }))).toEqual(['targets.sort']);
    // Marks, comments and layout draw the same screen.
    const marked = read(`${at}components/PhoneRow.vue`).replace(
      '<IonItem',
      `<IonItem v-piece="'row'"`,
    );
    expect(pick({ [`${at}components/PhoneRow.vue`]: marked }).ids).toEqual([]);
  });

  it('counts the page a mode is drawn over, and the page around the tabs', () => {
    const frames = framesOf(`${at}router.ts`, read(`${at}router.ts`), exists);
    expect(frames.get(`${at}pages/PlansPage.vue`)).toBe(`${at}pages/TabsPage.vue`);
    expect(upright(pick({ [`${at}pages/TabsPage.vue`]: '<template><p /></template>' }))).toEqual([
      'targets',
      'plans',
    ]);
    // Reached from the targets, drawn over the map.
    expect(upright(pick({ [`${at}pages/SkyPage.vue`]: '<template><p /></template>' }))).toEqual([
      'sky',
      'sky.draw',
    ]);
    expect(upright(pick({ [`${at}pages/sky/Draw.vue`]: null }))).toEqual(['sky.draw']);
    expect(upright(pick({ [`${at}App.vue`]: '<template><p /></template>' }))).toHaveLength(6);
  });

  it('lists the screens a changed style rule is on, and those only', () => {
    const was = (from: string, to: string) => pick({ [css]: read(css).replace(from, to) });
    const row = was('margin: var(--gap)', 'margin: 0');
    expect(upright(row)).toEqual(['targets', 'plans']);
    expect(row.by.get('plans')).toEqual(['ion-item.mob-row (phone-components.css)']);
    expect(row.untold).toEqual([]);
    // A rule for the phone held sideways; a variable, through the rules using it; a component's own style.
    expect(was('500px', '400px').ids).toEqual(['targets~paysage']);
    expect(upright(was('--gap: 4px', '--gap: 2px'))).toEqual(['targets', 'plans']);
    expect(
      upright(
        pick({ [`${at}pages/SkyPage.vue`]: read(`${at}pages/SkyPage.vue`).replace('0;', '1px;') }),
      ),
    ).toEqual(['sky', 'sky.draw']);
    // Ionic's variables are used by its own components, everywhere.
    expect(upright(was('--ion-font: a', '--ion-font: b'))).toHaveLength(6);
    // A comment changes nothing.
    expect(was(':root', '/* why */ :root')).toMatchObject({ ids: [], untold: [] });
  });

  it('says what it cannot place, and never lists it as found', () => {
    const was = (from: string, to: string) => pick({ [css]: read(css).replace(from, to) });
    const only = (found: { ids: string[]; untold: string[] }) => {
      expect(found.ids).toEqual([]);
      expect(found.untold).toHaveLength(1);
      return found.untold[0];
    };
    expect(only(was('color: red', 'color: blue'))).toContain('only while pressed');
    expect(only(was(':root', '.ion-page { top: 0; } :root'))).toContain(
      'no source writes the names',
    );
    expect(only(pick({ [`${at}composables/useConfirm.ts`]: 'old' }))).toContain(
      'no screen of the map',
    );
    const swapped = read(css).replace(
      /(ion-item.mob-row \{[^}]*\})\n(\.mob-row:active \{[^}]*\})/,
      '$2\n$1',
    );
    expect(only(pick({ [css]: swapped }))).toContain('the order of the rules');
    // Logic is told apart, a state that names no code too; the rest of the repository is nobody's screen.
    const rest = pick({ [`${at}piece.ts`]: 'old', 'server/a.ts': 'old', 'docs/a.md': 'old' });
    expect(rest).toMatchObject({ ids: [], untold: [], logic: [`${at}piece.ts`] });
    expect(rest.unknown).toEqual(['gallery', 'gallery~paysage']);
  });

  it('follows a text by its whole key', () => {
    const fr = 'packages/core/src/i18n/fr.ts';
    expect([...textsIn(fr, read(fr)).keys()]).toEqual(['targets.sort.label', 'plans.label']);
    expect([
      ...textsIn('a/i18n/mobile/fr.ts', `const a = {\n  sky: {\n    x:\n      'y',\n  },\n};`),
    ]).toEqual([['mobile.sky.x', "'y',"]]);
    expect(upright(pick({ [fr]: read(fr).replace("'Trier'", "'Tri'") }))).toEqual(['targets.sort']);
  });

  it('is narrowed and completed by what the board of a state shows', () => {
    const chain = (s: State) => (s.from ? [byId.get(s.from)!, s] : [s]);
    const boards: Record<string, { names: Set<string>; sheets: number }> = {
      targets: { names: new Set(), sheets: 0 },
      'targets~paysage': { names: new Set(), sheets: 1 },
      plans: { names: new Set(['targets.sort.label']), sheets: 1 },
    };
    const { shown } = createShown({
      app: 'phone',
      states,
      chain,
      files,
      importers,
      read,
      boardOf: (s: State) => boards[s.id] ?? null,
    });
    const has = (id: string, f: string) => shown(byId.get(id)!).has(`${at}${f}`);
    // A sheet the page can open: there where a board shows one open, or where no board tells.
    expect(has('targets', 'components/PickSheet.vue')).toBe(false);
    expect(has('targets~paysage', 'components/PickSheet.vue')).toBe(true);
    // A text on the board that nothing else writes.
    expect(has('plans', 'pages/targets/SortSheet.vue')).toBe(true);
    expect(has('plans~paysage', 'pages/targets/SortSheet.vue')).toBe(false);
  });
});
