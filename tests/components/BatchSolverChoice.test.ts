import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick, reactive } from 'vue';
import type { SolverAvailability } from '@myastrosky/core/domain/settings';
import type { BatchItem } from '../../src/batch-types';
import { makeItem } from '../helpers/batch-item';

/** "Résoudre avec": the method of one photo, of several, and shown on each photo's row. */

vi.mock('../../src/dso-editor', () => ({ openDSOEditModal: vi.fn() }));
vi.mock('../../src/i18n', () => ({
  t: (key: string, params?: Record<string, string>) =>
    params ? `${key}|${Object.values(params).join(',')}` : key,
}));
vi.mock('../../src/toast', () => ({ showToast: vi.fn(), showErrorToast: vi.fn() }));
vi.mock('../../src/api', () => ({ reuseAstrometrySubmission: vi.fn() }));
vi.mock('../../src/wcs-load-flow', () => ({
  noSolutionMessage: vi.fn(),
  readWcsFileForPhoto: vi.fn(),
}));
vi.mock('../../src/wcs-dialogs', () => ({ showFitsHeaders: vi.fn() }));
vi.mock('../../src/stores/canvas', () => ({ useCanvasStore: () => ({ overlay: null }) }));
vi.mock('../../src/lazy-image', () => ({ generateThumbnail: async () => '' }));
vi.mock('@myastrosky/app-state/stores/settings', () => ({
  useSettingsStore: () => ({ serverSettings: null }),
}));
vi.mock('@myastrosky/app-state/stores/observatories', () => ({
  useObservatoriesStore: () => ({ observatories: [], ensureLoaded: async () => undefined }),
}));

import BatchPhotoDetail from '../../src/components/modals/BatchPhotoDetail.vue';
import BatchListRow from '../../src/components/modals/BatchListRow.vue';
import BatchMultiEdit from '../../src/components/modals/BatchMultiEdit.vue';

const ALL: SolverAvailability = { seiza: true, astap: true, solveField: false, astrometry: true };
const HINT = {
  targetText: 'M31',
  target: { ra: 10.68, dec: 41.27 },
  focal: '1000',
  pixel: '3.76',
} as BatchItem['hint'];

function detail(overrides: Partial<BatchItem>, solverAvailability = ALL) {
  const item = reactive(makeItem(overrides));
  const w = mount(BatchPhotoDetail, {
    props: { item, solverAvailability, knownFilterMap: new Map(), gearSetups: [] },
    global: { stubs: { MetadataEditorPanel: true, BatchSolveStatus: true } },
  });
  const row = (solver: string) => w.find(`[data-test="solver-${solver}"]`);
  const radio = (solver: string) => row(solver).find('input');
  const solve = w.find('[data-test="solve-this"]');
  return { w, item, row, radio, solve };
}
const isOn = (r: { element: Element }) => (r.element as HTMLInputElement).checked;
const isOff = (r: { attributes: (n: string) => string | undefined }) =>
  r.attributes('disabled') !== undefined;

