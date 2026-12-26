/** @myastrosky/core/seiza: the solver's arguments, and what is read from its answer. */
import { describe, expect, it } from 'vitest';
import { readSeizaOutput, seizaArgs } from '@myastrosky/core/seiza';

const CD = 1 / 3600;
const answer = (cd2_2: number) =>
  `solved=1\r\nwidth=1000\r\nheight=800\r\ncrpix1=500\r\ncrpix2=200\r\ncrval1=83.6\r\ncrval2=22\r\n` +
  `cd1_1=${-CD}\r\ncd1_2=0\r\ncd2_1=0\r\ncd2_2=${cd2_2}\r\nstars=40\r\n`;

describe('seizaArgs', () => {
  it('gives the files, then the position and the scales, the likeliest first', () => {
    expect(seizaArgs('a.jpg', 's.bin', 'tmp', { ra: 83.6, dec: -5.4, scales: [1.5, 3] })).toEqual([
      'a.jpg',
      's.bin',
      'tmp',
      '83.6',
      '-5.4',
      '1.5,3',
    ]);
  });
});

describe('readSeizaOutput', () => {
  /** The declination read at the top and at the bottom of the photo. */
  const decs = (output: string, file: string) => {
    const read = readSeizaOutput(output, file);
    if (read.kind !== 'solved') throw new Error(read.kind);
    const points = [...read.correspondences].sort((a, b) => a.photoY - b.photoY);
    return [points[0], points[points.length - 1]].map((p) => p.starDec!);
  };

  it('places a picture, whose rows start at its top', () => {
    const [top, bottom] = decs(answer(-CD), 'M1.jpg');
    expect(top).toBeGreaterThan(bottom);
  });

  it('places a FITS file, whose rows start at its bottom', () => {
    const [top, bottom] = decs(answer(CD), 'M1.fit');
    expect(top).toBeGreaterThan(bottom);
  });

  it('tells a photo it did not find from a file it could not read', () => {
    expect(readSeizaOutput('solved=0\nerror=no match\n', 'a.jpg')).toEqual({ kind: 'unsolved' });
    expect(readSeizaOutput('error=bad header\n', 'a.jpg')).toEqual({
      kind: 'error',
      detail: 'bad header',
    });
    expect(readSeizaOutput('', 'a.jpg').kind).toBe('error');
    // Cut short: a value is missing.
    expect(readSeizaOutput('solved=1\nwidth=1000\n', 'a.jpg').kind).toBe('error');
  });
});
