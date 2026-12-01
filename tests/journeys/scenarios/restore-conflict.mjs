// The everyday state, with one setup changed since the backup was made: restoring it asks what to do with that setup
// ("Remplacer" or "Garder les deux").
import { api } from '../lib/seed.mjs';
import * as demo from './demo.mjs';

export const description = 'Données habituelles, un setup modifié depuis la sauvegarde';
export const clock = demo.clock;
export const replay = demo.replay;

export async function seed(context) {
  const seeded = await demo.seed(context);
  // "C6 + ASI 178" now has another camera than in the backup.
  const setups = await api(context.base, 'GET', '/api/gear-setups');
  const c6 = setups.find((s) => s.name === 'C6 + ASI 178');
  await api(context.base, 'PUT', `/api/gear-setups/${c6.id}`, {
    ...c6,
    cameraId: 'zwo-asi183mc',
  });
  return seeded;
}
