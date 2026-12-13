// The everyday state, with a setup that has everything (a focal reducer, plans that use it) and a filter of the user's own, as the
// boards of the equipment pages show.
import { api } from '../lib/seed.mjs';
import * as demo from './demo.mjs';

export const description =
  'Setup complet (accessoire, plans) et un filtre ajouté par l’utilisateur';
export const clock = demo.clock;
export const replay = demo.replay;

export async function seed(context) {
  const { base } = context;
  const seeded = await demo.seed(context);
  const setup = await api(base, 'POST', '/api/gear-setups', {
    name: 'EdgeHD 8 réduit',
    telescopeId: 'celestron-edgehd-8',
    cameraId: 'zwo-asi2600mc',
    accessoryId: 'celestron-edgehd-8-reducer',
    enabled: true,
  });
  await api(base, 'POST', '/api/custom-gear', {
    type: 'filter',
    data: {
      brand: 'Baader',
      model: 'Ha 7nm',
      color: '#b42828',
      type: 'narrowband',
      subtype: 'Ha',
      mono_osc: 'both',
      center_nm: 656.3,
      fwhm_nm: 7,
    },
  });
  for (const name of ['Nuit du 2026-10-03', 'Cygne et Céphée']) {
    const plan = await api(base, 'POST', '/api/plans', { name });
    await api(base, 'PUT', `/api/plans/${plan.id}`, {
      nightOf: '2026-12-05',
      setupId: setup.id,
      lat: 48.58,
      lon: 7.75,
      observatoryId: seeded.ids.observatory,
    });
  }
  return seeded;
}
