import express from 'express';
import {
  backupFileName,
  EXPORT_SIZE_HEADER,
  type ExportRequest,
  type ImportOptions,
} from '@myastrosky/core/domain/backup';
import type { BackupFile } from '@myastrosky/core/services/backup';
import fsp from 'fs/promises';
import { MAX_JSON_BUNDLE_BYTES, uploadBundle } from './shared.js';
import { backup as backupService, photos } from '../services.js';
import { createZipResponseWriter, openZipFile, type ZipFileReader } from '../bundle-zip.js';
import { DomainError } from '@myastrosky/core/domain/errors';
import { logServerError } from '../logger.js';
import { sendError } from './http-errors.js';

export const backupRouter = express.Router();

function fail(res: express.Response, err: unknown): void {
  sendError(res, err, 'backup_failed');
}

/**
 * The uploaded file, which is on disk, as the service reads it; the ZIP is only opened if the service asks.
 * `dispose` closes it and removes the file: call it once the request is answered.
 */
function backupFileOf(file: Express.Multer.File): BackupFile & { dispose(): Promise<void> } {
  let zip: ZipFileReader | null = null;
  return {
    name: file.originalname,
    async read() {
      if (file.size > MAX_JSON_BUNDLE_BYTES) {
        throw new DomainError('invalid', 'Backup too large', { code: 'BACKUP_TOO_LARGE' });
      }
      return new Uint8Array(await fsp.readFile(file.path));
    },
    async openZip() {
      zip = await openZipFile(file.path);
      return zip;
    },
    async dispose() {
      await zip?.close().catch(() => undefined);
      await fsp.rm(file.path, { force: true }).catch(() => undefined);
    },
  };
}

/** A restore the client follows: the fraction done, and the stop it asked for. */
interface RestoreJob {
  fraction: number;
  aborted: boolean;
  /** Forgets a stop asked for a restore that never came. */
  timer?: ReturnType<typeof setTimeout>;
}

/** The restores running under a name the client chose (the `job` field of `/api/import`), and the stops asked early. */
const restoreJobs = new Map<string, RestoreJob>();
/** A name the client may give a restore. */
const JOB_NAME = /^[A-Za-z0-9-]{8,64}$/;
/** How long a stop asked for a restore that has not arrived yet is kept. */
const EARLY_STOP_MS = 5 * 60 * 1000;

/** The bytes of the photo files an export takes: those of `ids`, or of every photo when none is given. */
async function photoBytes(ids: readonly string[] | undefined): Promise<number> {
  const wanted = ids && ids.length > 0 ? new Set(ids) : null;
  return (await photos.listWithSizes())
    .filter((p) => !wanted || wanted.has(p.id))
    .reduce((sum, p) => sum + (p.fileSize ?? 0), 0);
}

/**
 * @swagger
 * /api/export:
 *   post:
 *     summary: Export photos as ZIP or metadata JSON
 *     description: >
 *       The ZIP is streamed as it is written. Closing the connection stops it before its next file
 *       (the app's "Interrompre la sauvegarde").
 *     responses:
 *       200:
 *         description: Export generated successfully
 *         headers:
 *           X-Export-Estimated-Bytes:
 *             description: >
 *               About how many bytes the ZIP weighs (the photos' files), so the app shows its progress;
 *               absent when no photo file is exported.
 *             schema:
 *               type: integer
 */
// Export photos as ZIP (full) or JSON (metadata only)
// POST body: { mode: 'full' | 'metadata', ids?: string[] }
// New shape:  { options: { includeImages?, includeMetadata?, includeDsoOverrides? }, ids? }
backupRouter.post('/api/export', async (req, res) => {
  let zip: ReturnType<typeof createZipResponseWriter> | null = null;
  try {
    const body = req.body as ExportRequest & { mode?: string };

    // Support legacy mode='metadata' for backward compat with backup button
    const legacyMetadataOnly = body.mode === 'metadata';
    const now = new Date();

    if (legacyMetadataOnly) {
      const selected = await backupService.selectPhotos(body.ids);
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename="${backupFileName(now, 'json')}"`);
      res.json(selected);
      return;
    }

    // About how many bytes the archive weighs: the photos' files, which make almost all of it. The app follows the
    // bytes it receives against it.
    const estimatedBytes = body.options?.includeImages === false ? 0 : await photoBytes(body.ids);
    // The app hangs up when the user stops the backup: the archive stops before its next file.
    let hungUp = false;
    res.on('close', () => {
      if (!res.writableFinished) hungUp = true;
    });

    // Always produce a ZIP, streamed to the response; the headers go out with the first file.
    zip = createZipResponseWriter(res, () => {
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${backupFileName(now, 'zip')}"`);
      if (estimatedBytes > 0) res.setHeader(EXPORT_SIZE_HEADER, String(estimatedBytes));
    });
    await backupService.exportTo(
      zip,
      { options: body.options, ids: body.ids, shortcuts: body.shortcuts },
      {
        cancel: {
          get aborted() {
            return hungUp;
          },
        },
      },
    );
    await zip.finalize();
  } catch (err) {
    zip?.abort();
    if (!res.headersSent) sendError(res, err, 'backup_export_failed');
    else logServerError('backup_export_failed', err);
  }
});

