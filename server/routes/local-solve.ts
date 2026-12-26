import express from 'express';
import sharp from 'sharp';
import path from 'path';
import { promises as fsp } from 'fs';
import { ALLOWED_PHOTO_EXTENSIONS, removeUpload, scalesOf, uploadSolve } from './shared.js';
import { solveWithASTAP } from '../astap.js';
import { solveWithSolveField } from '../solve-field.js';
import { createJob, getJob, updateJob, cancelJob } from '../solve-queue.js';
import { rawToBrowserCoords } from '@myastrosky/core/exif-utils';
import { fitsImageSize } from '@myastrosky/core/wcs';
import { msg, parseServerLang } from '../messages.js';
import type { ServerLang } from '../messages.js';
import { sendError } from './http-errors.js';
import { logServerError } from '../logger.js';

export const localSolveRouter = express.Router();

/** ASTAP reads FITS besides the usual pictures; solve-field takes TIFF too (a 32-bit one converted to FITS). */
const ASTAP_EXTENSIONS = new Set([...ALLOWED_PHOTO_EXTENSIONS, '.fit', '.fits']);
const SOLVE_FIELD_EXTENSIONS = new Set([...ASTAP_EXTENSIONS, '.tif', '.tiff']);

/** How much of a FITS file is read for its size: NAXIS1 and NAXIS2 are among the first cards of its header. */
const FITS_HEAD_BYTES = 64 * 1024;

/**
 * The size and EXIF orientation of the upload on disk, read from its start only; a FITS file gives its size
 * from its header (sharp cannot read it).
 */
async function sizeOf(filePath: string, ext: string) {
  if (ext === '.fit' || ext === '.fits') {
    const fh = await fsp.open(filePath, 'r');
    try {
      const head = Buffer.alloc(FITS_HEAD_BYTES);
      const { bytesRead } = await fh.read(head, 0, FITS_HEAD_BYTES, 0);
      return { ...fitsImageSize(head.subarray(0, bytesRead)), orientation: undefined };
    } finally {
      await fh.close();
    }
  }
  const meta = await sharp(filePath).metadata();
  return { width: meta.width ?? 0, height: meta.height ?? 0, orientation: meta.orientation };
}

/** The hints of a request: the numbers it gives, and the scales the photo may have, the likeliest first. */
function hintsOf(body: Record<string, string | undefined>) {
  const hints: { ra?: number; dec?: number; radius?: number } = {};
  if (body.ra !== undefined) hints.ra = parseFloat(body.ra);
  if (body.dec !== undefined) hints.dec = parseFloat(body.dec);
  if (body.radius !== undefined) hints.radius = parseFloat(body.radius);
  return { ...hints, scales: scalesOf(body.scales) };
}

/**
 * Transform raw image coordinates to browser-display coordinates based on EXIF orientation.
 * Plate solvers process the raw JPEG bytes (no EXIF rotation), so they return coordinates
 * in raw image space. Browsers auto-apply EXIF rotation, so the upload handler expects
 * browser-display coordinates. This function bridges the gap.
 *
 * EXIF orientations 5–8 involve a 90° rotation (axes swap + possible flip):
 *   1: no-op
 *   3: rotate 180°
 *   6: raw is rotated 90°CW → browser shows 90°CCW → browser_x = origH-1-raw_y, browser_y = raw_x   (wait, see below)
 *       Actually: orientation 6 means image was shot rotated 90°CW, so browser rotates 90°CCW to fix:
 *       browser (W=H_raw, H=W_raw): browser_x = raw_y, browser_y = W_raw-1-raw_x
 *   8: raw is rotated 90°CCW → browser rotates 90°CW to fix:
 *       browser (W=H_raw, H=W_raw): browser_x = H_raw-1-raw_y, browser_y = raw_x
 */

