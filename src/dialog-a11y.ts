/**
 * The desktop's windows (`.modal`: `BaseModal.vue` and the windows built in TypeScript) for screen readers: each is a
 * dialog named by its title, and its ✕ is named "Fermer". Done once per window, as it is added to the page; every
 * window is added straight under `<body>` (Vue's Teleport or `document.body.appendChild`), so only that level is
 * watched.
 */
import { t } from './i18n';

let titles = 0;

/** Marks a window as a dialog named by its title, and names its close buttons. Leaves what it already has. */
export function nameDialog(modal: HTMLElement): void {
  if (!modal.hasAttribute('role')) modal.setAttribute('role', 'dialog');
  // Modal only over its backdrop, which keeps the page out of reach: a window without one leaves the page usable.
  if (!modal.hasAttribute('aria-modal') && modal.closest('.modal-backdrop'))
    modal.setAttribute('aria-modal', 'true');
  if (!modal.hasAttribute('aria-labelledby') && !modal.hasAttribute('aria-label')) {
    const title = modal.querySelector<HTMLElement>('.modal-header h2, .modal-header h3');
    if (title) {
      if (!title.id) title.id = `dialog-title-${++titles}`;
      modal.setAttribute('aria-labelledby', title.id);
    }
  }
  for (const close of modal.querySelectorAll<HTMLElement>('.modal-close')) {
    if (!close.hasAttribute('aria-label')) close.setAttribute('aria-label', t('modal.close'));
  }
}

function nameDialogsIn(node: Node): void {
  if (!(node instanceof HTMLElement)) return;
  if (node.matches('.modal')) nameDialog(node);
  for (const modal of node.querySelectorAll<HTMLElement>('.modal')) nameDialog(modal);
}

/** Names the windows already on the page and those added later; returns the way to stop. */
export function watchDialogs(root: HTMLElement = document.body): () => void {
  nameDialogsIn(root);
  const observer = new MutationObserver((records) => {
    for (const record of records) record.addedNodes.forEach(nameDialogsIn);
  });
  observer.observe(root, { childList: true });
  return () => observer.disconnect();
}
