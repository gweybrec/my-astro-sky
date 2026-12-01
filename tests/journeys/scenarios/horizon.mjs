// The everyday state, with the relief horizon of "Jardin, Strasbourg" computed: from the elevation tiles and the peak
// of replay/horizon.json (made in the sandbox; no position leaves the machine), saved as the app saves it.
import { api } from '../lib/seed.mjs';
import * as demo from './demo.mjs';

export const description =
  'Horizon du relief calculé pour l’observatoire Jardin, Strasbourg (relief simulé)';
export const clock = demo.clock;
export const replay = demo.replay;

export async function seed(context) {
  const seeded = await demo.seed(context);
  const profile = await api(context.base, 'GET', '/api/horizon?lat=48.58&lon=7.75');
  await api(context.base, 'PATCH', `/api/observatories/${seeded.ids.observatory}`, {
    horizon: profile,
  });
  return seeded;
}