/**
 * @swagger
 * /api/solve-astap:
 *   post:
 *     summary: Submit ASTAP plate solve job
 *     consumes:
 *       - multipart/form-data
 *     responses:
 *       202:
 *         description: Job accepted, poll GET /api/solve-astap/:jobId for result
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 jobId:
 *                   type: string
 *                   description: Job ID for polling
 *       400:
 *         description: Invalid request (missing file, unsupported format, bad dimensions)
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                 code:
 *                   type: string
 *       500:
 *         description: Server error
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 */
// --- ASTAP local plate solve route ---
localSolveRouter.post('/api/solve-astap', uploadSolve.single('photo'), async (req, res) => {
  const lang = parseServerLang(req.body.lang);

  if (!req.file) {
    res.status(400).json({ error: msg.api.missingFile(lang), code: 'MISSING_FILE' });
    return;
  }

  // The upload is on disk: the background solve removes it when it ends, this route when it answers first.
  let handedOff = false;
  try {
    const ext = path.extname(req.file.originalname).toLowerCase() || '.jpg';
    if (!ASTAP_EXTENSIONS.has(ext)) {
      res.status(400).json({
        success: false,
        error: msg.api.unsupportedFormatAstap(lang, ext),
        code: 'UNSUPPORTED_FORMAT',
      });
      return;
    }

    const meta = await sizeOf(req.file.path, ext);
    const width = meta.width;
    const height = meta.height;
    if (!width || !height) {
      res.status(400).json({
        success: false,
        error: msg.api.cannotDetermineImageDimensions(lang),
        code: 'CANNOT_DETERMINE_DIMENSIONS',
      });
      return;
    }

    const { scales, ...hints } = hintsOf(req.body);

    const upload = req.file;
    const copy = `${upload.path}.copy`;
    const originalName = req.file.originalname;
    const orientation = meta.orientation;
    const job = createJob();
    res.status(202).json({ jobId: job.id });

    handedOff = true;
    void (async () => {
      updateJob(job.id, { status: 'running' });
      try {
        const solve = (input: string, fov?: number) =>
          solveWithASTAP(
            input,
            ext,
            width,
            height,
            fov !== undefined || Object.keys(hints).length > 0 ? { ...hints, fov } : undefined,
            lang,
            job.abortController.signal,
            originalName,
          );
        // ASTAP is told one field height: the scales the photo may have are tried one after the other.
        const fovs = scales.map((scale) => (scale * height) / 3600);
        const last = fovs.pop();
        let result: Awaited<ReturnType<typeof solve>> | null = null;
        for (const fov of fovs) {
          // A solve takes its file away: the upload is kept for the last one.
          await fsp.copyFile(upload.path, copy);
          result = await solve(copy, fov);
          if (result.success) break;
        }
        if (!result?.success) result = await solve(upload.path, last);
        if (job.abortController.signal.aborted) {
          updateJob(job.id, { status: 'canceled' });
          return;
        }
        if (result.success && result.correspondences && orientation && orientation !== 1) {
          result.correspondences = result.correspondences.map((c) => {
            const { x, y } = rawToBrowserCoords(c.photoX, c.photoY, width, height, orientation);
            return { ...c, photoX: x, photoY: y };
          });
        }
        updateJob(job.id, {
          status: result.success ? 'success' : 'failed',
          result,
          error: result.error,
        });
      } catch (err: any) {
        if (err?.code === 'SOLVE_CANCELED') {
          updateJob(job.id, { status: 'canceled' });
        } else {
          logServerError('astap_background_solve_failed', err);
          updateJob(job.id, { status: 'failed', error: err.message || 'Unknown ASTAP error' });
        }
      } finally {
        await fsp.rm(copy, { force: true });
        await removeUpload(upload);
      }
    })();
  } catch (err: any) {
    if (!res.writableEnded) sendError(res, err, 'astap_request_failed');
    else logServerError('astap_request_failed', err);
  } finally {
    if (!handedOff) await removeUpload(req.file);
  }
});

/**
 * @swagger
 * /api/solve-astap/{jobId}:
 *   get:
 *     summary: Get ASTAP solve job status and result
 *     parameters:
 *       - in: path
 *         name: jobId
 *         required: true
 *         schema:
 *           type: string
 *         description: Job ID returned from POST /api/solve-astap
 *     responses:
 *       200:
 *         description: Job status retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 jobId:
 *                   type: string
 *                 status:
 *                   type: string
 *                   enum: [pending, running, success, failed, canceled]
 *                 result:
 *                   type: object
 *                   description: Plate solve result (present when status is success or failed)
 *                 error:
 *                   type: string
 *                   description: Error message when status is failed
 *       404:
 *         description: Job not found
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                 code:
 *                   type: string
 *                   enum: [JOB_NOT_FOUND]
 *       500:
 *         description: Server error
 */
localSolveRouter.get('/api/solve-astap/:jobId', (req, res) => {
  try {
    const job = getJob(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'Job not found', code: 'JOB_NOT_FOUND' });
      return;
    }
    res.json({ jobId: job.id, status: job.status, result: job.result, error: job.error });
  } catch (err) {
    sendError(res, err, 'astap_job_status_failed');
  }
});

/**
 * @swagger
 * /api/solve-astap/{jobId}:
 *   delete:
 *     summary: Cancel an in-progress ASTAP solve job
 *     parameters:
 *       - in: path
 *         name: jobId
 *         required: true
 *         schema:
 *           type: string
 *         description: Job ID returned from POST /api/solve-astap
 *     responses:
 *       200:
 *         description: Job canceled successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 ok:
 *                   type: boolean
 *                   example: true
 *       404:
 *         description: Job not found
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                 code:
 *                   type: string
 *                   enum: [JOB_NOT_FOUND]
 *       500:
 *         description: Server error
 */
