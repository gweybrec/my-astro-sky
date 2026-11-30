// The everyday state with no network: every outside service is out of reach, the precise clock too.
import * as demo from './demo.mjs';

export const description = 'Données habituelles, sans réseau';
export const clock = demo.clock;
export const replay = [];
export const ntp = 'offline';
export const seed = demo.seed;
