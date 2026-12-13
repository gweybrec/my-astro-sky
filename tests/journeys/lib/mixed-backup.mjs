// A backup made on another phone, for the restore pages: what it holds is partly here already (the same, or changed since) and
// partly new. Made by the app's own export from data put here for the export, then taken away or changed.
import path from 'node:path';
import { api, uploadPhoto, writeBackup } from './seed.mjs';

/**
 * Leaves in `seeded.files.mixedBackup` the backup, and here what the restore pages compare it with: a photo, a plan and a camera of
 * the same name, a setup that changed, one that is the same. `bothChanged`: the setup "EdgeHD 8 réduit" is here too, changed (else
 * only the backup has it).
 */
export async function seedMixedBackup({ base, dir }, seeded, { bothChanged = false } = {}) {
  const gone = async (route, keep) => {
    const list = await api(base, 'GET', route);
    for (const item of (Array.isArray(list) ? list : Object.values(list)[0]).filter(
      (x) => !keep(x),
    ))
      await api(base, 'DELETE', `${route}/${item.id}`);
  };
  // A photo, a plan and a setup of the everyday data are kept, so that the lists are short as on the boards.
  await gone('/api/photos', (p) => p.id === seeded.ids.photo);
  await gone('/api/plans', (p) => p.id === seeded.ids.plan);
  await gone('/api/gear-setups', (s) => s.id === seeded.ids.setup);

  const newPhotos = [];
  for (const name of ['M42_2025-01-18', 'M45_2024-11-02_RGB', 'NGC7000_HaOIII_2025-08-23'])
    newPhotos.push(
      await uploadPhoto(base, `${name}.jpg`, undefined, { dsoIds: [], placed: false }),
    );
  const reduced = {
    name: 'EdgeHD 8 réduit',
    telescopeId: 'celestron-edgehd-8',
    cameraId: 'zwo-asi2600mc',
    accessoryId: 'celestron-edgehd-8-reducer',
    enabled: true,
  };
  const edge = await api(base, 'POST', '/api/gear-setups', reduced);
  await api(base, 'POST', '/api/gear-setups', {
    name: 'Lunette 80ED',
    telescopeId: 'skywatcher-evostar-80',
    cameraId: 'zwo-asi178mc',
    accessoryId: null,
    enabled: true,
  });
  const cygnus = await api(base, 'POST', '/api/plans', { name: 'Cygne et Céphée' });
  await api(base, 'PUT', `/api/plans/${cygnus.id}`, {
    nightOf: '2026-12-05',
    setupId: edge.id,
    lat: 48.58,
    lon: 7.75,
    observatoryId: seeded.ids.observatory,
  });
  const newton = await api(base, 'POST', '/api/custom-gear', {
    type: 'telescope',
    data: { brand: 'Newton', model: '200/800', aperture_mm: 200, focal_length_mm: 800 },
  });
  await api(base, 'POST', '/api/custom-gear', {
    type: 'camera',
    data: {
      brand: 'Caméra',
      model: 'planétaire perso',
      color_type: 'OSC',
      sensor_width_mm: 5.6,
      sensor_height_mm: 3.2,
      pixel_size_um: 2.9,
    },
  });
  const mixedBackup = await writeBackup(base, path.join(dir, 'sauvegarde-2026-10-03.zip'));

  for (const photo of newPhotos) await api(base, 'DELETE', `/api/photos/${photo.id}`);
  await api(base, 'DELETE', `/api/plans/${cygnus.id}`);
  await api(base, 'DELETE', `/api/custom-gear/${newton.id}`);
  if (bothChanged)
    await api(base, 'PUT', `/api/gear-setups/${edge.id}`, { ...reduced, accessoryId: null });
  else await api(base, 'DELETE', `/api/gear-setups/${edge.id}`);
  await api(base, 'PUT', `/api/gear-setups/${seeded.ids.setup}`, {
    name: 'Newton 200 + ASI 183',
    telescopeId: 'celestron-c8-sct',
    cameraId: 'zwo-asi178mc',
    accessoryId: null,
    enabled: true,
  });
  return { ...seeded, files: { ...seeded.files, mixedBackup } };
}
