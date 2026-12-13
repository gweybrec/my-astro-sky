// The everyday state, with an astrometry.net key: adding a photo solves it online, and astrometry.net answers from
// replay/astrometry-success.json; the account lists 12 submissions (astrometry-jobs.json). Nothing reaches astrometry.net.
import { api } from '../lib/seed.mjs';
import * as demo from './demo.mjs';

export const description = 'Résolution astrometry.net qui réussit (job 10796000, champ de M13)';
export const clock = demo.clock;
export const replay = ['astrometry-jobs.json', 'astrometry-success.json', ...demo.replay];

export async function seed(context) {
  const seeded = await demo.seed(context);
  await api(context.base, 'PUT', '/api/settings', { apiKey: 'journeys-fake-key' });
  return seeded;
}
