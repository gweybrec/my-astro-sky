import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import ImportModal from '../../src/components/modals/ImportModal.vue';
import { showToast } from '../../src/toast';

const api = vi.hoisted(() => ({
  importPreview: vi.fn(),
  importData: vi.fn(),
  exportData: vi.fn(),
  getPhotos: vi.fn(),
}));

vi.mock('../../src/i18n', () => ({
  t: (key: string) =>
    key === 'settings.importSetupWithPlan'
      ? `with plan {name}`
      : key === 'settings.importFailedItems'
        ? 'failed: {names}'
        : key,
}));
vi.mock('../../src/api', () => api);
vi.mock('../../src/toast', () => ({ showToast: vi.fn() }));
vi.mock('../../src/dso-catalog', () => ({ reloadUserOverrides: vi.fn() }));
vi.mock('../../src/stores/photos', () => ({
  usePhotosStore: () => ({ placedPhotos: [], syncFromOverlay: vi.fn() }),
}));
vi.mock('../../src/stores/canvas', () => ({
  useCanvasStore: () => ({ overlay: null, skyMap: null, gallery: null }),
}));
vi.mock('../../src/stores/shortcuts', () => ({
  useShortcutsStore: () => ({ importJSON: vi.fn() }),
}));
vi.mock('@myastrosky/app-state/stores/poi-categories', () => ({
  usePoiCategoriesStore: () => ({ load: vi.fn() }),
}));
vi.mock('@myastrosky/app-state/stores/sky-regions', () => ({
  useSkyRegionsStore: () => ({ load: vi.fn() }),
}));

/** One plan per setup state: none, identical, different. */
const PREVIEW = {
  hasMetadata: false,
  photos: 0,
  hasDsoOverrides: false,
  hasCustomGear: false,
  hasSetups: true,
  hasPoiCategories: false,
  hasSkyRegions: false,
  hasPlans: true,
  hasShortcuts: false,
  images: [],
  plans: [
    { id: 'plan-a', name: 'Plan A', exists: false, setupId: 'setup-new' },
    { id: 'plan-b', name: 'Plan B', exists: false, setupId: 'setup-same' },
    { id: 'plan-c', name: 'Plan C', exists: false, setupId: 'setup-diff' },
  ],
  setups: [
    { id: 'setup-new', name: 'New rig', exists: false, conflict: 'none' },
    {
      id: 'setup-same',
      name: 'Same rig',
      exists: true,
      conflict: 'identical',
      localId: 'setup-same',
    },
    {
      id: 'setup-diff',
      name: 'Diff rig',
      exists: true,
      conflict: 'different',
      localId: 'local-diff',
    },
  ],
  gear: [],
};

async function openDialog(): Promise<VueWrapper> {
  api.importPreview.mockResolvedValue(PREVIEW);
  api.importData.mockResolvedValue({ imported: 0, skipped: 0 });
  api.getPhotos.mockResolvedValue([]);
  const wrapper = mount(ImportModal);
  const input = wrapper.find('input[type="file"]');
  Object.defineProperty(input.element, 'files', {
    value: [new File(['zip'], 'backup.zip')],
    configurable: true,
  });
  await input.trigger('change');
  await flushPromises();
  return wrapper;
}

const setupRow = (w: VueWrapper, name: string) =>
  w.findAll('[data-test="import-setup-row"]').find((r) => r.text().includes(name))!;
const radioFor = (w: VueWrapper, name: string, choice: string) =>
  setupRow(w, name).find(`input[type="radio"][value="${choice}"]`);
