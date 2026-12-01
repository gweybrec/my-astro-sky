/**
 * The DSO editor's save button ("Modifier les métadonnées DSO"): what it reads after a save that failed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DSO } from '@myastrosky/core/types';

// The constellation list is read when the module loads.
vi.hoisted(() => {
  globalThis.fetch = (() =>
    Promise.resolve({ json: () => Promise.resolve({ features: [] }) })) as unknown as typeof fetch;
});
const upsertDsoOverride = vi.hoisted(() => vi.fn());
vi.mock('../../src/api', () => ({ upsertDsoOverride, deleteDsoOverride: vi.fn() }));
vi.mock('../../src/toast', () => ({ showToast: vi.fn(), showErrorToast: vi.fn() }));

import { openDSOEditModal } from '../../src/dso-editor';
import { t } from '../../src/i18n';

const m42 = {
  id: 'M42',
  name: 'M42',
  displayName: "Nébuleuse d'Orion",
  names: {},
  ra: 83.82,
  dec: -5.39,
  type: 'EN',
  constellation: 'Ori',
  mag: 4,
  majAxis: 85,
  minAxis: 60,
  catalogs: ['M42'],
  rating: 5,
  difficulty: 1,
} as unknown as DSO;

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('openDSOEditModal', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    upsertDsoOverride.mockReset();
  });

  it('reads "Enregistrer" again on its save button after a save that failed, and stays open', async () => {
    upsertDsoOverride.mockRejectedValue(new Error('down'));
    const onSaved = vi.fn();
    await openDSOEditModal(m42, onSaved);
    const save = document.querySelector<HTMLButtonElement>('.btn-confirm')!;
    expect(save.textContent).toBe(t('dso.save'));
    save.click();
    await flush();
    expect(upsertDsoOverride).toHaveBeenCalledOnce();
    // "Enregistrer", not "Modifier" (the panel's button that opens the editor).
    expect(save.textContent).toBe(t('dso.save'));
    expect(save.textContent).not.toBe(t('dso.edit'));
    expect(save.disabled).toBe(false);
    expect(document.querySelector('.dso-editor-modal')).not.toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
  });
});
