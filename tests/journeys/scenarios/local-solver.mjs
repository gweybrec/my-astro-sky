// The everyday state, with ASTAP and solve-field set up on this computer: their paths name the sandbox's fake solvers
// (lib/sandbox.mjs), which answer their version and solve any picture with the M1 WCS of tests/fixtures/solve-field/.
// No program is started.
import { api } from '../lib/seed.mjs';
import * as demo from './demo.mjs';

export const description = 'Solveurs locaux ASTAP et solve-field configurés (simulés, champ de M1)';
export const clock = demo.clock;
export const replay = demo.replay;

export async function seed(context) {
  const seeded = await demo.seed(context);
  await api(context.base, 'PUT', '/api/settings', {
    ASTAP_PATH: 'journeys-fake-astap',
    SOLVE_FIELD_PATH: 'journeys-fake-solve-field',
  });
  return seeded;
}
