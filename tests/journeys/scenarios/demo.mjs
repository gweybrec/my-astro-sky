// The everyday state: equipment, plans (tonight's, a passed one, an archived one, a mosaic), placed photos with their
// details, a photo still to place, a comet photo, a sky region, two observatories, a visited shared sky.
import fs from 'node:fs';
import path from 'node:path';
import { buildFits } from '../../fixtures/fits-builders.ts';
import {
  api,
  COMET_FRAME,
  uploadPhoto,
  visitSharedSky,
  writeBackup,
  writeOtherSharedSky,
  writeSharedSky,
} from '../lib/seed.mjs';

const LAT = 48.58;
const LON = 7.75;

/** A small grey FITS picture of `width` × `height` with these header cards ("KEY     = value"), written to `file`. */
function writeFits(file, width, height, cards) {
  fs.writeFileSync(
    file,
    buildFits({
      bitpix: 16,
      naxis1: width,
      naxis2: height,
      pixels: new Array(width * height).fill(1000),
      extraCards: cards,
    }),
  );
  return file;
}

/** The cards of a TAN solution centred on the north celestial pole, 0.15° a pixel. */
const poleWcs = (width, height) => [
  "CTYPE1  = 'RA---TAN'",
  "CTYPE2  = 'DEC--TAN'",
  'CRVAL1  =                  0.0',
  'CRVAL2  =                 90.0',
  `CRPIX1  = ${String(width / 2 + 0.5).padStart(20)}`,
  `CRPIX2  = ${String(height / 2 + 0.5).padStart(20)}`,
  'CD1_1   =               -0.15',
  'CD1_2   =                  0.0',
  'CD2_1   =                  0.0',
  'CD2_2   =                 0.15',
];

export const description =
  'Données habituelles : setups, plans, photos placées et à placer, régions, observatoires';
// Saturday evening in Strasbourg, during astronomical night.
export const clock = '2026-11-28T20:30:00Z';
export const replay = ['identify.json', 'no-update.json', 'horizon.json'];

