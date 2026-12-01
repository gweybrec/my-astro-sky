/**
 * The desktop's windows for screen readers: a dialog named by its title, its ✕ named "Fermer" (dialog-a11y.ts).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { nameDialog, watchDialogs } from '../../src/dialog-a11y';
import { t } from '../../src/i18n';

function windowWith(title: string | null, extra = ''): HTMLElement {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `<div class="modal"><div class="modal-header">${
    title === null ? '' : `<h2>${title}</h2>`
  }<button class="modal-close">✕</button></div><div class="modal-body">${extra}</div></div>`;
  return backdrop;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('nameDialog', () => {
  it('makes a window a modal dialog named by its title, with a named close button', () => {
    const modal = windowWith('Paramètres').querySelector<HTMLElement>('.modal')!;
    nameDialog(modal);
    expect(modal.getAttribute('role')).toBe('dialog');
    expect(modal.getAttribute('aria-modal')).toBe('true');
    const title = modal.querySelector('h2')!;
    expect(modal.getAttribute('aria-labelledby')).toBe(title.id);
    expect(title.id).not.toBe('');
    expect(modal.querySelector('.modal-close')!.getAttribute('aria-label')).toBe(t('modal.close'));
  });

  it('keeps what a window already says of itself, and names no window without a title', () => {
    const named = windowWith('A').querySelector<HTMLElement>('.modal')!;
    named.setAttribute('role', 'alertdialog');
    named.setAttribute('aria-label', 'Mon nom');
    named.querySelector('.modal-close')!.setAttribute('aria-label', 'Annuler');
    nameDialog(named);
    expect(named.getAttribute('role')).toBe('alertdialog');
    expect(named.hasAttribute('aria-labelledby')).toBe(false);
    expect(named.querySelector('.modal-close')!.getAttribute('aria-label')).toBe('Annuler');

    const untitled = windowWith(null).querySelector<HTMLElement>('.modal')!;
    nameDialog(untitled);
    expect(untitled.getAttribute('role')).toBe('dialog');
    expect(untitled.hasAttribute('aria-labelledby')).toBe(false);
  });

  it('is modal only over a backdrop: a window without one leaves the page in reach', () => {
    const floating = windowWith('Flottante').querySelector<HTMLElement>('.modal')!;
    document.body.appendChild(floating);
    nameDialog(floating);
    expect(floating.getAttribute('role')).toBe('dialog');
    expect(floating.hasAttribute('aria-modal')).toBe(false);
  });
});

describe('watchDialogs', () => {
  it('names the windows on the page and each window added later, until stopped', async () => {
    document.body.appendChild(windowWith('Avant'));
    const stop = watchDialogs();
    expect(document.querySelector('.modal')!.getAttribute('role')).toBe('dialog');

    const later = windowWith('Après');
    document.body.appendChild(later);
    await Promise.resolve();
    const modal = later.querySelector<HTMLElement>('.modal')!;
    expect(modal.getAttribute('role')).toBe('dialog');
    expect(document.getElementById(modal.getAttribute('aria-labelledby')!)!.textContent).toBe(
      'Après',
    );

    stop();
    const after = windowWith('Arrêté');
    document.body.appendChild(after);
    await Promise.resolve();
    expect(after.querySelector('.modal')!.hasAttribute('role')).toBe(false);
  });
});
