// The everyday state, where Seiza solves the photo of M92 and never ends with the others (lib/sandbox.mjs).
import * as base from './demo.mjs';

export const description = 'Seiza : M92 résolue, les autres photos en cours';
export const clock = base.clock;
export const replay = base.replay;
export const seiza = 'running';
export const seed = base.seed;
