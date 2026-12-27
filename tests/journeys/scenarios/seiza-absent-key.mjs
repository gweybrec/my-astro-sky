// A copy of the app without the Seiza solver, no other solver on this computer, and an astrometry.net key.
import * as failure from './solve-failure.mjs';

export const description = 'Aucun solveur sur l’ordinateur, une clé astrometry.net';
export const clock = failure.clock;
export const replay = failure.replay;
export const seiza = 'absent';
export const seed = failure.seed;
