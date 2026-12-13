// The everyday state, with an observatory whose page has everything filled in (Col du Donon: its sky region, its computed horizon,
// its plans) and four observatories to choose from, as the boards of the observatory pages show.
import { api } from '../lib/seed.mjs';
import * as demo from './demo.mjs';

export const description =
  'Observatoire complet (horizon calculé, région, plans) et quatre observatoires';
export const clock = demo.clock;
export const replay = demo.replay;

const DONON = { lat: 48.513, lon: 7.165 };
// A skyline of hills, one altitude a degree.
const SKYLINE = Array.from({ length: 360 }, (_, az) =>
  Number((4 + 3 * Math.sin((az * Math.PI) / 60)).toFixed(2)),
);

export async function seed(context) {
  const { base } = context;
  const seeded = await demo.seed(context);
  const donon = seeded.ids.mountainObservatory;
  await api(base, 'PATCH', `/api/observatories/${donon}`, {
    horizon: {
      ...DONON,
      obsHeightM: 1.7,
      azStepDeg: 1,
      alts: SKYLINE,
      layers: [{ maxDistKm: 20, alts: SKYLINE }],
      source: 'auto',
    },
  });
  for (const [name, lat, lon, elevationM] of [
    ['Champ du Feu', 48.396, 7.268, 1099],
    ['Ferme des étoiles, Gers', 43.82, 0.75, 180],
  ])
    await api(base, 'POST', '/api/observatories', { name, lat, lon, elevationM });
  for (const name of ['Nuit au Donon, mars', 'Messier marathon']) {
    const plan = await api(base, 'POST', '/api/plans', { name });
    await api(base, 'PUT', `/api/plans/${plan.id}`, {
      nightOf: '2027-03-06',
      setupId: seeded.ids.setup,
      ...DONON,
      observatoryId: donon,
    });
  }
  return seeded;
}
