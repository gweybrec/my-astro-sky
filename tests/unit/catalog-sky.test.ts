import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CatalogSkyMap, galacticEquator, mollweide } from '@myastrosky/render/catalog-sky';
import type { CatalogEntry } from '@myastrosky/core/catalog/dso-registry';
import type { DSO } from '@myastrosky/core/types';
import { CATALOG_SKY } from '@myastrosky/core/canvas-theme';

const entry = (id: string, ra: number, dec: number, photographed = false): CatalogEntry => ({
  dso: { id, ra, dec, type: 'EN', majAxis: null, minAxis: null, pa: 0, rating: 3 } as DSO,
  designation: id,
  photographed,
});

describe('the oval of the whole sky', () => {
  it('puts RA 0h in the middle, the poles at the top and the bottom, RA growing to the left', () => {
    expect(mollweide(0, 0)).toEqual({ x: -0, y: 0 });
    expect(mollweide(90, 0).x).toBeCloseTo(-0.5);
    expect(mollweide(270, 0).x).toBeCloseTo(0.5);
    expect(mollweide(123, 90).y).toBeCloseTo(1);
    expect(mollweide(123, -90).y).toBeCloseTo(-1);
  });

  it('keeps every object inside the oval', () => {
    for (let ra = 0; ra < 360; ra += 15)
      for (let dec = -90; dec <= 90; dec += 10) {
        const p = mollweide(ra, dec);
        expect(p.x * p.x + p.y * p.y).toBeLessThanOrEqual(1.0001);
      }
  });

  it('draws the Milky Way through the galactic centre and Cassiopeia', () => {
    const centre = galacticEquator(0);
    expect(centre.ra).toBeCloseTo(266.4, 1);
    expect(centre.dec).toBeCloseTo(-28.9, 1);
    expect(galacticEquator(122.932).dec).toBeCloseTo(62.87, 1);
  });
});

describe('the map of a catalogue', () => {
  let canvas: HTMLCanvasElement;
  const onPick = vi.fn();
  let map: CatalogSkyMap;

  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => (run(), 0));
    canvas = document.createElement('canvas');
    Object.defineProperty(canvas, 'clientWidth', { value: 400 });
    Object.defineProperty(canvas, 'clientHeight', { value: 400 });
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (o, k: string) => o[k] ?? (k === 'measureText' ? () => ({ width: 40 }) : () => {}),
    });
    canvas.getContext = (() => ctx) as never;
    onPick.mockClear();
    map = new CatalogSkyMap(canvas, { onPick });
    map.setEntries([entry('NGC1', 0, 90), entry('NGC2', 90, 40), entry('NGC3', 90, 38, true)]);
  });
  afterEach(() => {
    map.destroy();
    vi.unstubAllGlobals();
  });

  const at = (type: string, x: number, y: number, id = 1) =>
    canvas.dispatchEvent(
      Object.assign(new Event(type), {
        pointerId: id,
        pointerType: 'touch',
        clientX: x,
        clientY: y,
      }),
    );

  it('opens on the pole, and a tap picks the object under it', () => {
    at('pointerdown', 201, 199);
    at('pointerup', 201, 199);
    expect(onPick).toHaveBeenLastCalledWith(expect.objectContaining({ designation: 'NGC1' }));
  });

  it('a tap on an empty place picks none', () => {
    at('pointerdown', 20, 20);
    at('pointerup', 20, 20);
    expect(onPick).toHaveBeenLastCalledWith(null);
  });

  it('a drag moves the sky and picks nothing', () => {
    at('pointerdown', 200, 200);
    at('pointermove', 260, 200);
    at('pointerup', 260, 200);
    expect(onPick).not.toHaveBeenCalled();
    expect(map.pick(260, 200)?.designation).toBe('NGC1');
    expect(map.pick(200, 200)).toBeNull();
  });

  it('goes to an object: it is in the middle, near enough to tell its neighbour apart', () => {
    map.goTo('NGC2');
    expect(map.pick(200, 200)?.designation).toBe('NGC2');
    // The other one, 2° south, is away from the middle now (at the right: RA 6h).
    expect(map.pick(230, 200)?.designation).not.toBe('NGC1');
    expect(map.pick(200, 330)).toBeNull();
  });

  it('names the objects from a small zoom on, and not on the whole sky', () => {
    const texts: string[] = [];
    (canvas.getContext('2d') as unknown as Record<string, unknown>).fillText = (text: string) =>
      texts.push(text);
    map.render();
    expect(texts).not.toContain('NGC 3');
    const wheel = new Event('wheel', { cancelable: true });
    // 3.3 times nearer, about the photographed object (at the right of the pole: RA 6h).
    canvas.dispatchEvent(Object.assign(wheel, { deltaY: -750, clientX: 255, clientY: 200 }));
    expect(texts).toContain('NGC 3');
  });

  it('draws a missing object as a ring, a photographed one as a full mark', () => {
    const drawn: string[] = [];
    const ctx = canvas.getContext('2d') as unknown as Record<string, unknown>;
    for (const way of ['fill', 'stroke'])
      ctx[way] = () => drawn.push(`${way} ${ctx[`${way}Style`] as string}`);
    map.render();
    expect(drawn).toContain(`stroke ${CATALOG_SKY.missingRing}`);
    expect(drawn).toContain(`fill ${CATALOG_SKY.photographed}`);
    expect(drawn).not.toContain(`fill ${CATALOG_SKY.missing}`);
  });

  it('keeps a large catalogue readable: missing objects are dots, only the photographed ones are named', () => {
    const many = Array.from({ length: 1501 }, (_, i) => entry(`NGC${1000 + i}`, i % 360, 60));
    map.setEntries([
      entry('NGC3', 90, 38, true),
      ...many.map((e) => ({ ...e, dso: { ...e.dso, rating: 5 } })),
    ]);
    const texts: string[] = [];
    const drawn: unknown[] = [];
    const ctx = canvas.getContext('2d') as unknown as Record<string, unknown>;
    ctx.fillText = (text: string) => texts.push(text);
    ctx.stroke = () => drawn.push(ctx.strokeStyle);
    const wheel = new Event('wheel', { cancelable: true });
    canvas.dispatchEvent(Object.assign(wheel, { deltaY: -750, clientX: 255, clientY: 200 }));
    expect(texts.filter((text) => text.startsWith('NGC'))).toEqual(['NGC 3']);
    expect(drawn).not.toContain(CATALOG_SKY.missingRing);
  });

  it('two fingers zoom about the place between them', () => {
    at('pointerdown', 190, 200, 1);
    at('pointerdown', 210, 200, 2);
    at('pointermove', 400, 200, 2);
    at('pointerup', 400, 200, 2);
    at('pointerup', 190, 200, 1);
    expect(onPick).not.toHaveBeenCalled();
    expect(map.pick(200, 200)).toBeNull();
  });
});