export async function seed({ base, dir }, visitOptions = {}) {
  const night = clock.slice(0, 10);

  const setup = await api(base, 'POST', '/api/gear-setups', {
    name: 'Newton 200 + ASI 183',
    telescopeId: 'celestron-c8-sct',
    cameraId: 'zwo-asi183mc',
    accessoryId: null,
    enabled: true,
  });
  const setup2 = await api(base, 'POST', '/api/gear-setups', {
    name: 'C6 + ASI 178',
    telescopeId: 'celestron-c6-sct',
    cameraId: 'zwo-asi178mc',
    accessoryId: null,
    enabled: true,
  });
  const smart = await api(base, 'POST', '/api/gear-setups', {
    name: 'Seestar S50',
    telescopeId: 'seestar-s50',
    cameraId: 'seestar-s50-camera',
    accessoryId: null,
    enabled: true,
  });

  const region = await api(base, 'POST', '/api/sky-regions', {
    name: 'Zone dégagée',
    color: '#4aa3ff',
    points: [
      { azDeg: 100, altDeg: 30 },
      { azDeg: 160, altDeg: 30 },
      { azDeg: 160, altDeg: 70 },
      { azDeg: 100, altDeg: 70 },
    ],
  });
  const observatory = await api(base, 'POST', '/api/observatories', {
    name: 'Jardin, Strasbourg',
    lat: LAT,
    lon: LON,
    elevationM: 142,
  });
  const mountain = await api(base, 'POST', '/api/observatories', {
    name: 'Col du Donon',
    lat: 48.513,
    lon: 7.165,
    elevationM: 727,
    skyRegionId: region.id,
  });

  const makePlan = async (name, setupId, dsoIds, changes = {}) => {
    const plan = await api(base, 'POST', '/api/plans', { name });
    await api(base, 'PUT', `/api/plans/${plan.id}`, {
      nightOf: night,
      setupId,
      lat: LAT,
      lon: LON,
      observatoryId: observatory.id,
      ...changes,
    });
    const entries = {};
    for (const dsoId of dsoIds) {
      entries[dsoId] = (await api(base, 'POST', `/api/plans/${plan.id}/entries`, { dsoId })).id;
    }
    return { id: plan.id, entries };
  };
  const tonight = await makePlan('Nuit d’hiver', setup.id, [
    'M42',
    'NGC7000',
    'M31',
    'M45',
    'SH2-308',
  ]);
  const spring = await makePlan('Galaxies de printemps', setup2.id, ['M101', 'M51', 'M81']);
  const passed = await makePlan('Nuit passée', setup.id, ['M27'], { nightOf: '2026-10-29' });
  const archived = await makePlan('Nuit archivée', setup2.id, ['M42']);
  await api(base, 'PUT', `/api/plans/${archived.id}`, { archived: true });

  const windows = (ids, from) =>
    ids.map((id, i) => ({
      id,
      startFrac: from + i * 0.3,
      endFrac: from + 0.25 + i * 0.3,
      filter: i === 0 ? 'Ha' : null,
      color: null,
      frameSeconds: 180,
      snap: true,
    }));
  await api(base, 'PATCH', `/api/plans/${tonight.id}/entries/${tonight.entries.M42}`, {
    observationWindows: windows(['w1', 'w2'], 0.35),
  });
  await api(base, 'PATCH', `/api/plans/${tonight.id}/entries/${tonight.entries.M31}`, {
    observationWindows: windows(['w3'], 0.05),
  });
  const mosaic = await api(base, 'POST', `/api/plans/${tonight.id}/mosaics`, {
    dsoId: null,
    name: 'Amérique du Nord',
    centerRa: 314.7,
    centerDec: 44.3,
    paDeg: 0,
    overlapPct: 20,
    cols: 2,
    rows: 1,
    tiles: [
      { ra: 314.4, dec: 44.3, paDeg: 0 },
      { ra: 315.0, dec: 44.3, paDeg: 0 },
    ],
  });

  const first = await uploadPhoto(base);
  await api(base, 'PATCH', `/api/photos/${first.id}/metadata`, {
    dsoIds: first.dsoIds,
    observationDate: '2025-08-23T21:30:00.000Z',
    integrations: [
      { frames: 60, seconds: 180, filter: 'Ha' },
      { frames: 20, seconds: 240, filter: 'OIII' },
    ],
    gearSetupId: setup.id,
    labels: ['LRGB'],
    // With a sky position (inside the photo, near the pole): pinned on the photo and the map, as once identified.
    pointsOfInterest:
      visitOptions.pois === false
        ? []
        : [{ name: 'C/2023 A3', categoryId: 'cat-comet', ra: 0, dec: 85 }],
    captureDetails: { gain: 100, ccdTemp: -10, binning: '1x1' },
    notes: 'Seeing moyen',
  });
  await api(base, 'PUT', `/api/photos/${first.id}/fits-headers`, {
    cards: [
      { key: 'SIMPLE', value: 'T', comment: 'file does conform to FITS standard' },
      { key: 'OBJECT', value: 'NGC 7000' },
      { key: 'DATE-OBS', value: '2025-08-23T21:30:12.000', comment: 'UTC start of exposure' },
      { key: 'EXPTIME', value: '180.', comment: '[s] Exposure time' },
      { key: 'INSTRUME', value: 'ZWO ASI183MC Pro', comment: 'Camera model' },
    ],
  });
  for (const fileName of [
    'Cygnus_close_2025-08-24.jpg',
    'Lyra_2025-08-25.jpg',
    'Lacerta_2025-08-26.jpg',
    'Cepheus_2025-08-27.jpg',
    'Cassiopeia_2025-08-29.jpg',
    'Andromeda_2025-08-30.jpg',
    'Perseus_2025-09-01.jpg',
  ]) {
    await uploadPhoto(base, fileName);
  }
  const comet = await uploadPhoto(base, 'Comet_C2025R2_2025-11-07.jpg', COMET_FRAME, {
    dsoIds: [],
  });
  await api(base, 'PATCH', `/api/photos/${comet.id}/metadata`, {
    dsoIds: [],
    observationDate: '2025-11-07T18:42:00.000Z',
  });
  const toPlace = await uploadPhoto(base, 'Orion_a_placer_2026-01-12.jpg', undefined, {
    dsoIds: [],
    placed: false,
  });

  // A visited sky (the scenario "own-sky" leaves it out: the map and the gallery show the user's sky alone).
  const visit = visitOptions.visit === false ? null : await visitSharedSky(base, 'Marie Dupont');

  // Files for the steps that open one: a backup of this data, the user's sky as a friend would send it (the same sky
  // as the visited one: an update) and a sky never visited.
  const files = {
    backup: await writeBackup(base, path.join(dir, 'MyAstroSky-sauvegarde.zip')),
    sharedSky: await writeSharedSky(base, 'Paul Martin', path.join(dir, 'Paul Martin.myastrosky')),
    otherSky: await writeOtherSharedSky(
      base,
      'Lucie Martin',
      path.join(dir, 'Lucie Martin.myastrosky'),
    ),
    // A horizon as Stellarium, PeakFinder and HeyWhatsThat export it: "azimuth altitude" per line, in degrees.
    horizon: path.join(dir, 'horizon-jardin.txt'),
  };
  fs.writeFileSync(
    files.horizon,
    '# Horizon du jardin\n0 6\n45 4\n90 12\n135 18\n180 22\n225 15\n270 9\n315 5\n',
  );
  // FITS files for "Charger un fichier WCS" on the photos (400 × 300 px, around the pole, 0.15° a pixel):
  // one never solved, one solved but of another shape, one solved, one never solved whose values differ from the photo's.
  const capture = [
    "DATE-OBS= '2025-08-24T01:12:00'",
    'EXPTIME =                300.0',
    'GAIN    =                  120',
  ];
  Object.assign(files, {
    fitsUnsolved: writeFits(path.join(dir, 'Cygnus_brut.fits'), 400, 300, []),
    fitsOtherSize: writeFits(path.join(dir, 'Cygnus_recadre.fits'), 600, 300, poleWcs(600, 300)),
    // One solved, for the import list (« Déjà résolue »).
    fitsSolved: writeFits(path.join(dir, 'M31_2025-09-14_stack.fits'), 400, 300, poleWcs(400, 300)),
    fitsOtherValues: writeFits(path.join(dir, 'Cygnus_nuit2.fits'), 400, 300, capture),
  });

  return {
    ids: {
      setup: setup.id,
      smartSetup: smart.id,
      observatory: observatory.id,
      mountainObservatory: mountain.id,
      region: region.id,
      plan: tonight.id,
      springPlan: spring.id,
      passedPlan: passed.id,
      archivedPlan: archived.id,
      mosaic: mosaic.id,
      photo: first.id,
      cometPhoto: comet.id,
      photoToPlace: toPlace.id,
      visitSky: visit?.sky,
      visitPhoto: visit?.photo,
    },
    storage: {},
    files,
  };
}
