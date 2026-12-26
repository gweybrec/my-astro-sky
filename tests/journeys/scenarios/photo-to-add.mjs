// The everyday state with an astrometry.net key, and a photo stored "À résoudre" whose information is filled in: the page
// "Photo à ajouter" as its boards show it (objects, date, gear, exposures, labels, capture details). Nothing reaches astrometry.net.
import { api } from '../lib/seed.mjs';
import * as running from './solve-running.mjs';

export const description = 'Photo à résoudre dont les infos sont remplies';
export const clock = running.clock;
export const replay = running.replay;

/** Fills in the information of the photo stored without a place; `other` replaces some of it. */
export async function fillPhotoToPlace(base, ids, other = {}) {
  await api(base, 'PATCH', `/api/photos/${ids.photoToPlace}/metadata`, {
    dsoIds: ['M31', 'M32', 'M110'],
    observationDate: '2025-09-14T21:40:00.000Z',
    integrations: [
      { frames: 40, seconds: 180, filter: 'L' },
      { frames: 15, seconds: 240, filter: 'R' },
      { frames: 10, seconds: 240, filter: 'G' },
      { frames: 10, seconds: 240, filter: 'B' },
    ],
    gearSetupId: ids.setup,
    observatoryId: ids.observatory,
    labels: ['2025', 'LRGB', 'Galaxies', 'Askar FRA400', 'Ciel profond', 'Strasbourg', 'Balcon'],
    captureDetails: { gain: 100, offset: 50, ccdTemp: -10, binning: '1x1' },
    ...other,
  });
}

export async function seed(context) {
  const seeded = await running.seed(context);
  await fillPhotoToPlace(context.base, seeded.ids);
  return seeded;
}
