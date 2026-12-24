import { ref } from 'vue';
import { t } from '@myastrosky/core/i18n/index';
import { useBackClose } from './useBackClose';
import { useConfirm } from './useConfirm';

/**
 * A form whose only way out without saving is its back arrow: leaving it, by the arrow or the phone's back button, asks
 * first when something changed. `title` heads the question, `values` gives what the form holds; `mark()` takes the
 * values shown now as the ones kept (the form is loaded, or it is saved and leaves). `mayLeave` goes to the
 * `PhoneBackButton`'s `before`, `leave` goes back.
 */
export function useUnsavedChanges(title: () => string, values: () => unknown, leave: () => void) {
  const { confirm } = useConfirm();
  const read = () => JSON.stringify(values());
  const kept = ref(read());
  const changed = () => read() !== kept.value;
  const mark = () => void (kept.value = read());

  async function mayLeave(): Promise<boolean> {
    if (!changed()) return true;
    return confirm({
      title: title(),
      message: t('gallery.unsavedChanges'),
      confirmLabel: t('gallery.closeWithoutSaving'),
      destructive: true,
    });
  }

  useBackClose(changed, () => {
    void mayLeave().then((yes) => {
      if (yes) leave();
    });
  });
  return { mark, mayLeave };
}
