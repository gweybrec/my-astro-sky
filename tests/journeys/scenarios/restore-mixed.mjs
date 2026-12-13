// A backup of another phone to restore: some of it is here already, the same or changed, the rest is new.
import { seedMixedBackup } from '../lib/mixed-backup.mjs';
import * as demo from './demo.mjs';

export const description =
  'Sauvegarde d’un autre téléphone : éléments nouveaux, identiques et modifiés';
export const clock = demo.clock;
export const replay = demo.replay;

export async function seed(context) {
  return seedMixedBackup(context, await demo.seed(context));
}
