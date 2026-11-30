// The everyday state: equipment, plans (tonight's, a passed one, an archived one, a mosaic), placed photos with their
// details, a photo still to place, a comet photo, a sky region, two observatories, a visited shared sky.
import { api, COMET_FRAME, uploadPhoto, visitSharedSky } from '../lib/seed.mjs';

const LAT = 48.58;
const LON = 7.75;

export const description =
  'Données habituelles : setups, plans, photos placées et à placer, régions, observatoires';
// Saturday evening in Strasbourg, during astronomical night.
export const clock = '2026-11-28T20:30:00Z';
export const replay = ['identify.json', 'no-update.json'];

export async function seed({ base }) {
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
    pointsOfInterest: [{ name: 'C/2023 A3', categoryId: 'cat-comet' }],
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

  const visit = await visitSharedSky(base, 'Marie Dupont');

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
      visitSky: visit.sky,
      visitPhoto: visit.photo,
    },
    storage: {},
  };
}
