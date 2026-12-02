/**
 * The desktop backup's blocking window and the composable that runs a backup behind it: the progress, the stop, the
 * keyboard held while it runs, and the message that says where the file is.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { defineComponent, h } from 'vue';
import { mount, flushPromises } from '@vue/test-utils';

const exportData = vi.fn();
const showToast = vi.fn();
const showErrorToast = vi.fn();
vi.mock('../../src/api', () => ({ exportData: (...a: unknown[]) => exportData(...a) }));
vi.mock('../../src/toast', () => ({
  showToast: (...a: unknown[]) => showToast(...a),
  showErrorToast: (...a: unknown[]) => showErrorToast(...a),
}));

import { setLang } from '@myastrosky/core/i18n/index';
import BackupProgressDialog from '../../src/components/modals/BackupProgressDialog.vue';
import { useBackupRun } from '../../src/composables/useBackupRun';

/** A window with a backup button, as ExportModal uses it. */
const Harness = defineComponent({
  setup() {
    const backup = useBackupRun('test_backup_failed');
    return { backup };
  },
  render() {
    return h('div', [
      h('button', { id: 'go', onClick: () => this.backup.run({}, ['p1', 'p2']) }, 'Créer'),
      this.backup.running.value
        ? h(BackupProgressDialog, {
            percent: this.backup.percent.value,
            onAbort: () => this.backup.abort(),
          })
        : null,
    ]);
  },
});

describe('the desktop backup', () => {
  beforeEach(() => {
    setLang('fr');
    exportData.mockReset();
    showToast.mockReset();
    showErrorToast.mockReset();
  });
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('shows its progress in a blocking window whose red button stops it', async () => {
    let transfer: { onProgress?: (f: number) => void; cancel?: AbortSignal } = {};
    exportData.mockImplementation(
      (_o: unknown, _i: unknown, _s: unknown, t: typeof transfer) =>
        new Promise((_resolve, reject) => {
          transfer = t;
          t.cancel?.addEventListener('abort', () =>
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })),
          );
        }),
    );
    const w = mount(Harness, { attachTo: document.body });
    await w.find('#go').trigger('click');
    await flushPromises();
    transfer.onProgress?.(0.42);
    await flushPromises();
    const dialog = w.find('[data-test="export-progress"]');
    expect(dialog.find('h3').text()).toBe('Créer une sauvegarde');
    expect(dialog.find('.dialog-message').text()).toBe('Création de la sauvegarde… 42 %');
    expect(dialog.find('[role="progressbar"]').attributes('aria-valuenow')).toBe('42');
    const stop = dialog.find('button.btn-danger');
    expect(stop.text()).toBe('Interrompre la sauvegarde');
    expect(stop.classes()).toContain('col-span-2');
    expect(document.activeElement).toBe(stop.element);
    await stop.trigger('click');
    await flushPromises();
    // Stopped: the window goes, nothing is said.
    expect(w.find('[data-test="export-progress"]').exists()).toBe(false);
    expect(showToast).not.toHaveBeenCalled();
    expect(showErrorToast).not.toHaveBeenCalled();
    w.unmount();
  });

  it('holds the keyboard while it runs: a shortcut or Escape reaches nothing behind it', async () => {
    exportData.mockReturnValue(new Promise(() => {}));
    const behind = vi.fn();
    window.addEventListener('keydown', behind);
    const w = mount(Harness, { attachTo: document.body });
    await w.find('#go').trigger('click');
    await flushPromises();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g' }));
    expect(behind).not.toHaveBeenCalled();
    window.removeEventListener('keydown', behind);
    w.unmount();
  });

  it('once made, says how many photos and where the file is', async () => {
    exportData.mockResolvedValue({
      name: 'sky-export-1.zip',
      path: 'C:\\Users\\astro\\Documents\\sky-export-1.zip',
    });
    const w = mount(Harness);
    await w.find('#go').trigger('click');
    await flushPromises();
    expect(showToast).toHaveBeenCalledWith({
      message: 'Sauvegarde créée : 2 photo(s) dans C:\\Users\\astro\\Documents\\sky-export-1.zip',
      type: 'info',
    });
    expect(w.find('[data-test="export-progress"]').exists()).toBe(false);
  });

  it('says nothing when the save dialog was closed, and shows a failure', async () => {
    exportData.mockResolvedValueOnce(null);
    const w = mount(Harness);
    await w.find('#go').trigger('click');
    await flushPromises();
    expect(showToast).not.toHaveBeenCalled();
    const failure = new Error('disk full');
    exportData.mockRejectedValueOnce(failure);
    await w.find('#go').trigger('click');
    await flushPromises();
    expect(showErrorToast).toHaveBeenCalledWith(failure, 'settings.importError', {
      category: 'test_backup_failed',
    });
  });
});
