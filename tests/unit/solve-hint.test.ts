/** @myastrosky/core/solve-hint: the target object, focal length and pixel size told to the solvers. */
import fs from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { setDsoCatalog } from '@myastrosky/core/catalog/dso-registry';
import {
  emptySolveHint,
  hintNumber,
  isSolveHintComplete,
  objectNamedIn,
  prefillSolveHint,
  solveScales,
  typeTarget,
} from '@myastrosky/core/solve-hint';

const card = (key: string, value: string) => ({ key, value, comment: '' });
const optics = { effectiveFocalMm: 1000, pixelSizeUm: 3.76 };
const nothing = { dsoIds: [], fileName: 'photo.jpg' };

beforeAll(() => {
  setDsoCatalog(JSON.parse(fs.readFileSync('public/data/dso.json', 'utf8')), {}, 'en');
});

describe('the typed lengths', () => {
  it('reads a comma or a point, and nothing that is not above 0', () => {
    expect(hintNumber(' 3,76 ')).toBe(3.76);
    expect(hintNumber('2032')).toBe(2032);
    for (const text of ['', 'abc', '0', '-5']) expect(hintNumber(text)).toBeNull();
  });

  it('gives the scale, and the doubled one unless the header says the camera did not bin', () => {
    const hint = { ...emptySolveHint(), focal: '1000', pixel: '5' };
    expect(solveScales(hint)).toEqual([expect.closeTo(1.0313, 3), expect.closeTo(2.0627, 3)]);
    expect(solveScales(hint, [card('XBINNING', '1')])).toHaveLength(1);
    expect(solveScales({ ...hint, focal: '' })).toEqual([]);
  });
});

describe('prefillSolveHint', () => {
  it('reads the header first, then the equipment', () => {
    const hint = emptySolveHint();
    prefillSolveHint(hint, {
      ...nothing,
      cards: [card('OBJECT', 'M 31'), card('FOCALLEN', '1280')],
      optics,
    });
    expect(hint).toMatchObject({ targetText: 'M31', focal: '1280', pixel: '3.76' });
    expect(hint.target!.ra).toBeCloseTo(10.68, 1);
    expect(isSolveHintComplete(hint)).toBe(true);
  });

  it("takes the photo's own object before the one its file name gives", () => {
    const hint = emptySolveHint();
    prefillSolveHint(hint, { dsoIds: ['M31'], fileName: 'NGC7000_Ha.fit' });
    expect(hint.targetText).toBe('M31');
    prefillSolveHint(hint, { dsoIds: [], fileName: 'NGC7000_Ha.fit' });
    expect(hint.targetText).toBe('NGC7000');
  });

  it('follows another equipment, but never writes over what was typed', () => {
    const hint = emptySolveHint();
    prefillSolveHint(hint, { ...nothing, optics });
    hint.pixel = '9';
    typeTarget(hint, 'M31');
    prefillSolveHint(hint, { ...nothing, optics: { effectiveFocalMm: 500, pixelSizeUm: 2.4 } });
    expect(hint).toMatchObject({ targetText: 'M31', focal: '500', pixel: '9' });
    prefillSolveHint(hint, nothing);
    expect(hint).toMatchObject({ focal: '', pixel: '9' });
  });
});

describe('the target object', () => {
  it('is known when the text names it exactly, and forgotten when the text changes', () => {
    const hint = emptySolveHint();
    typeTarget(hint, 'm31');
    expect(hint.target!.dec).toBeCloseTo(41.27, 1);
    typeTarget(hint, 'm3xyz');
    expect(hint.target).toBeNull();
  });

  it('is found by its number in a file name, not inside another word', () => {
    expect(objectNamedIn('2026-01-12 NGC_7000 Ha')?.id).toBe('NGC7000');
    expect(objectNamedIn('Messier 31_L')?.id).toBe('M31');
    expect(objectNamedIn('cam31')).toBeNull();
    expect(objectNamedIn('M310')).toBeNull();
  });
});
