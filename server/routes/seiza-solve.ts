import express from 'express';
import path from 'path';
import type { SeizaHints } from '@myastrosky/core/seiza';
import { ALLOWED_PHOTO_EXTENSIONS, removeUpload, scalesOf, uploadSolve } from './shared.js';
import { solveWithSeiza } from '../seiza.js';
import { createJob, getJob, updateJob, cancelJob } from '../solve-queue.js';
import { msg, parseServerLang } from '../messages.js';
import { sendError } from './http-errors.js';
import { logServerError } from '../logger.js';

export const seizaSolveRouter = express.Router();

/** Seiza reads the usual pictures and FITS; the app sends a TIFF or XISF as the PNG made from it. */
const SEIZA_EXTENSIONS = new Set([...ALLOWED_PHOTO_EXTENSIONS, '.fit', '.fits']);

/** The hints of a request, or null when one is missing or is not a number. */
function hintsOf(body: Record<string, unknown>): SeizaHints | null {
  const ra = parseFloat(String(body.ra));
  const dec = parseFloat(String(body.dec));
  const scales = scalesOf(body.scales);
  return Number.isFinite(ra) && Number.isFinite(dec) && scales.length > 0
    ? { ra, dec, scales }
    : null;
}

/**
 * @swagger
 * /api/solve-seiza:
 *   post:
 *     summary: Submit a Seiza plate solve job
 *     description: >
 *       The solver shipped with the app. It needs the target object's position and the picture's scale.
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [photo, ra, dec, scales]
 *             properties:
 *               photo:
 *                 type: string
 *                 format: binary
 *               ra:
 *                 type: number
 *                 description: Right ascension of the target object, in degrees
 *               dec:
 *                 type: number
 *                 description: Declination of the target object, in degrees
 *               scales:
 *                 type: string
 *                 description: Possible scales in arcseconds per pixel, the likeliest first, separated by commas
 *                 example: '1.04,2.08'
 *               lang:
 *                 type: string
 *                 enum: [fr, en, es, de]
 *     responses:
 *       202:
 *         description: Job accepted, poll GET /api/solve-seiza/:jobId for result
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 jobId:
 *                   type: string
 *       400:
 *         description: Missing file (MISSING_FILE), unsupported format (UNSUPPORTED_FORMAT), or missing hint (SOLVE_HINT_MISSING)
 *       500:
 *         description: Server error
 */
seizaSolveRouter.post('/api/solve-seiza', uploadSolve.single('photo'), async (req, res) => {
  const lang = parseServerLang(req.body?.lang);
  const upload = req.file;
  if (!upload) {
    res.status(400).json({ error: msg.api.missingFile(lang), code: 'MISSING_FILE' });
    return;
  }
  const refuse = async (error: string, code: string) => {
    await removeUpload(upload);
    res.status(400).json({ success: false, error, code });
  };
  const ext = path.extname(upload.originalname).toLowerCase() || '.jpg';
  if (!SEIZA_EXTENSIONS.has(ext)) {
    await refuse(msg.seiza.unsupportedFormat(lang, ext), 'UNSUPPORTED_FORMAT');
    return;
  }
  const hints = hintsOf(req.body);
  if (!hints) {
    await refuse(msg.seiza.hintMissing(lang), 'SOLVE_HINT_MISSING');
    return;
  }

  const job = createJob();
  res.status(202).json({ jobId: job.id });
  updateJob(job.id, { status: 'running' });
  try {
    const result = await solveWithSeiza(upload.path, ext, hints, lang, job.abortController.signal);
    if (job.abortController.signal.aborted) return;
    updateJob(job.id, {
      status: result.success ? 'success' : 'failed',
      result,
      error: result.error,
    });
  } catch (err) {
    if ((err as { code?: string }).code === 'SOLVE_CANCELED') return; // `cancelJob` set the state
    logServerError('seiza_background_solve_failed', err);
    updateJob(job.id, { status: 'failed', error: msg.seiza.failed(lang) });
  } finally {
    await removeUpload(upload);
  }
});

/**
 * @swagger
 * /api/solve-seiza/{jobId}:
 *   get:
 *     summary: Get Seiza solve job status and result
 *     parameters:
 *       - in: path
 *         name: jobId
 *         required: true
 *         schema:
 *           type: string
 *         description: Job ID returned from POST /api/solve-seiza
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
 *         description: Job not found (JOB_NOT_FOUND)
 *       500:
 *         description: Server error
 */
seizaSolveRouter.get('/api/solve-seiza/:jobId', (req, res) => {
  try {
    const job = getJob(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'Job not found', code: 'JOB_NOT_FOUND' });
      return;
    }
    res.json({ jobId: job.id, status: job.status, result: job.result, error: job.error });
  } catch (err) {
    sendError(res, err, 'seiza_job_status_failed');
  }
});

/**
 * @swagger
 * /api/solve-seiza/{jobId}:
 *   delete:
 *     summary: Cancel an in-progress Seiza solve job
 *     parameters:
 *       - in: path
 *         name: jobId
 *         required: true
 *         schema:
 *           type: string
 *         description: Job ID returned from POST /api/solve-seiza
 *     responses:
 *       200:
 *         description: Job canceled successfully
 *       404:
 *         description: Job not found (JOB_NOT_FOUND)
 *       500:
 *         description: Server error
 */
seizaSolveRouter.delete('/api/solve-seiza/:jobId', (req, res) => {
  try {
    if (!cancelJob(req.params.jobId)) {
      res.status(404).json({ error: 'Job not found', code: 'JOB_NOT_FOUND' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'seiza_cancel_failed');
  }
});
