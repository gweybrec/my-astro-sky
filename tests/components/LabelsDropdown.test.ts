/**
 * Tests for LabelsDropdown.vue, the sky map's "Labels" menu: one row per label of the placed photos under "Select
 * all", or, with no placed photo, the line "No labels yet" alone.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createTestingPinia } from '@pinia/testing';
import LabelsDropdown from '../../src/components/panels/LabelsDropdown.vue';

const photos: { photo: { labels?: string[] } }[] = [];

vi.mock('../../src/stores/canvas', () => ({
  useCanvasStore: () => ({
    overlay: { getPlacedPhotos: () => photos, addOnPhotosChanged: vi.fn() },
  }),
}));

let mounted: { unmount: () => void } | null = null;

async function mountOpen() {
  const wrapper = mount(LabelsDropdown, {
    global: { plugins: [createTestingPinia({ createSpy: vi.fn, stubActions: false })] },
    attachTo: document.body,
  });
  mounted = wrapper;
  await wrapper.find('button').trigger('click');
  await flushPromises();
  return { wrapper, panel: document.body.querySelector('.dropdown-panel')! };
}

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.innerHTML = '';
  photos.length = 0;
});

describe('LabelsDropdown', () => {
  it('with no placed photo, shows the line alone, without "Select all"', async () => {
    const { wrapper, panel } = await mountOpen();
    expect(wrapper.find('button').text()).toBe('Labels');
    expect(panel.textContent?.trim()).toBe('No labels yet');
    expect(panel.querySelector('input')).toBeNull();
  });

  it('with placed photos, lists their labels under "Select all"', async () => {
    photos.push({ photo: { labels: ['LRGB'] } }, { photo: {} });
    const { panel } = await mountOpen();
    const texts = [...panel.querySelectorAll('label')].map((l) =>
      l.textContent!.replace(/\s+/g, ' ').trim(),
    );
    expect(texts[0]).toBe('Select all');
    expect(texts.some((t) => t.startsWith('LRGB'))).toBe(true);
    expect(panel.textContent).not.toContain('No labels yet');
  });
});