const confirmButton = (w: VueWrapper) => w.find('.btn-confirm');
const planCheckbox = (w: VueWrapper, name: string) =>
  w
    .findAll('.import-col')[0]
    .findAll('.export-photo-row')
    .find((r) => r.text().includes(name))!
    .find('input');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('ImportModal setups', () => {
  it('shows a setup that a ticked plan needs as ticked and locked, with the plan named', async () => {
    const w = await openDialog();
    const row = setupRow(w, 'New rig');
    const box = row.find('input').element as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(box.disabled).toBe(true);
    expect(row.find('[data-test="import-setup-with-plan"]').text()).toBe('with plan Plan A');

    // Unticking the plan releases the setup.
    await planCheckbox(w, 'Plan A').setValue(false);
    const released = setupRow(w, 'New rig');
    expect((released.find('input').element as HTMLInputElement).disabled).toBe(false);
    expect(released.find('[data-test="import-setup-with-plan"]').exists()).toBe(false);
  });

  it('marks an identical setup as already present, with nothing to tick', async () => {
    const w = await openDialog();
    const row = setupRow(w, 'Same rig');
    expect(row.find('[data-test="import-setup-identical"]').text()).toBe(
      'settings.importSetupIdentical',
    );
    const box = row.find('input').element as HTMLInputElement;
    expect(box.disabled).toBe(true);
    expect(box.checked).toBe(false);
    expect(row.find('[data-test="import-setup-choice"]').exists()).toBe(false);
  });

  it('offers two radio buttons for a different setup, and disables the confirm button until one is chosen', async () => {
    const w = await openDialog();
    const choice = setupRow(w, 'Diff rig').find('[data-test="import-setup-choice"]');
    const radios = () => choice.findAll('input[type="radio"]');
    expect(radios().map((r) => (r.element as HTMLInputElement).value)).toEqual([
      'replace',
      'keepBoth',
    ]);
    expect(choice.findAll('label').map((l) => l.text())).toEqual([
      'settings.importSetupReplace',
      'settings.importSetupKeepBoth',
    ]);

    // Nothing is chosen at first: the confirm button waits, and the warning mark asks for a choice.
    const warning = () => setupRow(w, 'Diff rig').find('[data-test="import-setup-warning"]');
    expect(radios().every((r) => !(r.element as HTMLInputElement).checked)).toBe(true);
    expect(confirmButton(w).attributes('disabled')).toBeDefined();
    expect(warning().attributes('title')).toBe('settings.importSetupChooseWarning');

    await radioFor(w, 'Diff rig', 'replace').setValue(true);
    expect(confirmButton(w).attributes('disabled')).toBeUndefined();
    expect(warning().attributes('title')).toBe('settings.importReplaceWarning');
    await radioFor(w, 'Diff rig', 'keepBoth').setValue(true);
    expect(warning().attributes('title')).toBe('settings.importSetupKeepBothWarning');
    expect((radioFor(w, 'Diff rig', 'keepBoth').element as HTMLInputElement).checked).toBe(true);
  });

  it('sends the choice as setupConflicts, for the different setup only', async () => {
    const w = await openDialog();
    await radioFor(w, 'Diff rig', 'replace').setValue(true);
    expect(setupRow(w, 'Diff rig').find('[data-test="import-setup-kept-name"]').exists()).toBe(
      false,
    );
    await confirmButton(w).trigger('click');
    await flushPromises();

    expect(api.importData).toHaveBeenCalledTimes(1);
    const opts = api.importData.mock.calls[0][1];
    expect(opts.setupConflicts).toEqual({ 'setup-diff': 'replace' });
    expect(opts.setupNames).toEqual({});
    expect(opts.selectedPlans.sort()).toEqual(['plan-a', 'plan-b', 'plan-c']);
    // The identical setup is never offered for import.
    expect(opts.selectedSetups).not.toContain('setup-same');
  });

  it('"Keep both" asks the name of the kept copy, filled with its own, and sends the one typed', async () => {
    const w = await openDialog();
    await radioFor(w, 'Diff rig', 'keepBoth').setValue(true);
    const name = setupRow(w, 'Diff rig').find('[data-test="import-setup-kept-name"]');
    expect((name.element as HTMLInputElement).value).toBe('Diff rig');
    await name.setValue(' ');
    expect(confirmButton(w).attributes('disabled')).toBeDefined();
    await name.setValue('Diff rig 2');
    await confirmButton(w).trigger('click');
    await flushPromises();
    const opts = api.importData.mock.calls[0][1];
    expect(opts.setupConflicts).toEqual({ 'setup-diff': 'keepBoth' });
    expect(opts.setupNames).toEqual({ 'setup-diff': 'Diff rig 2' });
  });

  it('asks nothing for an unticked different setup, even one a ticked plan needs, and sends no choice', async () => {
    const w = await openDialog();
    await setupRow(w, 'Diff rig').find('input[type="checkbox"]').setValue(false);
    const row = setupRow(w, 'Diff rig');
    expect(row.find('[data-test="import-setup-choice"]').exists()).toBe(false);
    expect(row.find('[data-test="import-setup-warning"]').exists()).toBe(false);
    expect(confirmButton(w).attributes('disabled')).toBeUndefined();

    await confirmButton(w).trigger('click');
    await flushPromises();
    const opts = api.importData.mock.calls[0][1];
    expect(opts.selectedSetups).not.toContain('setup-diff');
    expect(opts.selectedPlans).toContain('plan-c');
    expect(opts.setupConflicts).toEqual({});
  });
});

