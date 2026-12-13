// The everyday state, with two visited skies and the two packages the boards of the shared skies open: a newer one of a
// visited sky, and one of a sky never visited.
import fs from 'node:fs';
import path from 'node:path';
import { openSharedSky, writeOtherSharedSky } from '../lib/seed.mjs';
import * as demo from './demo.mjs';

export const description = 'Deux ciels visités';
export const clock = demo.clock;
export const replay = demo.replay;

export async function seed(context) {
  const { base, dir } = context;
  const seeded = await demo.seed(context, { visit: false });
  const write = (name, day, changes = {}) =>
    writeOtherSharedSky(base, name, path.join(dir, `${name} ${day}.myastrosky`), {
      sharedAt: `${day}T12:00:00.000Z`,
      ...changes,
    });
  const sameSky = { skyId: undefined };
  await openSharedSky(base, fs.readFileSync(await write('Club astro des Vosges', '2026-10-15')));
  const visit = await openSharedSky(
    base,
    fs.readFileSync(await write('Marie Dupont', '2026-11-02', sameSky)),
  );
  return {
    ...seeded,
    ids: { ...seeded.ids, visitSky: visit.sky, visitPhoto: visit.photo },
    files: {
      ...seeded.files,
      sharedSky: await write('Marie Dupont', '2026-11-12', sameSky),
      otherSky: await write('Lucie Martin', '2026-11-08'),
    },
  };
}
