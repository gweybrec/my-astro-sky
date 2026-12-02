import { computed, onBeforeUnmount, ref } from 'vue';
import { exportData, type ExportOptions } from '../api';
import { t } from '../i18n';
import { showErrorToast, showToast } from '../toast';

/**
 * A backup made from a window ("Créer une sauvegarde", the backup offered before a restore or a delete): while it is
 * written `running` holds the window's `BackupProgressDialog` open, which blocks everything and can stop it; once made,
 * a message says where the file is (boards "Bureau, réglages, sauvegarde en cours" and "…, sauvegarde créée").
 * `errorCategory` names a failure in the log.
 */
export function useBackupRun(errorCategory: string) {
  const running = ref(false);
  const progress = ref(0);
  const percent = computed(() => Math.round(progress.value * 100));
  let controller: AbortController | null = null;

  /** Stops the backup being written: nothing is saved. */
  function abort(): void {
    controller?.abort();
  }

  /**
   * Makes the backup; answers `true` once it is over (saved, or its save dialog closed), `false` when it was stopped
   * or failed (the failure is shown).
   */
  async function run(options: ExportOptions, ids: string[], shortcuts?: unknown): Promise<boolean> {
    if (running.value) return false;
    progress.value = 0;
    controller = new AbortController();
    running.value = true;
    try {
      const saved = await exportData(options, ids, shortcuts, {
        cancel: controller.signal,
        onProgress: (fraction) => (progress.value = fraction),
      });
      running.value = false;
      // Closing the save dialog without saving is the user's choice: nothing to say.
      if (saved) {
        showToast({
          message: t('settings.exportDone', {
            n: String(ids.length),
            path: saved.path ?? saved.name,
          }),
          type: 'info',
        });
      }
      return true;
    } catch (err: unknown) {
      if ((err as { name?: string } | null)?.name !== 'AbortError') {
        showErrorToast(err, 'settings.importError', { category: errorCategory });
      }
      return false;
    } finally {
      running.value = false;
      controller = null;
    }
  }

  // A window closed while its backup runs (it cannot be, but its page may go away) stops it.
  onBeforeUnmount(abort);

  return { running, percent, run, abort };
}
