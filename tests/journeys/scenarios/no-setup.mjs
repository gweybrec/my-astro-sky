// An observatory and no equipment: Cibles asks for a setup (without an observatory, it asks for that one first).
import { api } from '../lib/seed.mjs';
import * as empty from './empty.mjs';

export const description = 'Un observatoire, aucun setup';
export const clock = empty.clock;
export const replay = empty.replay;

export async function seed({ base }) {
  const observatory = await api(base, 'POST', '/api/observatories', {
    name: 'Jardin, Strasbourg',
    lat: 48.58,
    lon: 7.75,
    elevationM: 142,
  });
  return {
    ids: { observatory: observatory.id },
    storage: {
      // Cibles keeps its own observatory, in a record read only with a setup: here one deleted since.
      'targets-prefs-v3': JSON.stringify({
        setupId: 'deleted-setup',
        observatoryId: observatory.id,
      }),
    },
  };
}
