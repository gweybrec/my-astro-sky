// The everyday state with no visited sky: the map and the gallery show the user's own sky, with no "Ciels affichés".
import * as demo from './demo.mjs';

export const description = 'Données habituelles, sans ciel visité';
export const clock = demo.clock;
export const replay = demo.replay;

export const seed = (context) => demo.seed(context, { visit: false });
