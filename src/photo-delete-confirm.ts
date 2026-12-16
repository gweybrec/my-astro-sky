import { t } from './i18n';
import { markPiece } from './piece';

/** Its texts by their translation keys; `params` are the message's. */
function confirmDeleteDialog(
  titleKey: string,
  messageKey: string,
  params: Record<string, string>,
  actionKey: string,
  /** `btn-confirm` for a choice that destroys nothing. */
  actionClass: 'btn-danger' | 'btn-confirm' = 'btn-danger',
  /** The other button's label, "Annuler" by default. */
  cancelKey = 'gallery.cancelEdit',
): Promise<boolean> {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'dialog-overlay';

    const dialog = document.createElement('div');
    dialog.className = 'dialog';
    markPiece(dialog, { kind: 'dialog', key: titleKey });
    dialog.addEventListener('click', (e) => e.stopPropagation());

    const titleEl = document.createElement('h3');
    titleEl.textContent = t(titleKey);

    const messageEl = document.createElement('p');
    messageEl.className = 'dialog-message';
    markPiece(messageEl, { kind: 'helper', key: messageKey });
    messageEl.textContent = t(messageKey, params);

    const buttons = document.createElement('div');
    buttons.className = 'dialog-buttons';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn-cancel';
    markPiece(cancelBtn, { kind: 'button', key: cancelKey });
    cancelBtn.textContent = t(cancelKey);

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = actionClass;
    markPiece(confirmBtn, { kind: 'button', key: actionKey });
    confirmBtn.textContent = t(actionKey);

    const cleanup = () => {
      document.removeEventListener('keydown', onKeyDown);
      overlay.remove();
    };

    const closeWith = (confirmed: boolean) => {
      cleanup();
      resolve(confirmed);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeWith(false);
      }
    };

    overlay.addEventListener('click', () => closeWith(false));
    cancelBtn.addEventListener('click', () => closeWith(false));
    confirmBtn.addEventListener('click', () => closeWith(true));

    buttons.appendChild(cancelBtn);
    buttons.appendChild(confirmBtn);
    dialog.appendChild(titleEl);
    dialog.appendChild(messageEl);
    dialog.appendChild(buttons);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKeyDown);

    requestAnimationFrame(() => confirmBtn.focus());
  });
}

/**
 * Generic "you have unsaved changes — close without saving?" confirmation.
 * Shared by the gallery metadata editor and the POI types editor. Resolves true
 * when the user chooses to discard.
 */
export function confirmUnsavedChanges(): Promise<boolean> {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'dialog-overlay';

    const dialog = document.createElement('div');
    dialog.className = 'dialog';
    dialog.addEventListener('click', (e) => e.stopPropagation());

    const message = document.createElement('p');
    message.className = 'dialog-message';
    message.textContent = t('gallery.unsavedChanges');

    const buttons = document.createElement('div');
    buttons.className = 'dialog-buttons';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn-cancel';
    cancelBtn.textContent = t('gallery.cancelEdit');

    const discardBtn = document.createElement('button');
    discardBtn.type = 'button';
    discardBtn.className = 'btn-danger';
    discardBtn.textContent = t('gallery.closeWithoutSaving');

    const cleanup = () => {
      document.removeEventListener('keydown', onKeyDown);
      overlay.remove();
    };
    const closeWith = (confirmed: boolean) => {
      cleanup();
      resolve(confirmed);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeWith(false);
      }
    };

    overlay.addEventListener('click', () => closeWith(false));
    cancelBtn.addEventListener('click', () => closeWith(false));
    discardBtn.addEventListener('click', () => closeWith(true));

    buttons.appendChild(cancelBtn);
    buttons.appendChild(discardBtn);
    dialog.appendChild(message);
    dialog.appendChild(buttons);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKeyDown);

    requestAnimationFrame(() => cancelBtn.focus());
  });
}

export function confirmPhotoDelete(photoName: string): Promise<boolean> {
  return confirmDeleteDialog(
    'photos.deleteConfirmTitle',
    'photos.deleteConfirmMessage',
    { name: photoName },
    'photos.deleteConfirmAction',
  );
}

export function confirmPlanDelete(planName: string): Promise<boolean> {
  return confirmDeleteDialog(
    'targets.plan.delete',
    'targets.plan.confirmDelete',
    { name: planName },
    'targets.plan.delete',
  );
}

/** The live plan has finished: archive it? (the phone's board "Plan, en direct, terminé": Non / Archiver). */
export function confirmPlanFinished(planName: string): Promise<boolean> {
  return confirmDeleteDialog(
    'live.status.finished',
    'live.archiveMessage',
    { name: planName },
    'live.archiveYes',
    'btn-confirm',
    'live.archiveNo',
  );
}

export function confirmSharedSkyDelete(name: string, photoCount: number): Promise<boolean> {
  return confirmDeleteDialog(
    'sharedSky.deleteTitle',
    'sharedSky.deleteMessage',
    { name, count: String(photoCount) },
    'photos.delete',
  );
}

export function confirmSetupDelete(name: string): Promise<boolean> {
  return confirmDeleteDialog(
    'fovOverlay.deleteSetupTitle',
    'fovOverlay.deleteSetupConfirm',
    { name },
    'photos.delete',
  );
}

