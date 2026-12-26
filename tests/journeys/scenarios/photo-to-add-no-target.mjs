// The photo of `photo-to-add` with no object and no equipment: nothing tells its target object, focal length or pixel size.
import * as base from './photo-to-add.mjs';
import * as running from './solve-running.mjs';

export const description = 'Photo à ajouter, sans objet ni équipement';
export const clock = base.clock;
export const replay = base.replay;

export async function seed(context) {
  const seeded = await running.seed(context);
  await base.fillPhotoToPlace(context.base, seeded.ids, { dsoIds: [], gearSetupId: null });
  return seeded;
}
