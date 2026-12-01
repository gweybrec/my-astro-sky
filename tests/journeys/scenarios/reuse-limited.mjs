// The everyday state, with an astrometry.net key: the list of submissions loads once, then astrometry.net refuses
// (too many requests), so a refresh keeps the list shown and says why. Each state of this scenario that refreshes
// changes the server's answers: it is marked `changesData` (a fresh server after it). Nothing reaches astrometry.net.
import * as solveSuccess from './solve-success.mjs';

export const description =
  'astrometry.net liste les soumissions une fois, puis refuse (trop de requêtes)';
export const clock = solveSuccess.clock;
export const replay = ['astrometry-myjobs-refused-later.json', ...solveSuccess.replay];
export const seed = solveSuccess.seed;
