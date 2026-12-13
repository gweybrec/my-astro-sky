// Fills a test server's data through its API: the helpers the journeys' scenarios and the alignment check share.
// Photos are made here (a plain JPEG placed by three stars), so no photo file is needed.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { ZipArchive } from 'archiver';
import unzipper from 'unzipper';

/** Calls the API and returns its JSON answer; throws on an error status. */
export async function api(base, method, route, body) {
  const res = await fetch(`${base}${route}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${route} answered ${res.status}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// A photo placed over the north celestial pole (three stars 20° from it, 120° apart), so that a tap at the middle of
// the map lands on it.
export const POLE_FRAME = {
  width: 400,
  height: 300,
  stars: [
    [200, 40, 0, 70],
    [80, 230, 120, 70],
    [320, 230, 240, 70],
  ],
};

// The frame of the comet C/2025 R2 (SWAN) on 2025-11-07 at 18:42 UTC (the core comet tests' photo): 1341 × 790 px at
// 2.36″ per pixel, north up, centred on RA 341.441°, Dec 2.273°.
export const COMET_FRAME = {
  width: 1341,
  height: 790,
  stars: [
    [134.1, 79, 341.7929169, 2.4801556],
    [1206.9, 118.5, 341.0890831, 2.4542611],
    [670.5, 711, 341.441, 2.0658444],
  ],
};

export const CYGNUS_OBJECTS = [
  'NGC7000',
  'IC5070',
  'NGC6888',
  'NGC6910',
  'SH2-112',
  'SH2-106',
  'SH2-109',
  'SH2-108',
  'LBN270',
  'NGC6960',
];

/** A plain JPEG of the frame's size. */
export async function plainJpeg(frame, colour = { r: 40, g: 70, b: 120 }) {
  const sharp = (await import('sharp')).default;
  return sharp({
    create: { width: frame.width, height: frame.height, channels: 3, background: colour },
  })
    .jpeg()
    .toBuffer();
}

/** Adds a photo placed by the frame's three stars (`placed: false`: added without a placement). */
export async function uploadPhoto(
  base,
  fileName = 'Cygnus_wide_2025-08-23.jpg',
  frame = POLE_FRAME,
  { dsoIds = CYGNUS_OBJECTS, placed = true } = {},
) {
  const form = new FormData();
  form.append('photo', new Blob([await plainJpeg(frame)], { type: 'image/jpeg' }), fileName);
  if (placed) {
    form.append(
      'correspondences',
      JSON.stringify(
        frame.stars.map(([x, y, ra, dec], i) => ({
          pointIndex: i,
          photoX: x,
          photoY: y,
          starHip: 0,
          starName: `Étoile ${i + 1}`,
          starRa: ra,
          starDec: dec,
        })),
      ),
    );
  }
  form.append('dsoIds', JSON.stringify(dsoIds));
  // Named as the apps name a photo they add: the file's name without its extension.
  form.append('displayName', fileName.replace(/\.[^.]+$/, ''));
  const res = await fetch(`${base}/api/photos`, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`POST /api/photos answered ${res.status}`);
  const json = await res.json();
  return json.photo ?? json;
}

/**
 * A visited sky (the server's own photos, shared under another name and opened again): the display sheets of the map
 * and the gallery then start with their "Ciels affichés" section. Returns the visit's id and its first photo's.
 */
/** Writes to `file` what the app's own export gives, for a step to hand to the page (`prepared`). */
async function download(res, route, file) {
  if (!res.ok) throw new Error(`${route} answered ${res.status}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return file;
}

/** A full backup (.zip: photos and everything else) of the data as seeded so far. */
export async function writeBackup(base, file) {
  const res = await fetch(`${base}/api/export`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    // A full backup, as the app's own (FULL_BACKUP_OPTIONS): every step of a restore has something.
    body: JSON.stringify({
      options: {
        includeImages: true,
        includeMetadata: true,
        includeDsoOverrides: true,
        includeCustomGear: true,
        includeSetups: true,
        includePoiCategories: true,
        includeSkyRegions: true,
        includeObservatories: true,
        includePlans: true,
      },
    }),
  });
  return download(res, 'POST /api/export', file);
}

/** A shared-sky package (.myastrosky) of the user's sky, sent under `senderName`. */
export async function writeSharedSky(base, senderName, file) {
  const { token } = await api(base, 'POST', '/api/shared-skies/export', { senderName });
  return download(
    await fetch(`${base}/api/shared-skies/export/${token}`),
    'GET /api/shared-skies/export',
    file,
  );
}

/**
 * This sky as another person would send theirs: the same package with another sky id in its `share.json`, so that
 * opening it offers a new visit, not an update of one already kept. `changes`: what else its `share.json` says (the day
 * it was shared, `sharedAt`; the same sky again with `skyId: undefined`).
 */
export async function writeOtherSharedSky(base, senderName, file, changes = {}) {
  const { token } = await api(base, 'POST', '/api/shared-skies/export', { senderName });
  const res = await fetch(`${base}/api/shared-skies/export/${token}`);
  if (!res.ok) throw new Error(`GET /api/shared-skies/export answered ${res.status}`);
  const source = await unzipper.Open.buffer(Buffer.from(await res.arrayBuffer()));
  const zip = new ZipArchive({ zlib: { level: 1 } });
  const done = new Promise((resolve, reject) => {
    const out = fs.createWriteStream(file);
    out.on('close', resolve);
    out.on('error', reject);
    zip.on('error', reject);
    zip.pipe(out);
  });
  for (const entry of source.files.filter((f) => f.type === 'File')) {
    let data = await entry.buffer();
    if (entry.path === 'share.json') {
      const manifest = JSON.parse(data.toString('utf8'));
      const told = { skyId: randomUUID(), ...changes };
      for (const [key, value] of Object.entries(told))
        if (value !== undefined) manifest[key] = value;
      data = Buffer.from(JSON.stringify(manifest));
    }
    zip.append(data, { name: entry.path });
  }
  await zip.finalize();
  await done;
  return file;
}

export async function visitSharedSky(base, senderName) {
  const { token } = await api(base, 'POST', '/api/shared-skies/export', { senderName });
  const pkg = await fetch(`${base}/api/shared-skies/export/${token}`);
  if (!pkg.ok) throw new Error(`GET /api/shared-skies/export answered ${pkg.status}`);
  return openSharedSky(base, await pkg.arrayBuffer());
}

/** Opens a shared-sky package (its bytes): its sky is then one more visited sky. */
export async function openSharedSky(base, bytes) {
  const form = new FormData();
  form.append('bundle', new Blob([bytes]), 'sky.myastrosky');
  const inspected = await fetch(`${base}/api/shared-skies/inspect`, { method: 'POST', body: form });
  if (!inspected.ok) throw new Error(`POST /api/shared-skies/inspect answered ${inspected.status}`);
  const { ticket } = await inspected.json();
  await api(base, 'POST', `/api/shared-skies/open/${ticket}`);
  for (let i = 0; i < 300; i++) {
    const status = await api(base, 'GET', `/api/shared-skies/open/${ticket}`);
    if (status.state === 'done') {
      const photos = await api(base, 'GET', `/api/shared-skies/${status.sky.id}/photos`);
      return { sky: status.sky.id, photo: photos[0].id };
    }
    if (status.state === 'failed' || status.state === 'cancelled')
      throw new Error(`opening the shared sky ${status.state}: ${status.error?.message ?? ''}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('opening the shared sky took more than 30 s');
}