/**
 * @swagger
 * /api/import/preview:
 *   post:
 *     summary: Preview import bundle without writing data
 *     consumes:
 *       - multipart/form-data
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               bundle:
 *                 type: string
 *                 format: binary
 *                 description: The .zip or .json bundle to inspect
 *     responses:
 *       200:
 *         description: >
 *           Import preview returned successfully. Each entry of `plans` carries `setupId`, the
 *           setup id stored in the bundle (null when none). Each entry of `setups` carries
 *           `conflict` (`none`, `identical` or `different`, against the local setup with the same
 *           id, else the same name) and, unless `none`, `localId`, that local setup's id.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 plans:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id: { type: string }
 *                       name: { type: string }
 *                       exists: { type: boolean }
 *                       setupId: { type: string, nullable: true }
 *                 setups:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id: { type: string }
 *                       name: { type: string }
 *                       exists: { type: boolean }
 *                       conflict: { type: string, enum: [none, identical, different] }
 *                       localId: { type: string }
 *       400:
 *         description: No file, unsupported format or invalid manifest
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error: { type: string }
 *       500:
 *         description: Server error
 */
// Import preview (dry-run) — inspect ZIP contents and report what can be imported
backupRouter.post('/api/import/preview', uploadBundle.single('bundle'), async (req, res) => {
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'No file provided', code: 'NO_FILE' });
    return;
  }
  const bundle = backupFileOf(file);
  try {
    res.json(await backupService.previewFile(bundle));
  } catch (err: any) {
    fail(res, err);
  } finally {
    await bundle.dispose();
  }
});

/**
 * @swagger
 * /api/import:
 *   post:
 *     summary: Import photos and optional DSO overrides from a bundle
 *     description: >
 *       A ticked plan brings its setup (and the custom gear that setup uses, when the bundle has
 *       them and this machine does not). A setup identical to a local one is not imported and the
 *       plans are pointed at the local setup. A setup that differs from a local one follows
 *       `setupConflicts`; with no choice sent it is replaced when ticked and skipped when only a
 *       plan pulled it in.
 *     consumes:
 *       - multipart/form-data
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               bundle:
 *                 type: string
 *                 format: binary
 *                 description: The .zip or .json bundle to import
 *               importMetadata: { type: string, description: "'1' to import photo metadata" }
 *               importDsoOverrides: { type: string, description: "'1' to import DSO overrides" }
 *               importPoiCategories: { type: string, description: "'1' to import POI categories" }
 *               importSkyRegions: { type: string, description: "'1' to import sky regions" }
 *               importObservatories: { type: string, description: "'1' to import every observatory (the selected plans and the photo metadata bring the ones they use anyway)" }
 *               selectedImages: { type: string, description: "JSON string[] of image file names" }
 *               selectedPlans: { type: string, description: "JSON string[] of plan ids" }
 *               selectedSetups: { type: string, description: "JSON string[] of setup ids" }
 *               selectedGear: { type: string, description: "JSON string[] of custom gear ids" }
 *               setupConflicts:
 *                 type: string
 *                 description: >
 *                   JSON object mapping a bundle setup id to `replace`, `keepBoth` (imported under
 *                   a new id, with the name from `setupNames`) or `skip`. Only read for setups whose
 *                   content differs from a local one.
 *               setupNames:
 *                 type: string
 *                 description: >
 *                   JSON object mapping a bundle setup id kept with `keepBoth` to the name it is
 *                   imported under; blank or absent, its name followed by " (import)".
 *               job:
 *                 type: string
 *                 description: >
 *                   A name the client chose (8 to 64 letters, digits or dashes) to follow the restore with
 *                   `GET /api/import/jobs/{job}` and stop it with `DELETE` on the same address.
 *     responses:
 *       200:
 *         description: Import completed successfully, or stopped (`stopped`), keeping what it wrote
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 imported: { type: integer }
 *                 skipped: { type: integer }
 *                 dsoOverridesImported: { type: integer }
 *                 stopped: { type: boolean, description: "Present and true when the restore was stopped before its end" }
 *                 failed:
 *                   type: array
 *                   description: Items that could not be restored (the others were imported)
 *                   items:
 *                     type: object
 *                     properties:
 *                       kind: { type: string, enum: [plan, setup, gear, photo, dsoOverride, poiCategory, skyRegion] }
 *                       name: { type: string }
 *       400:
 *         description: No file, unsupported format, invalid ZIP entry path or invalid manifest
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error: { type: string }
 *       500:
 *         description: Server error
 */
