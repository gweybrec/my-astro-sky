// The everyday state with every way to solve: Seiza, ASTAP on this computer (faked, as in `local-solver`) and an
// astrometry.net key, whose solves fail (replay/astrometry-failure.json). Nothing reaches astrometry.net.
import { api } from '../lib/seed.mjs';
import * as failure from './solve-failure.mjs';

export const description = 'Seiza, ASTAP et une clé astrometry.net (échec en ligne)';
export const clock = failure.clock;
export const replay = failure.replay;

export async function seed(context) {
  const seeded = await failure.seed(context);
  await api(context.base, 'PUT', '/api/settings', { ASTAP_PATH: 'journeys-fake-astap' });
  return seeded;
}
