/**
 * Tests for UtcDateTimeField.vue, the date field of the identify windows: it shows its date in UTC (or "Not set"),
 * opens the app's calendar outside its own box (teleported to the page), and a picked day and hour come back as UTC.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import UtcDateTimeField from '../../src/components/base/UtcDateTimeField.vue';

let mounted: { unmount: () => void } | null = null;

function mountField(modelValue: string) {
  const wrapper = mount(UtcDateTimeField, {
    props: {
      modelValue,
      'onUpdate:modelValue': (v: string) => wrapper.setProps({ modelValue: v }),
    },
    attachTo: document.body,
  });
  mounted = wrapper;
  return wrapper;
}
const picker = () => document.body.querySelector<HTMLElement>('[data-test="date-picker"]');

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.innerHTML = '';
});

describe('UtcDateTimeField', () => {
  it('shows its date in UTC, or "Not set" dimmed', async () => {
    const wrapper = mountField('2025-08-23T21:30:00.000Z');
    // The tests run in English: 21:30 UTC reads "9:30 PM", whatever the runner's own time zone.
    expect(wrapper.find('button').text()).toBe('Aug 23, 2025, 9:30 PM');
    await wrapper.setProps({ modelValue: '' });
    expect(wrapper.find('button span.text-dim').exists()).toBe(true);
    expect(wrapper.find('button').attributes('aria-label')).toMatch(/:/);
  });

  it('opens the calendar outside its own box, on the UTC day and hour', async () => {
    const wrapper = mountField('2025-08-23T21:30:00.000Z');
    await wrapper.find('button').trigger('click');
    expect(wrapper.find('button').attributes('aria-expanded')).toBe('true');
    const pop = picker()!;
    expect(wrapper.element.contains(pop)).toBe(false);
    expect(pop.parentElement!.classList).toContain('fixed');
    expect(pop.querySelector<HTMLSelectElement>('[data-test="hour"]')!.value).toBe('21');
    expect(pop.querySelector('[aria-pressed="true"]')!.textContent!.trim()).toBe('23');
  });

  it('a picked day and hour come back as UTC, and the calendar closes', async () => {
    const wrapper = mountField('');
    await wrapper.find('button').trigger('click');
    const pop = picker()!;
    const day15 = [...pop.querySelectorAll<HTMLButtonElement>('[data-test="day"]')].find(
      (b) => b.textContent!.trim() === '15' && b.classList.contains('text-secondary'),
    )!;
    day15.click();
    await flushPromises();
    const hour = pop.querySelector<HTMLSelectElement>('[data-test="hour"]')!;
    hour.value = '22';
    hour.dispatchEvent(new Event('change'));
    await flushPromises();
    pop.querySelector<HTMLButtonElement>('[data-test="date-ok"]')!.click();
    await flushPromises();
    const iso = wrapper.props('modelValue');
    expect(iso).toMatch(/-15T22:00:00\.000Z$/);
    expect(picker()).toBeNull();
  });

  it('closes on Escape and on a click outside, but not on a click in its field', async () => {
    const wrapper = mountField('');
    await wrapper.find('button').trigger('click');
    wrapper.find('button').element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await flushPromises();
    expect(picker()).not.toBeNull();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flushPromises();
    expect(picker()).toBeNull();

    await wrapper.find('button').trigger('click');
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await flushPromises();
    expect(picker()).toBeNull();
    expect(wrapper.props('modelValue')).toBe('');
  });
});