// Import photos from ZIP (full) or JSON (metadata only)
// Form fields: bundle (file), importMetadata, importDsoOverrides, selectedImages,
//              selectedPlans, selectedSetups, selectedGear (all JSON string[]),
//              setupConflicts (JSON object: bundle setup id -> replace | keepBoth | skip),
//              setupNames (JSON object: bundle setup id kept with keepBoth -> its name)
backupRouter.post('/api/import', uploadBundle.single('bundle'), async (req, res) => {
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'No file provided', code: 'NO_FILE' });
    return;
  }
  const bundle = backupFileOf(file);
  try {
    // An absent field means "import none of that category"; a list means "import only these ids".
    const parseIdList = (raw: unknown): string[] =>
      typeof raw === 'string' ? (JSON.parse(raw) as string[]) : [];
    const selection: ImportOptions = {
      importMetadata: req.body?.importMetadata === '1',
      importDsoOverrides: req.body?.importDsoOverrides === '1',
      importPoiCategories: req.body?.importPoiCategories === '1',
      importSkyRegions: req.body?.importSkyRegions === '1',
      importObservatories: req.body?.importObservatories === '1',
      // null means "no image filter" (metadata-only import)
      selectedImages: req.body?.selectedImages
        ? (JSON.parse(req.body.selectedImages) as string[])
        : null,
      selectedPlans: parseIdList(req.body?.selectedPlans),
      selectedSetups: parseIdList(req.body?.selectedSetups),
      selectedGear: parseIdList(req.body?.selectedGear),
      // Choice per bundle setup id for a setup whose content differs from a local one.
      setupConflicts:
        typeof req.body?.setupConflicts === 'string' ? JSON.parse(req.body.setupConflicts) : {},
      setupNames: typeof req.body?.setupNames === 'string' ? JSON.parse(req.body.setupNames) : {},
    };

    const jobName =
      typeof req.body?.job === 'string' && JOB_NAME.test(req.body.job) ? req.body.job : null;
    const early = jobName ? restoreJobs.get(jobName) : undefined;
    if (early?.timer) clearTimeout(early.timer);
    const job: RestoreJob = { fraction: 0, aborted: early?.aborted ?? false };
    if (jobName) restoreJobs.set(jobName, job);
    try {
      res.json(
        await backupService.importFile(bundle, selection, {
          cancel: job,
          onProgress: (fraction) => (job.fraction = fraction),
        }),
      );
    } finally {
      if (jobName && restoreJobs.get(jobName) === job) restoreJobs.delete(jobName);
    }
  } catch (err: any) {
    fail(res, err);
  } finally {
    await bundle.dispose();
  }
});

/**
 * @swagger
 * /api/import/jobs/{job}:
 *   get:
 *     summary: How far a restore started with this `job` name has got
 *     parameters:
 *       - in: path
 *         name: job
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: The fraction done, 0 when the restore has not started or is over
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 fraction: { type: number }
 *       400:
 *         description: Not a job name (`INVALID_PARAMS`)
 *   delete:
 *     summary: Stop a restore
 *     description: >
 *       The restore stops after the step under way, keeps what it wrote and answers with `stopped`. A stop asked
 *       before the restore arrives is kept for a few minutes and applies to it.
 *     parameters:
 *       - in: path
 *         name: job
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: The stop is asked
 *       400:
 *         description: Not a job name (`INVALID_PARAMS`)
 */
function jobNameOf(req: express.Request, res: express.Response): string | null {
  const name = req.params.job;
  if (typeof name === 'string' && JOB_NAME.test(name)) return name;
  res.status(400).json({ error: 'Invalid job name', code: 'INVALID_PARAMS' });
  return null;
}

backupRouter.get('/api/import/jobs/:job', (req, res) => {
  const name = jobNameOf(req, res);
  if (name === null) return;
  res.json({ fraction: restoreJobs.get(name)?.fraction ?? 0 });
});

backupRouter.delete('/api/import/jobs/:job', (req, res) => {
  const name = jobNameOf(req, res);
  if (name === null) return;
  const job = restoreJobs.get(name);
  if (job) {
    job.aborted = true;
  } else {
    const timer = setTimeout(() => restoreJobs.delete(name), EARLY_STOP_MS);
    // A stop waiting for its restore must not keep the server from stopping.
    timer.unref?.();
    restoreJobs.set(name, { fraction: 0, aborted: true, timer });
  }
  res.json({ success: true });
});