export function confirmObservatoryDelete(name: string): Promise<boolean> {
  return confirmDeleteDialog(
    'observatory.deleteLong',
    'observatory.confirmDelete',
    { name },
    'observatory.delete',
  );
}

export function confirmSkyRegionDelete(name: string): Promise<boolean> {
  return confirmDeleteDialog(
    'targets.skyRegion.deleteConfirmTitle',
    'targets.skyRegion.deleteConfirmMessage',
    { name },
    'photos.delete',
  );
}

export function confirmPlanEntryDelete(targetName: string): Promise<boolean> {
  return confirmDeleteDialog(
    'fovOverlay.deleteFrame',
    'fovOverlay.deleteFrameConfirm',
    { name: targetName },
    'fovOverlay.deleteFrame',
  );
}

/**
 * Free (ad-hoc) mosaics aren't part of a plan, so the message must not mention
 * one — unlike {@link confirmPlanEntryDelete}, which is for plan items.
 */
export function confirmMosaicDelete(mosaicName: string): Promise<boolean> {
  return confirmDeleteDialog(
    'fovOverlay.deleteMosaic',
    'fovOverlay.deleteMosaicConfirmFree',
    { name: mosaicName },
    'fovOverlay.deleteMosaic',
  );
}

/**
 * "Terminer" in "Ajouter des photos" with photos not saved: Revenir (back to the window), Abandonner (close, the changes
 * are lost) or Enregistrer et terminer. Escape and a click outside go back.
 */
export function confirmFinishBatch(count: number): Promise<'back' | 'discard' | 'save'> {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'dialog-overlay';

    const dialog = document.createElement('div');
    dialog.className = 'dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.addEventListener('click', (e) => e.stopPropagation());
    markPiece(dialog, { kind: 'dialog', key: 'batch.finishTitle' });

    const titleEl = document.createElement('h3');
    titleEl.textContent = t('batch.finishTitle');

    const messageEl = document.createElement('p');
    messageEl.className = 'dialog-message';
    messageEl.textContent =
      count === 1
        ? t('batch.finishMessageOne')
        : t('batch.finishMessageMany', { n: String(count) });
    markPiece(messageEl, {
      kind: 'helper',
      key: count === 1 ? 'batch.finishMessageOne' : 'batch.finishMessageMany',
    });

    const buttons = document.createElement('div');
    buttons.className = 'dialog-buttons dialog-buttons--row';
    const button = (key: string, cls: string, choice: 'back' | 'discard' | 'save') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.textContent = t(key);
      markPiece(b, { kind: 'button', key });
      b.addEventListener('click', () => closeWith(choice));
      buttons.appendChild(b);
      return b;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeWith('back');
      }
    };
    const closeWith = (choice: 'back' | 'discard' | 'save') => {
      document.removeEventListener('keydown', onKeyDown);
      overlay.remove();
      resolve(choice);
    };

    button('batch.finishBack', 'btn-cancel', 'back');
    button('batch.finishDiscard', 'btn-danger', 'discard');
    const save = button('batch.finishSave', 'btn-confirm', 'save');
    overlay.addEventListener('click', () => closeWith('back'));

    dialog.appendChild(titleEl);
    dialog.appendChild(messageEl);
    dialog.appendChild(buttons);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKeyDown);
    requestAnimationFrame(() => save.focus());
  });
}

/**
 * A file opened with "Open with MyAstroSky" has the name of a photo already added: show that photo (in the sky, or
 * in the gallery when it is not placed), or add the file as a new photo. Escape and a click outside cancel.
 */
export function chooseExistingOrNew(
  name: string,
  placed: boolean,
): Promise<'show' | 'add' | 'cancel'> {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'dialog-overlay';

    const dialog = document.createElement('div');
    dialog.className = 'dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.addEventListener('click', (e) => e.stopPropagation());

    const titleEl = document.createElement('h3');
    titleEl.textContent = t('batch.openWithTitle');

    const messageEl = document.createElement('p');
    messageEl.className = 'dialog-message';
    messageEl.textContent = t(placed ? 'batch.openWithMessage' : 'batch.openWithMessageGallery', {
      name,
    });

    const buttons = document.createElement('div');
    buttons.className = 'dialog-buttons dialog-buttons--row';
    const button = (label: string, cls: string, choice: 'show' | 'add' | 'cancel') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.textContent = label;
      b.addEventListener('click', () => closeWith(choice));
      buttons.appendChild(b);
      return b;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeWith('cancel');
      }
    };
    const closeWith = (choice: 'show' | 'add' | 'cancel') => {
      document.removeEventListener('keydown', onKeyDown);
      overlay.remove();
      resolve(choice);
    };

    button(t('gallery.cancelEdit'), 'btn-cancel', 'cancel');
    button(t('batch.openWithAddNew'), 'btn-confirm', 'add');
    const show = button(
      t(placed ? 'batch.openWithShowSky' : 'batch.openWithShowGallery'),
      'btn-action',
      'show',
    );
    overlay.addEventListener('click', () => closeWith('cancel'));

    dialog.appendChild(titleEl);
    dialog.appendChild(messageEl);
    dialog.appendChild(buttons);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKeyDown);
    requestAnimationFrame(() => show.focus());
  });
}
