// The photo of the scenario "photo-to-add", and an astrometry.net that never finishes (scenario "solve-unfinished").
import * as unfinished from './solve-unfinished.mjs';
import { fillPhotoToPlace } from './photo-to-add.mjs';

export const description = 'Photo à résoudre aux infos remplies, résolution non terminée';
export const clock = unfinished.clock;
export const replay = unfinished.replay;
export const timerScale = unfinished.timerScale;

export async function seed(context) {
  const seeded = await unfinished.seed(context);
  await fillPhotoToPlace(context.base, seeded.ids);
  return seeded;
}
