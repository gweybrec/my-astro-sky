// The everyday state with a photo of NGC 7331 taken three days after SN 2026aaiv was found: identifying supernovae
// on it finds that one and AT 2026acui, reported the next day (replay identify-supernova.json).
import * as demo from './demo.mjs';
import { api, uploadPhoto } from '../lib/seed.mjs';

export const description =
  'Données habituelles, avec une photo de NGC 7331 où chercher des supernovae';
export const clock = demo.clock;
export const replay = ['identify-supernova.json', ...demo.replay];

// 1200 × 800 px centred on RA 339.61°, Dec +34.40°, 2.7″ a pixel, north up: NGC 7331 and SN 2026aaiv on its right,
// AT 2026acui on its left.
const NGC7331_FRAME = {
  width: 1200,
  height: 800,
  stars: [
    [150, 100, 340.02013, 34.62431],
    [1050, 150, 339.20005, 34.58681],
    [600, 700, 339.61, 34.175],
  ],
};

export async function seed(context) {
  const seeded = await demo.seed(context);
  const photo = await uploadPhoto(context.base, 'NGC7331_2026-09-04.jpg', NGC7331_FRAME, {
    dsoIds: ['NGC7331'],
  });
  await api(context.base, 'PATCH', `/api/photos/${photo.id}/metadata`, {
    dsoIds: ['NGC7331'],
    observationDate: '2026-09-04T21:00:00.000Z',
  });
  return seeded;
}
