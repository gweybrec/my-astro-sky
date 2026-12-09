import { t } from '../i18n/index';
import type { TargetSuggestion } from '../target-recommender';

/** One warning of a target shown outside the user's criteria: its translation key and its text. */
export interface OutsideWarning {
  key: string;
  text: string;
}

/**
 * The warnings of a target shown outside the user's criteria, one per criterion it misses, in a fixed order:
 * "Too low · 19° < 20°", "Too high · 81° > 80°", "Too big for the frame", "Already photographed". The key names the
 * warning's badge (two warnings of one row are two pieces of the design system).
 */
export function outsideWarnings(
  s: Pick<TargetSuggestion, 'outside' | 'maxAltDeg'>,
  altRange: { minAltDeg: number; maxAltDeg: number },
): OutsideWarning[] {
  const reasons = s.outside ?? [];
  // The altitude as the row's facts print it, with a decimal when it would read as the limit itself (80.4° > 80°).
  const alt = (limit: number): string =>
    Math.round(s.maxAltDeg) === limit ? s.maxAltDeg.toFixed(1) : s.maxAltDeg.toFixed(0);
  const warnings: OutsideWarning[] = [];
  const add = (key: string, params?: Record<string, string | number>): void => {
    warnings.push({ key, text: t(key, params) });
  };
  if (reasons.includes('too-low'))
    add('targets.outside.tooLow', { alt: alt(altRange.minAltDeg), min: altRange.minAltDeg });
  if (reasons.includes('too-high'))
    add('targets.outside.tooHigh', { alt: alt(altRange.maxAltDeg), max: altRange.maxAltDeg });
  if (reasons.includes('too-big')) add('targets.outside.tooBig');
  if (reasons.includes('photographed')) add('targets.outside.photographed');
  return warnings;
}

/** The texts of `outsideWarnings`. */
export function outsideLabels(
  s: Pick<TargetSuggestion, 'outside' | 'maxAltDeg'>,
  altRange: { minAltDeg: number; maxAltDeg: number },
): string[] {
  return outsideWarnings(s, altRange).map((w) => w.text);
}