describe('the solvers of a photo', () => {
  it('shows one chosen, each with where it runs, and one button that solves with it', async () => {
    const { w, item, row, radio, solve } = detail({ solver: 'seiza', hint: HINT });
    expect(isOn(radio('seiza'))).toBe(true);
    expect(isOn(radio('astrometry'))).toBe(false);
    expect(row('astap').text()).toContain('batch.groupLocal');
    expect(row('astrometry').text()).toContain('batch.whereOnline');
    expect(row('solve-field').exists()).toBe(false);

    await radio('astrometry').setValue(true);
    expect(item.solver).toBe('astrometry');
    expect(w.emitted('solve')).toBeUndefined();
    await solve.trigger('click');
    expect(w.emitted('solve')).toHaveLength(1);
  });

  it('says what Seiza still needs, and greys the button out until it has it', async () => {
    const { item, row, solve } = detail({ solver: 'seiza' });
    expect(row('seiza').text()).toContain('batch.hintNeeded');
    expect(isOff(solve)).toBe(true);
    Object.assign(item.hint, HINT);
    await nextTick();
    expect(row('seiza').find('[data-test="solver-reason"]').exists()).toBe(false);
    expect(isOff(solve)).toBe(false);
  });

  it('has none chosen when this computer has no solver: online is the user’s choice', async () => {
    const { row, radio, solve } = detail(
      { solver: null },
      { seiza: false, astap: false, solveField: false, astrometry: true },
    );
    expect(row('seiza').text()).toContain('batch.noStarFile');
    expect(isOff(radio('seiza'))).toBe(true);
    expect(isOn(radio('astrometry'))).toBe(false);
    expect(isOff(solve)).toBe(true);
    await radio('astrometry').setValue(true);
    expect(isOff(solve)).toBe(false);
  });

  it('greys astrometry.net out without its key', () => {
    const { row, radio } = detail({ solver: 'seiza' }, { ...ALL, astrometry: false });
    expect(row('astrometry').text()).toContain('modal.solverNoApiKey');
    expect(isOff(radio('astrometry'))).toBe(true);
  });

  it('does not send again a photo astrometry.net goes on with, but another solver can take it', async () => {
    const { w, row, radio, solve } = detail({
      status: 'unfinished',
      solver: 'astrometry',
      online: { submissionId: 42, sentAt: 'x', fits: false },
    });
    expect(w.find('[data-test="method-fetch"]').exists()).toBe(true);
    expect(row('astrometry').text()).toContain('batch.onlineRunning');
    expect(isOff(radio('astrometry'))).toBe(true);
    expect(isOff(solve)).toBe(true);
    await radio('astap').setValue(true);
    expect(isOff(solve)).toBe(false);
  });

  it('ticks the solver that placed the photo, and takes its placement off there', async () => {
    const { item, row, radio, solve } = detail({
      status: 'success',
      placedBy: 'local',
      solver: 'astap',
    });
    expect(row('astap').text()).toContain('✓ ASTAP');
    expect(row('astrometry').text()).not.toContain('✓');
    for (const s of ['seiza', 'astap', 'astrometry']) expect(isOff(radio(s))).toBe(true);
    expect(isOff(solve)).toBe(true);
    await row('astap').find('button').trigger('click');
    expect(item.status).toBe('pending');
    expect(item.solver).toBe('astap');
  });
});

describe('the method on a photo’s row', () => {
  const row = (overrides: Partial<BatchItem>, ready = true) =>
    mount(BatchListRow, { props: { item: makeItem(overrides), selected: false, ready } });

  it('names the solver, or says to choose one', () => {
    expect(row({ solver: 'seiza' }).find('[data-test="row-solver"]').text()).toBe('Seiza');
    expect(row({ solver: 'astrometry' }).find('[data-test="row-solver"]').text()).toBe(
      'astrometry.net',
    );
    const none = row({ solver: null }, false);
    expect(none.find('[data-test="row-solver"]').text()).toBe('batch.methodToChoose');
    expect(none.text()).toContain('batch.chipIncomplete');
  });

  it('names none for a photo placed by hand', () => {
    const placed = row({ status: 'success', placedBy: 'hand' });
    expect(placed.find('[data-test="row-solver"]').exists()).toBe(false);
  });
});

describe('the solver of several photos', () => {
  let items: BatchItem[];
  const edit = (has = ALL) =>
    mount(BatchMultiEdit, {
      props: { items, gearSetups: [], knownLabels: [], solverAvailability: has },
    }).find('[data-test="multi-solver"]');
  beforeEach(() => {
    items = reactive([
      makeItem({ id: 'a', solver: 'seiza' }),
      makeItem({ id: 'b', solver: 'astrometry' }),
      makeItem({ id: 'c', solver: 'astap', status: 'success', placedBy: 'local' }),
    ]) as BatchItem[];
  });

  it('says they differ, then gives the one chosen to every photo still to solve', async () => {
    const select = edit();
    expect(select.find('option[disabled]').text()).toBe('batch.mixedValues');
    expect(select.findAll('option:not([disabled])').map((o) => o.text())).toEqual([
      'batch.solverHere|Seiza',
      'batch.solverHere|ASTAP',
      'batch.solverOnline|astrometry.net',
    ]);
    await select.setValue('seiza');
    expect(items.map((i) => i.solver)).toEqual(['seiza', 'seiza', 'astap']);
    expect((select.element as HTMLSelectElement).value).toBe('seiza');
    expect(items.every((i) => i.saveState === 'new')).toBe(true);
  });

  it('asks to choose when none has a method', () => {
    for (const i of items) i.solver = null;
    const select = edit({ seiza: false, astap: false, solveField: false, astrometry: true });
    expect(select.find('option[disabled]').text()).toBe('batch.methodToChoose');
    expect(select.findAll('option:not([disabled])')).toHaveLength(1);
  });

  it('is greyed out when every photo is placed', () => {
    items = [items[2]];
    expect(edit().attributes('disabled')).toBeDefined();
    expect(edit().find('option[disabled]').text()).toBe('—');
  });
});
