// The everyday data with no point of interest on any photo: the "Points d'intérêt" lists have nothing to show.
import * as demo from './demo.mjs';

export const description = "Données habituelles, sans point d'intérêt";
export const clock = demo.clock;
export const replay = demo.replay;

export const seed = (context) => demo.seed(context, { pois: false });
