// The same backup (scenario "restore-mixed"), two setups changed since: restoring it asks what to do with each ("Remplacer" or
// "Garder les deux").
import { seedMixedBackup } from '../lib/mixed-backup.mjs';
import * as demo from './demo.mjs';

export const description = 'Sauvegarde d’un autre téléphone, deux setups modifiés depuis';
export const clock = demo.clock;
export const replay = demo.replay;

export async function seed(context) {
  return seedMixedBackup(context, await demo.seed(context), { bothChanged: true });
}
