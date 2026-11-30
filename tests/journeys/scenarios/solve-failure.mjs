// The everyday state, with an astrometry.net key: adding a photo solves it online, and astrometry.net answers from
// replay/astrometry-failure.json. Nothing reaches astrometry.net.
import { api } from '../lib/seed.mjs';
import * as demo from './demo.mjs';

export const description = 'Résolution astrometry.net qui échoue';
export const clock = demo.clock;
export const replay = ['astrometry-failure.json', ...demo.replay];

export async function seed(context) {
  const seeded = await demo.seed(context);
  await api(context.base, 'PUT', '/api/settings', { apiKey: 'journeys-fake-key' });
  return seeded;
}
