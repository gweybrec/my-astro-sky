import { describe, expect, it } from 'vitest';
import {
  codeFilesOf,
  importersOf,
  keysOfDiff,
  importsOf,
  ownFilesOf,
  resolveImport,
  statesToReplay,
} from '../journeys/lib/affected.mjs';

// A small phone app: two pages, a sheet over the first, a shared component and a core function.
const sources: Record<string, string> = {
  'apps/mobile/src/pages/TargetsPage.vue': `<script setup lang="ts">
import PhoneRow from '../components/PhoneRow.vue';
import { rank } from '@myastrosky/core/targets/rank';
const Sheet = () => import('./targets/SortSheet.vue');
</script>`,
  'apps/mobile/src/pages/targets/SortSheet.vue': `<script setup>import type { Sort } from '@myastrosky/core/targets/sort';</script><template>{{ t('targets.sort.label') }}</template>`,
  'apps/mobile/src/pages/PlansPage.vue': `<script setup>import PhoneRow from '../components/PhoneRow.vue';</script>`,
  'apps/mobile/src/components/PhoneRow.vue': `<script setup>import { vPiece } from '../piece';</script>`,
  'apps/mobile/src/piece.ts': `export const vPiece = {};`,
  'packages/core/src/targets/rank.ts': `export * from './sort';\nimport { ref } from 'vue';`,
  'packages/core/src/targets/sort.ts': `export type Sort = string;`,
  'apps/mobile/src/theme/phone-components.css': `@import './tokens.css';`,
  'apps/mobile/src/composables/useConfirm.ts': `const a = await alertController.create({});`,
  'packages/core/src/i18n/fr.ts': `export default {};`,
};
const files = Object.keys(sources);
const exists = (f: string) => f in sources;
const importers = importersOf(files, (f: string) => sources[f], exists);

const states = [
  { id: 'targets', code: 'apps/mobile/src/pages/TargetsPage.vue:420' },
  { id: 'targets.sort', from: 'targets', code: 'SortSheet.vue' },
  { id: 'plans', code: 'apps/mobile/src/pages/PlansPage.vue' },
  { id: 'gallery', code: 'apps/mobile/src/pages/gallery/' },
];
const byId = new Map(states.map((s) => [s.id, s]));
const read = (f: string) => sources[f] ?? '';
const pick = (changed: string[], keys: string[] = []) =>
  statesToReplay({
    app: 'phone',
    states,
    byId,
    changed,
    files,
    importers,
    read,
    keysOf: () => keys,
  });

describe('the states a change can alter', () => {
  it('reads every kind of import line', () => {
    expect(importsOf(sources['apps/mobile/src/pages/TargetsPage.vue'])).toEqual([
      '../components/PhoneRow.vue',
      '@myastrosky/core/targets/rank',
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
    expect(codeFilesOf(states[3], all, 'apps/mobile/src/')).toEqual([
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

  it('replays the screens that import a changed file, not the sheets over them', () => {
    // The sheet's own file: the sheet, and the page that holds it.
    expect(pick(['apps/mobile/src/pages/targets/SortSheet.vue']).ids).toEqual([
      'targets',
      'targets.sort',
    ]);
    // A shared component: every page that shows it, with what reached it.
    const row = pick(['apps/mobile/src/components/PhoneRow.vue']);
    expect(row.ids).toEqual(['targets', 'plans']);
    expect(row.by.get('plans')).toEqual(['apps/mobile/src/components/PhoneRow.vue']);
  });

  it('follows a state drawn by no component of its own to the page it is reached from', () => {
    const zoomed = { id: 'zoomed', from: 'targets.sort', code: 'useConfirm.ts' };
    expect(ownFilesOf([states[0], states[1], zoomed], files, 'apps/mobile/src/')).toEqual([
      'apps/mobile/src/composables/useConfirm.ts',
      'apps/mobile/src/pages/targets/SortSheet.vue',
    ]);
  });

  it('replays only for a change of the UI; every state for a shared style', () => {
    // Logic, server, build, journeys, docs: nothing.
    for (const f of [
      'docs/dev/architecture.md',
      'server/routes/targets.ts',
      'tests/journeys/lib/steps.mjs',
      'tests/journeys/maps/phone.mjs',
      'apps/mobile/src/main.ts',
      'apps/mobile/vite.config.ts',
      'package.json',
      'packages/core/src/targets/sort.ts',
    ])
      expect(pick([f]).ids).toEqual([]);
    // Code that builds the screen (an Ionic dialog) is UI.
    expect(pick(['apps/mobile/src/composables/useConfirm.ts']).ids).toEqual([]);
    // A shared style: every state.
    const all = pick(['apps/mobile/src/theme/phone-components.css']);
    expect(all.everything).toBe(true);
    expect(all.ids).toHaveLength(states.length);
    // A state that names no code is counted, not replayed.
    expect(pick(['apps/mobile/src/components/PhoneRow.vue']).unknown).toEqual(['gallery']);
  });

  it('replays the screens using a changed text', () => {
    const diff = ["-    label: 'Trier',", "+    label: 'Trier par',", '+++ b/fr.ts'].join('\n');
    expect(keysOfDiff(diff)).toEqual(['label']);
    expect(pick(['packages/core/src/i18n/fr.ts'], ['label']).ids).toEqual([
      'targets',
      'targets.sort',
    ]);
    expect(pick(['packages/core/src/i18n/fr.ts'], ['other']).ids).toEqual([]);
  });
});
