// The everyday state, with an astrometry.net key, and astrometry.net refusing the list of submissions (too many
// requests): "Réutiliser une solution" has nothing to show. Nothing reaches astrometry.net.
import * as solveSuccess from './solve-success.mjs';

export const description = 'astrometry.net refuse la liste des soumissions (trop de requêtes)';
export const clock = solveSuccess.clock;
export const replay = ['astrometry-myjobs-refused.json', ...solveSuccess.replay];
export const seed = solveSuccess.seed;
