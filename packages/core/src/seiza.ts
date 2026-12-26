/**
 * The Seiza solver, as the desktop's server and the phone app both run it: a separate program given the photo and what
 * is known of it (`SeizaHints`), which prints `key=value` lines.
 */
import type { PhotoCorrespondence } from './types';
import { isFitsFile } from './photo-formats';
import { wcsToCorrespondences } from './wcs';

/** What Seiza needs: the target object's position, in degrees, and the scales the photo may have (`solveScales`). */
export interface SeizaHints {
  ra: number;
  dec: number;
  scales: readonly number[];
}

/** Seiza gives up by itself after 20 seconds of search; past this, the program hangs and is stopped. */
export const SEIZA_TIMEOUT_MS = 120_000;

/** The program's arguments: the photo, the star file, an empty folder to write in, then the hints. */
export function seizaArgs(photo: string, stars: string, temp: string, hints: SeizaHints): string[] {
  return [photo, stars, temp, String(hints.ra), String(hints.dec), hints.scales.join(',')];
}

/** `unsolved`: the photo was read, its place not found. `error`: a file could not be read, or the program failed. */
export type SeizaAnswer =
  | { kind: 'solved'; correspondences: PhotoCorrespondence[] }
  | { kind: 'unsolved' }
  | { kind: 'error'; detail: string };

/** What the program printed about the photo `fileName`. */
export function readSeizaOutput(output: string, fileName: string): SeizaAnswer {
  const values = new Map<string, string>();
  for (const line of output.split(/\r?\n/)) {
    const at = line.indexOf('=');
    if (at > 0) values.set(line.slice(0, at), line.slice(at + 1));
  }
  if (values.get('solved') === '0') return { kind: 'unsolved' };
  const number = (key: string) => Number(values.get(key) ?? NaN);
  const width = number('width');
  const height = number('height');
  const wcs = {
    CRPIX1: number('crpix1'),
    CRPIX2: number('crpix2'),
    CRVAL1: number('crval1'),
    CRVAL2: number('crval2'),
    CD1_1: number('cd1_1'),
    CD1_2: number('cd1_2'),
    CD2_1: number('cd2_1'),
    CD2_2: number('cd2_2'),
    NAXIS1: width,
    NAXIS2: height,
  };
  if (values.get('solved') !== '1' || !Object.values(wcs).every(Number.isFinite)) {
    return { kind: 'error', detail: values.get('error') ?? output.trim() };
  }
  // The rows are counted in the order of the file: a FITS file starts with its bottom row.
  const correspondences = wcsToCorrespondences(wcs, width, height, isFitsFile(fileName));
  return correspondences.length > 0 ? { kind: 'solved', correspondences } : { kind: 'unsolved' };
}
