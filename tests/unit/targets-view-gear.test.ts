/**
 * The gear section of "Trouver des cibles" when the gear catalogue cannot be read.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@myastrosky/core/gear-catalog', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getTelescopes: () => Promise.reject(new Error('offline')),
  getCameras: () => Promise.resolve([]),
  getAccessories: () => Promise.resolve([]),
  getFilters: () => Promise.resolve([]),
}));

import { buildGearSectionContent } from '../../src/targets-view';
import { t } from '../../src/i18n';

describe('buildGearSectionContent', () => {
  it("says in the user's language that the gear catalogue could not be read", async () => {
    const container = document.createElement('div');
    buildGearSectionContent(container, {} as never, {} as never);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container.textContent).toBe(t('errors.loadGearCatalog'));
    expect(container.textContent).not.toMatch(/Failed to load gear catalog/);
  });
});
