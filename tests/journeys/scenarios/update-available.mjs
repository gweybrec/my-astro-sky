// The everyday state, with a newer release announced by GitHub (the update notice).
import * as demo from './demo.mjs';

export const description = 'Une nouvelle version est disponible';
export const clock = demo.clock;
export const replay = ['update-available.json', ...demo.replay];
export const seed = demo.seed;
