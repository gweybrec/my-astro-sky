import { computed, onBeforeUnmount, ref } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import { t } from '@myastrosky/core/i18n/index';
import type { ExportOptions } from '@myastrosky/core/domain/backup';
import { exportData } from '@myastrosky/app-state/api';
import { showInfo } from './useConfirm';
import { useErrorToast } from './useErrorToast';

/**
 * A backup made from a page ("Exporter / Importer les données", "Supprimer des données"): while it is written
 * `running` holds the page's `PhoneProgressDialog` open, which blocks the page and can stop it; once made, a message
 * says where the file is (boards "Réglages, sauvegarde en cours, avec progression" and "Réglages, sauvegarde créée").
 */
export function useBackupRun() {
  const { showError } = useErrorToast();
  const running = ref(false);
  const progress = ref(0);
  const percent = computed(() => Math.round(progress.value * 100));
  let controller: AbortController | null = null;

  /** Stops the backup being written: nothing is saved. */
  function abort(): void {
    controller?.abort();
  }

  /** Makes the backup; a failure is shown, a stop is not. */
  async function run(options: ExportOptions, ids: string[]): Promise<void> {
    if (running.value) return;
    progress.value = 0;
    controller = new AbortController();
    running.value = true;
    try {
      const saved = await exportData(options, ids, undefined, {
        cancel: controller.signal,
        onProgress: (fraction) => (progress.value = fraction),
      });
      running.value = false;
      if (saved) {
        await showInfo(
          t('settings.exportBtn'),
          t('settings.exportDone', { n: String(ids.length), path: saved.path ?? saved.name }),
          'settings.exportBtn',
        );
      }
    } catch (error) {
      if ((error as { name?: string } | null)?.name !== 'AbortError') void showError(error);
    } finally {
      running.value = false;
      controller = null;
    }
  }

  // The page stays while the backup runs: whatever asks to leave it (a back gesture, the browser's back) is refused.
  onBeforeRouteLeave(() => !running.value);
  onBeforeUnmount(abort);

  return { running, percent, run, abort };
}
