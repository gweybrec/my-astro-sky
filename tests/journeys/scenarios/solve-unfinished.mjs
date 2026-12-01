// The everyday state, with an astrometry.net key: adding a photo solves it online, astrometry.net never finishes
// (replay/astrometry-running.json), and the server stops following it after its time budget, shortened here
// (`timerScale`): the solve is "not finished", and goes on at astrometry.net. Nothing reaches astrometry.net.
import { api } from '../lib/seed.mjs';
import * as demo from './demo.mjs';

export const description = 'Résolution astrometry.net non terminée (le serveur cesse de la suivre)';
export const clock = demo.clock;
export const replay = ['astrometry-running.json', ...demo.replay];
// 15 minutes of following become about 9 seconds.
export const timerScale = 0.01;

export async function seed(context) {
  const seeded = await demo.seed(context);
  await api(context.base, 'PUT', '/api/settings', { apiKey: 'journeys-fake-key' });
  return seeded;
}
