/**
 * Tests for ObservatoriesDialog.vue and the drag it shares with "Ordre d'affichage" (`useListDrag`): a row dragged by
 * its handle takes its new place, a search keeps the hidden ones in theirs, a single observatory has no handle.
 * happy-dom has no layout: each row is given a box 40 px high, by its place in the list.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';

vi.mock('@myastrosky/app-state/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getObservatories: vi.fn(),
  updateObservatory: vi.fn(),
}));
const showErrorToast = vi.hoisted(() => vi.fn());
vi.mock('../../src/toast', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  showErrorToast,
}));

import { getObservatories, updateObservatory } from '@myastrosky/app-state/api';
import type { ObservatoryData } from '@myastrosky/core/domain/observatories';
import ObservatoriesDialog from '../../src/components/observatories/ObservatoriesDialog.vue';

const list = (...names: string[]): ObservatoryData[] =>
  names.map((name, position) => ({
    id: name,
    name,
    lat: 48.58,
    lon: 7.75,
    elevationM: null,
    elevationManual: false,
    eyeHeightM: 1.7,
    skyRegionId: null,
    timeZone: null,
    horizon: null,
    position,
  }));

const ROW = 40;
const rows = () => [...document.querySelectorAll<HTMLElement>('.observatory-row')];
const names = () => rows().map((r) => r.querySelector('.truncate')!.textContent);
const mouse = (type: string, clientY: number) =>
  new MouseEvent(type, { clientY, bubbles: true, cancelable: true });

let wrapper: ReturnType<typeof mount>;
async function open(...observatories: string[]) {
  vi.mocked(getObservatories).mockImplementation(() => Promise.resolve(list(...observatories)));
  wrapper = mount(ObservatoriesDialog, { attachTo: document.body });
  await flushPromises();
}
const grip = (name: string) =>
  rows()
    .find((r) => r.textContent!.includes(name))!
    .querySelector('.zorder-grip')!;
async function drag(name: string, toY: number) {
  const from = names().indexOf(name) * ROW + ROW / 2;
  grip(name).dispatchEvent(mouse('mousedown', from));
  document.dispatchEvent(mouse('mousemove', toY));
  document.dispatchEvent(mouse('mouseup', toY));
  await flushPromises();
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(updateObservatory).mockResolvedValue(undefined);
  setActivePinia(createPinia());
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const boxes = [...(this.parentElement?.children ?? [])].filter((e) =>
      e.matches('.observatory-row, .zorder-placeholder'),
    );
    const at = boxes.indexOf(this);
    return at < 0 ? new DOMRect(0, 0, 300, 1000) : new DOMRect(0, at * ROW, 300, ROW);
  });
});
afterEach(() => {
  wrapper.unmount();
  vi.restoreAllMocks();
});

describe('the observatories window', () => {
  it('puts a dragged observatory at its new place and saves it', async () => {
    await open('Jardin', 'Donon', 'Schlucht');
    await drag('Jardin', 115);
    expect(names()).toEqual(['Donon', 'Schlucht', 'Jardin']);
    expect(vi.mocked(updateObservatory).mock.calls).toEqual([
      ['Donon', { position: 0 }],
      ['Schlucht', { position: 1 }],
      ['Jardin', { position: 2 }],
    ]);
    await drag('Jardin', 2);
    expect(names()).toEqual(['Jardin', 'Donon', 'Schlucht']);
  });

  it('saves nothing when the row is dropped where it was', async () => {
    await open('Jardin', 'Donon', 'Schlucht');
    await drag('Donon', 62);
    expect(names()).toEqual(['Jardin', 'Donon', 'Schlucht']);
    expect(updateObservatory).not.toHaveBeenCalled();
    expect(document.querySelector('.zorder-placeholder')).toBeNull();
    expect(document.querySelector('.observatory-row-dragging')).toBeNull();
  });

  it('keeps the place of the observatories a search hides', async () => {
    await open('Col A', 'Jardin', 'Col B');
    const search = document.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'col';
    search.dispatchEvent(new Event('input'));
    await flushPromises();
    await drag('Col B', 2);
    expect(names()).toEqual(['Col B', 'Col A']);
    search.value = '';
    search.dispatchEvent(new Event('input'));
    await flushPromises();
    expect(names()).toEqual(['Col B', 'Jardin', 'Col A']);
  });

  it('says the order was not saved and shows the stored one', async () => {
    await open('Jardin', 'Donon');
    vi.mocked(updateObservatory).mockRejectedValueOnce(new Error('disk full'));
    await drag('Jardin', 75);
    expect(showErrorToast).toHaveBeenCalledOnce();
    expect(names()).toEqual(['Jardin', 'Donon']);
  });

  it('has no handle for a single observatory', async () => {
    await open('Jardin');
    expect(rows()).toHaveLength(1);
    expect(document.querySelector('.zorder-grip')).toBeNull();
  });

  it('leaves nothing on the page when it closes in the middle of a drag', async () => {
    await open('Jardin', 'Donon');
    grip('Jardin').dispatchEvent(mouse('mousedown', 20));
    expect(document.body.lastElementChild!.className).toContain('observatory-row-dragging');
    wrapper.unmount();
    expect(rows()).toHaveLength(0);
  });
});
