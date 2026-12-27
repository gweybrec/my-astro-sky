// The everyday state with ASTAP on this computer (faked, as in `local-solver`) and an astrometry.net that never finishes
// (scenario `solve-unfinished`). Nothing reaches astrometry.net.
import { api } from '../lib/seed.mjs';
import * as unfinished from './solve-unfinished.mjs';

export const description = 'Seiza, ASTAP et une résolution astrometry.net non terminée';
export const clock = unfinished.clock;
export const replay = unfinished.replay;
export const timerScale = unfinished.timerScale;

export async function seed(context) {
  const seeded = await unfinished.seed(context);
  await api(context.base, 'PUT', '/api/settings', { ASTAP_PATH: 'journeys-fake-astap' });
  return seeded;
}
