/**
 * What a plate solve is told about a photo, on the desktop and the phone: the target object, the focal length and the
 * pixel size. They are filled in from what is known of the photo (`prefillSolveHint`), and the two last give the
 * picture's scale (`solveScales`), which every solver works from.
 */
import { getDSOById, getDSOs, sortDsoIdsByImportance } from './catalog/dso-registry';
import { headerFacts, type FitsCard, type FitsHeaderFacts } from './fits-header';
import { stripExtension } from './photo-name-match';
import { searchDSOs } from './search';
import type { DSO } from './types';

/** The three fields as typed, and the position of the target object once it is known. */
export interface SolveHint {
  targetText: string;
  target: { ra: number; dec: number } | null;
  /** Focal length, in mm. */
  focal: string;
  /** Pixel size, in µm. */
  pixel: string;
  /** What the app itself wrote in each field: it may write over that, never over what was typed. */
  filled: { targetText: string; focal: string; pixel: string };
}

export function emptySolveHint(): SolveHint {
  return {
    targetText: '',
    target: null,
    focal: '',
    pixel: '',
    filled: { targetText: '', focal: '', pixel: '' },
  };
}

/** A typed length as a number (a comma is read as the decimal point), or null when it is empty or not above 0. */
export function hintNumber(text: string): number | null {
  const value = Number(text.trim().replace(',', '.'));
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** The object, the focal length and the pixel size are all known: what Seiza needs. */
export function isSolveHintComplete(hint: SolveHint): boolean {
  return !!hint.target && hintNumber(hint.focal) !== null && hintNumber(hint.pixel) !== null;
}

/** Arcseconds per pixel of a camera with pixels of `pixelUm` µm behind a focal length of `focalMm` mm. */
const arcsecPerPixel = (focalMm: number, pixelUm: number) => (206.265 * pixelUm) / focalMm;

/**
 * The scales the photo may have (arcseconds per pixel, the likeliest first); empty when the focal length or the pixel
 * size is missing. Binning (or a picture saved at half its size) doubles the scale, and nothing says for sure whether
 * the pixel size counts it: both are given, unless the header says that the camera did not bin.
 */
export function solveScales(hint: SolveHint, cards?: readonly FitsCard[] | null): number[] {
  const focal = hintNumber(hint.focal);
  const pixel = hintNumber(hint.pixel);
  if (focal === null || pixel === null) return [];
  const scale = arcsecPerPixel(focal, pixel);
  const binning = cardFacts(cards).binning ?? 2;
  return binning > 1 ? [scale, scale * binning] : [scale];
}

/** The facts of a header from its kept cards (`headerFacts`, which reads a parsed header). */
export function cardFacts(cards: readonly FitsCard[] | null | undefined): FitsHeaderFacts {
  const parsed: Record<string, number | string> = {};
  for (const { key, value } of cards ?? []) {
    if (key in parsed) continue;
    const number = Number(value);
    parsed[key] = value.trim() !== '' && Number.isFinite(number) ? number : value;
  }
  return headerFacts(parsed);
}

/** The target field was typed in: its object is known at once when the text names one exactly, else once one is picked. */
export function typeTarget(hint: SolveHint, text: string): void {
  const dso = text.trim() ? exactObject(text) : null;
  hint.targetText = text;
  hint.target = dso ? { ra: dso.ra, dec: dso.dec } : null;
}

/** What is known of the photo. */
export interface SolveHintSources {
  /** The header cards of its file. */
  cards?: readonly FitsCard[] | null;
  /** The focal length (with the reducer or barlow) and the pixel size of its equipment. */
  optics?: { effectiveFocalMm: number; pixelSizeUm: number | null } | null;
  dsoIds: readonly string[];
  fileName: string;
}

/** A catalogue number anywhere in a text: "M31_L_300s", "2026-01-12 NGC 7000", "sh2-101 Ha". */
const CATALOG_NUMBER =
  /(?<![a-z0-9])(messier|m|ngc|ic|sh\s*2|lbn|ldn|vdb|abell|barnard)[\s_-]*(\d+)(?!\d)/gi;

/** The first object of the catalogue that a file name or a header text names by its number. */
export function objectNamedIn(text: string): DSO | null {
  for (const [, prefix, number] of text.matchAll(CATALOG_NUMBER)) {
    const catalog = prefix.toLowerCase() === 'messier' ? 'M' : prefix;
    const found = exactObject(`${catalog}${number}`);
    if (found) return found;
  }
  return null;
}

/** The object a text names exactly, by its number or its name; not one that only starts alike. */
export function exactObject(text: string): DSO | null {
  const best = searchDSOs(text, 1)[0];
  // `searchDSOs`: 100 and over for the number itself, 80 to 89 for the name itself.
  return best && (best.score >= 100 || (best.score >= 80 && best.score < 90)) ? best.dso : null;
}

/** The object of the photo: the one its header names, the first of its own, else the one its file name names. */
function targetOf(
  sources: SolveHintSources,
  facts: FitsHeaderFacts,
): Pick<SolveHint, 'targetText' | 'target'> | null {
  if (getDSOs().length > 0) {
    const [first] = sortDsoIdsByImportance(sources.dsoIds);
    const dso =
      (facts.object ? (exactObject(facts.object) ?? objectNamedIn(facts.object)) : null) ??
      (first ? getDSOById(first) : null) ??
      objectNamedIn(stripExtension(sources.fileName));
    if (dso) return { targetText: dso.id, target: { ra: dso.ra, dec: dso.dec } };
  }
  if (facts.centerRa === undefined || facts.centerDec === undefined) return null;
  // An object the catalogue does not have, or none: the header still says where the telescope pointed.
  return {
    targetText: facts.object ?? `${facts.centerRa.toFixed(2)}° ${facts.centerDec.toFixed(2)}°`,
    target: { ra: facts.centerRa, dec: facts.centerDec },
  };
}

/** A number as it is written in a field: at most two decimals, none when they are zeros. */
const written = (value: number | null | undefined) =>
  value ? String(Math.round(value * 100) / 100) : '';

/**
 * Fills in the fields that are empty, or that the app filled in itself: from the file, else from the equipment. Called
 * again when one of them changes (another equipment is chosen); what was typed stays.
 */
export function prefillSolveHint(hint: SolveHint, sources: SolveHintSources): void {
  const facts = cardFacts(sources.cards);
  const free = (key: 'targetText' | 'focal' | 'pixel') =>
    hint[key] === '' || hint[key] === hint.filled[key];

  if (free('targetText')) {
    const found = targetOf(sources, facts);
    hint.targetText = hint.filled.targetText = found?.targetText ?? '';
    hint.target = found?.target ?? null;
  }
  if (free('focal')) {
    hint.focal = hint.filled.focal = written(
      facts.focalLengthMm ?? sources.optics?.effectiveFocalMm,
    );
  }
  if (free('pixel')) {
    hint.pixel = hint.filled.pixel = written(facts.pixelSizeUm ?? sources.optics?.pixelSizeUm);
  }
}