describe('ImportModal failed items', () => {
  const toasts = () => vi.mocked(showToast).mock.calls.map((c) => c[0]);

  it('follows the result message with one line naming the items that failed', async () => {
    const w = await openDialog();
    api.importData.mockResolvedValue({
      imported: 1,
      skipped: 0,
      failed: [
        { kind: 'plan', name: 'Plan A' },
        { kind: 'photo', name: 'm31.jpg' },
      ],
    });
    await radioFor(w, 'Diff rig', 'replace').setValue(true);
    await confirmButton(w).trigger('click');
    await flushPromises();

    const messages = toasts().map((o) => o.message);
    expect(messages[0]).toBe('settings.importSuccess');
    expect(messages[1]).toBe('failed: Plan A, m31.jpg');
    expect(toasts()[1].type).toBe('error');
    expect(messages).toHaveLength(2);
  });

  it('adds no line when nothing failed', async () => {
    const w = await openDialog();
    api.importData.mockResolvedValue({ imported: 1, skipped: 0, failed: [] });
    await radioFor(w, 'Diff rig', 'replace').setValue(true);
    await confirmButton(w).trigger('click');
    await flushPromises();
    expect(toasts().map((o) => o.message)).toEqual(['settings.importSuccess']);
  });
});

describe('ImportModal busy buttons', () => {
  it('opens the file field from its "Choisir un fichier" button', async () => {
    api.getPhotos.mockResolvedValue([]);
    const w = mount(ImportModal);
    const input = w.find<HTMLInputElement>('input[type="file"]').element;
    const opened = vi.spyOn(input, 'click').mockImplementation(() => {});
    await w.find('button.display-controls-btn').trigger('click');
    expect(opened).toHaveBeenCalledOnce();
  });

  it('shows a spinner beside the label while the chosen file is read', async () => {
    let answer!: (v: unknown) => void;
    api.importPreview.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    api.getPhotos.mockResolvedValue([]);
    const w = mount(ImportModal);
    const input = w.find('input[type="file"]');
    Object.defineProperty(input.element, 'files', {
      value: [new File(['zip'], 'backup.zip')],
      configurable: true,
    });
    await input.trigger('change');
    // A real button (keyboard, screen readers), greyed while the file is read.
    const choose = w.find('button.display-controls-btn');
    expect(choose.classes()).toContain('btn-busy');
    expect(choose.find('.auto-solve-spinner').exists()).toBe(true);
    expect(choose.text()).toBe('settings.importChooseFile');
    expect(choose.attributes('disabled')).toBeDefined();
    answer(PREVIEW);
    await flushPromises();
    expect(w.find('.auto-solve-spinner').exists()).toBe(false);
  });

  it('shows the restore window with its progress while the backup is restored, then closes it', async () => {
    const w = await openDialog();
    let answer!: (v: unknown) => void;
    api.importData.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await radioFor(w, 'Diff rig', 'replace').setValue(true);
    await confirmButton(w).trigger('click');
    // Board "Bureau, réglages, restauration en cours": title, progress, what a stop does, the red button.
    const dialog = w.find('[data-test="export-progress"]');
    expect(dialog.find('h3').text()).toBe('settings.importTitle');
    expect(dialog.find('.dialog-message').text()).toContain('settings.importRunning');
    expect(dialog.find('[data-test="progress-note"]').text()).toBe('settings.importStopNote');
    expect(dialog.find('button.btn-danger').text()).toBe('settings.importAbort');
    expect(confirmButton(w).attributes('disabled')).toBeDefined();
    const transfer = api.importData.mock.calls[0][2];
    transfer.onProgress(0.42);
    await flushPromises();
    expect(dialog.find('[role="progressbar"]').attributes('aria-valuenow')).toBe('42');
    answer({ imported: 1, skipped: 0 });
    await flushPromises();
    expect(w.find('[data-test="export-progress"]').exists()).toBe(false);
    expect(showToast).toHaveBeenCalledWith({ message: 'settings.importSuccess', type: 'info' });
  });

  it('stops the restore from its window and says what was kept', async () => {
    const w = await openDialog();
    let answer!: (v: unknown) => void;
    api.importData.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await radioFor(w, 'Diff rig', 'replace').setValue(true);
    await confirmButton(w).trigger('click');
    const transfer = api.importData.mock.calls[0][2];
    expect(transfer.cancel.aborted).toBe(false);
    await w.find('[data-test="export-progress"] button.btn-danger').trigger('click');
    expect(transfer.cancel.aborted).toBe(true);
    answer({ imported: 3, skipped: 0, stopped: true });
    await flushPromises();
    expect(w.find('[data-test="export-progress"]').exists()).toBe(false);
    expect(showToast).toHaveBeenCalledWith({ message: 'settings.importStopped', type: 'info' });
    expect(showToast).not.toHaveBeenCalledWith({ message: 'settings.importSuccess', type: 'info' });
  });
});
