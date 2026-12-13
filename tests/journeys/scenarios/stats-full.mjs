// The everyday state, with a photo that holds objects of every catalogue: the statistics then show bars filled in part, as their
// boards do.
import fs from 'node:fs';
import path from 'node:path';
import { api } from '../lib/seed.mjs';
import { repo } from '../lib/start.mjs';
import * as demo from './demo.mjs';

export const description = 'Objets de tous les catalogues déjà photographiés (statistiques)';
export const clock = demo.clock;
export const replay = demo.replay;

/** How many objects of each catalogue are photographed, by the start of their ids; the few of no catalogue all are. */
const PHOTOGRAPHED = {
  M: 71,
  NGC: 400,
  IC: 58,
  'SH2-': 23,
  LBN: 12,
  LDN: 4,
  vdB: 9,
  Abell: 2,
  Barnard: 6,
};

/**
 * The NGC objects photographed in the first constellations of the list (in French), as the boards of a catalogue show
 * them: how many, or which. None in the other first ones; the rest comes after them, from `LATER` on.
 */
const FIRST_NGC = {
  Aql: 2,
  And: ['M31', 'M32', 'M110'],
  Cas: 5,
  Cyg: ['NGC7000', 'NGC6992', 'NGC6995', 'NGC6888'],
  Dra: 3,
  UMa: 7,
};
const LATER = /^(Her|Hya|Leo|Lyr|Mon|Oph|Ori|Peg|Per|Psc|Sgr|Sco|Scl|Ser|Tau|Tri|Vir|Vul)$/;

export async function seed(context) {
  const seeded = await demo.seed(context);
  const { fields, data } = JSON.parse(
    fs.readFileSync(path.join(repo, 'public/data/dso.json'), 'utf8'),
  );
  const at = (name) => fields.indexOf(name);
  const objects = data.map((row) => ({
    id: row[at('id')],
    place: row[at('constellation')],
    ngc: [row[at('id')], ...(row[at('catalogs')] ?? [])].some((c) => /^NGC ?\d/.test(c)),
  }));
  const first = Object.entries(FIRST_NGC).flatMap(([place, wanted]) =>
    Array.isArray(wanted)
      ? wanted
      : objects
          .filter((o) => o.ngc && o.place === place)
          .slice(0, wanted)
          .map((o) => o.id),
  );
  const usable = objects.filter((o) => !o.ngc || LATER.test(o.place)).map((o) => o.id);
  const starts = Object.keys(PHOTOGRAPHED);
  const of = (start) => usable.filter((id) => new RegExp(`^${start}\\d`).test(id));
  const others = usable.filter((id) => !new RegExp(`^(${starts.join('|')})\\d`).test(id));
  const dsoIds = [
    ...new Set([
      ...first,
      ...starts.flatMap((start) => of(start).slice(0, PHOTOGRAPHED[start])),
      ...others,
    ]),
  ];
  await api(context.base, 'PATCH', `/api/photos/${seeded.ids.photo}/metadata`, { dsoIds });
  return seeded;
}
