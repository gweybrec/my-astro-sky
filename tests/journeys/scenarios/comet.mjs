// The everyday state with a photo of comet C/2025 R2 (SWAN) on the evening of 2025-09-19: identifying comets on it
// finds R2 in the frame and C/2025 K1 (ATLAS) about 1.8° away, just outside it (tests/fixtures/comets).
import * as demo from './demo.mjs';
import { api, uploadPhoto } from '../lib/seed.mjs';

export const description =
  'Données habituelles, avec une photo de comète et une autre comète juste hors du cadre';
export const clock = demo.clock;
export const replay = demo.replay;

// 1200 × 800 px centred on C/2025 R2 at that time (RA 205.388°, Dec −11.991°), 3″ a pixel, north up.
const R2_FRAME = {
  width: 1200,
  height: 800,
  stars: [
    [150, 100, 205.77142, -11.74035],
    [1050, 150, 205.00536, -11.78201],
    [600, 700, 205.38842, -12.2406],
  ],
};

export async function seed(context) {
  const seeded = await demo.seed(context);
  const photo = await uploadPhoto(context.base, 'Comet_C2025R2_2025-09-19.jpg', R2_FRAME, {
    dsoIds: [],
  });
  await api(context.base, 'PATCH', `/api/photos/${photo.id}/metadata`, {
    dsoIds: [],
    observationDate: '2025-09-19T19:00:00.000Z',
  });
  return seeded;
}