localSolveRouter.delete('/api/solve-astap/:jobId', (req, res) => {
  try {
    const ok = cancelJob(req.params.jobId);
    if (!ok) {
      res.status(404).json({ error: 'Job not found', code: 'JOB_NOT_FOUND' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'astap_cancel_failed');
  }
});

/**
 * @swagger
 * /api/solve-field:
 *   post:
 *     summary: Submit solve-field plate solve job
 *     consumes:
 *       - multipart/form-data
 *     responses:
 *       202:
 *         description: Job accepted, poll GET /api/solve-field/:jobId for result
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 jobId:
 *                   type: string
 *                   description: Job ID for polling
 *       400:
 *         description: Invalid request (missing file, unsupported format, bad dimensions)
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                 code:
 *                   type: string
 *       500:
 *         description: Server error
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 */
// --- solve-field local plate solve route ---
localSolveRouter.post('/api/solve-field', uploadSolve.single('photo'), async (req, res) => {
  const lang = parseServerLang(req.body.lang);

  if (!req.file) {
    res.status(400).json({ error: msg.api.missingFile(lang), code: 'MISSING_FILE' });
    return;
  }

  // The upload is on disk: the background solve removes it when it ends, this route when it answers first.
  let handedOff = false;
  try {
    const ext = path.extname(req.file.originalname).toLowerCase() || '.jpg';
    if (!SOLVE_FIELD_EXTENSIONS.has(ext)) {
      res.status(400).json({
        success: false,
        error: msg.api.unsupportedFormatSolveField(lang, ext),
        code: 'UNSUPPORTED_FORMAT',
      });
      return;
    }

    const meta = await sizeOf(req.file.path, ext);
    const width = meta.width;
    const height = meta.height;
    if (!width || !height) {
      res.status(400).json({
        success: false,
        error: msg.api.cannotDetermineImageDimensions(lang),
        code: 'CANNOT_DETERMINE_DIMENSIONS',
      });
      return;
    }

    const { scales, ...hints } = hintsOf(req.body);

    const upload = req.file;
    const originalName = req.file.originalname;
    const orientation = meta.orientation;
    const job = createJob();
    res.status(202).json({ jobId: job.id });

    handedOff = true;
    void (async () => {
      updateJob(job.id, { status: 'running' });
      try {
        const result = await solveWithSolveField(
          upload.path,
          ext,
          width,
          height,
          { ...hints, scales },
          lang,
          job.abortController.signal,
          originalName,
        );
        if (job.abortController.signal.aborted) {
          updateJob(job.id, { status: 'canceled' });
          return;
        }
        if (result.success && result.correspondences && orientation && orientation !== 1) {
          result.correspondences = result.correspondences.map((c) => {
            const { x, y } = rawToBrowserCoords(c.photoX, c.photoY, width, height, orientation);
            return { ...c, photoX: x, photoY: y };
          });
        }
        updateJob(job.id, {
          status: result.success ? 'success' : 'failed',
          result,
          error: result.error,
        });
      } catch (err: any) {
        if (err?.code === 'SOLVE_CANCELED') {
          updateJob(job.id, { status: 'canceled' });
        } else {
          logServerError('solve_field_background_solve_failed', err);
          updateJob(job.id, {
            status: 'failed',
            error: err.message || 'Unknown solve-field error',
          });
        }
      } finally {
        await removeUpload(upload);
      }
    })();
  } catch (err: any) {
    if (!res.writableEnded) sendError(res, err, 'solve_field_request_failed');
    else logServerError('solve_field_request_failed', err);
  } finally {
    if (!handedOff) await removeUpload(req.file);
  }
});

/**
 * @swagger
 * /api/solve-field/{jobId}:
 *   get:
 *     summary: Get solve-field job status and result
 *     parameters:
 *       - in: path
 *         name: jobId
 *         required: true
 *         schema:
 *           type: string
 *         description: Job ID returned from POST /api/solve-field
 *     responses:
 *       200:
 *         description: Job status retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 jobId:
 *                   type: string
 *                 status:
 *                   type: string
 *                   enum: [pending, running, success, failed, canceled]
 *                 result:
 *                   type: object
 *                   description: Plate solve result (present when status is success or failed)
 *                 error:
 *                   type: string
 *                   description: Error message when status is failed
 *       404:
 *         description: Job not found
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                 code:
 *                   type: string
 *                   enum: [JOB_NOT_FOUND]
 *       500:
 *         description: Server error
 */
localSolveRouter.get('/api/solve-field/:jobId', (req, res) => {
  try {
    const job = getJob(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'Job not found', code: 'JOB_NOT_FOUND' });
      return;
    }
    res.json({ jobId: job.id, status: job.status, result: job.result, error: job.error });
  } catch (err) {
    sendError(res, err, 'solve_field_job_status_failed');
  }
});

/**
 * @swagger
 * /api/solve-field/{jobId}:
 *   delete:
 *     summary: Cancel an in-progress solve-field job
 *     parameters:
 *       - in: path
 *         name: jobId
 *         required: true
 *         schema:
 *           type: string
 *         description: Job ID returned from POST /api/solve-field
 *     responses:
 *       200:
 *         description: Job canceled successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 ok:
 *                   type: boolean
 *                   example: true
 *       404:
 *         description: Job not found
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                 code:
 *                   type: string
 *                   enum: [JOB_NOT_FOUND]
 *       500:
 *         description: Server error
 */
localSolveRouter.delete('/api/solve-field/:jobId', (req, res) => {
  try {
    const ok = cancelJob(req.params.jobId);
    if (!ok) {
      res.status(404).json({ error: 'Job not found', code: 'JOB_NOT_FOUND' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'solve_field_cancel_failed');
  }
});
