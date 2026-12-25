import express from 'express';
import fs from 'fs';
import { isDomainError } from '@myastrosky/core/domain/errors';
import type { NovaSolveHints } from '@myastrosky/core/domain/solve';
import { removeUpload, upload, uploadSolve } from './shared.js';
import { novaSolve } from '../services.js';
import { sendError } from './http-errors.js';
import { logServerError } from '../logger.js';
import { msg, parseServerLang } from '../messages.js';

/**
 * The upload on disk, read only as it is needed: astrometry.net gets a FITS file streamed from it, and the service
 * reads only the start of a FITS file for its size. A stack of several hundred megabytes never sits in memory.
 */
function uploadedFile(filePath: string): Promise<Blob> {
  return fs.openAsBlob(filePath, { type: 'application/octet-stream' });
}

export const novaSolveRouter = express.Router();

const langOf = (body: any) => parseServerLang(body?.lang);

/** The 400 the routes send for a rule of the service they report with a code and a message in the client's language. */
function sendRule(res: express.Response, err: unknown, messages: Record<string, string>): boolean {
  if (isDomainError(err) && err.code && err.code in messages) {
    res.status(400).json({ error: messages[err.code], code: err.code });
    return true;
  }
  return false;
}

/**
 * @swagger
 * /api/solve-plate:
 *   post:
 *     summary: Submit a photo to Astrometry.net for plate solving
 *     consumes:
 *       - multipart/form-data
 *     responses:
 *       200:
 *         description: Plate solve job submitted successfully
 */
// --- Astrometry.net plate solve routes ---
novaSolveRouter.post('/api/solve-plate', uploadSolve.single('photo'), async (req, res) => {
  try {
    // Get language from request (default to 'en')
    const lang = langOf(req.body);

    if (!(await novaSolve.isConfigured())) {
      res.status(400).json({
        error: msg.api.astrometryNotConfiguredOnServer(lang),
        code: 'ASTROMETRY_NOT_CONFIGURED',
      });
      return;
    }

    const file = req.file;
    if (!file) {
      res.status(400).json({
        error: msg.api.noFile(lang),
        code: 'NO_FILE',
      });
      return;
    }

    // Parse optional hints from request body
    const hints: NovaSolveHints = {};
    if (req.body.ra !== undefined) hints.ra = parseFloat(req.body.ra);
    if (req.body.dec !== undefined) hints.dec = parseFloat(req.body.dec);
    if (req.body.radius !== undefined) hints.radius = parseFloat(req.body.radius);
    if (req.body.scale_lower !== undefined) hints.scale_lower = parseFloat(req.body.scale_lower);
    if (req.body.scale_upper !== undefined) hints.scale_upper = parseFloat(req.body.scale_upper);

    let jobId: string;
    try {
      jobId = await novaSolve.submit(
        { fileName: file.originalname, bytes: await uploadedFile(file.path) },
        Object.keys(hints).length > 0 ? hints : undefined,
      );
    } catch (err) {
      if (
        sendRule(res, err, {
          CANNOT_DETERMINE_DIMENSIONS: msg.api.cannotDetermineImageDimensions(lang),
        })
      ) {
        return;
      }
      throw err;
    }
    res.json({ jobId });
  } catch (err: any) {
    sendError(res, err, 'astrometry_submit_failed');
  } finally {
    // `submit` returns once the upload to astrometry.net is over: the file on disk is no longer needed.
    await removeUpload(req.file);
  }
});

/**
 * @swagger
 * /api/solve-plate/resume:
 *   post:
 *     summary: Follow again an Astrometry.net submission sent earlier
 *     description: Starts a new local job that polls the given submission (the jobs are lost when the app restarts). Nothing is uploaded to Astrometry.net; the picture's size is enough to map its solution.
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [width, height, submissionId]
 *             properties:
 *               width:
 *                 type: integer
 *                 description: The picture's width in pixels
 *               height:
 *                 type: integer
 *                 description: The picture's height in pixels
 *               submissionId:
 *                 type: integer
 *               fits:
 *                 type: boolean
 *                 description: The picture sent was a FITS file (rows count from the bottom); false by default
 *               budgetMs:
 *                 type: integer
 *                 description: How long the job is followed, in milliseconds (15 minutes, the default, at most); 0 asks once where the submission stands
 *               lang:
 *                 type: string
 *     responses:
 *       200:
 *         description: The new local job id
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 jobId:
 *                   type: string
 *       400:
 *         description: No API key, an invalid submission id or size
 *       500:
 *         description: Server error
 */
novaSolveRouter.post('/api/solve-plate/resume', async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const lang = langOf(body);
  const notConfigured = msg.api.astrometryNotConfigured(lang);
  try {
    const jobId = await novaSolve.resume(
      { width: Number(body.width), height: Number(body.height) },
      Number(body.submissionId),
      {
        fits: body.fits === true,
        ...(body.budgetMs !== undefined ? { budgetMs: Number(body.budgetMs) || 0 } : {}),
      },
    );
    res.json({ jobId });
  } catch (err) {
    if (
      sendRule(res, err, {
        ASTROMETRY_NOT_CONFIGURED: notConfigured,
        INVALID_SUBMISSION_ID: msg.api.invalidSubmissionId(lang),
        CANNOT_DETERMINE_DIMENSIONS: msg.api.cannotDetermineImageDimensions(lang),
      })
    ) {
      return;
    }
    sendError(res, err, 'astrometry_resume_failed');
  }
});

/**
 * @swagger
 * /api/solve-plate/{id}:
 *   get:
 *     summary: Get Astrometry.net job status and correspondences
 *     description: Retrieve the status and plate solving results for a submitted Astrometry.net job
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: The job ID returned from /api/solve-plate POST submission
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
 *                   enum: [pending, succeeded, failed]
 *                 correspondences:
 *                   type: array
 *                   description: Star correspondences if solve succeeded
 *                 error:
 *                   type: string
 *                   description: Error message if solve failed
 *                 dsoIds:
 *                   type: array
 *                   items:
 *                     type: string
 *                 submissionId:
 *                   type: integer
 *                   description: The Astrometry.net submission, once the picture is sent (for /api/solve-plate/resume)
 *                 errorCode:
 *                   type: string
 *                   enum: [SOLVE_FAILED, SOLVE_NO_REFERENCE_POINTS, SOLVE_UPLOAD_REFUSED]
 *                   description: Why a failed solve failed, when that is known (`error` is English, for the logs)
 *       404:
 *         description: Job not found
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                   example: "Job introuvable"
 *                 code:
 *                   type: string
 *                   enum: [JOB_NOT_FOUND]
 *       500:
 *         description: Server error
 */
novaSolveRouter.get('/api/solve-plate/:id', async (req, res) => {
  try {
    res.json(await novaSolve.getJob(req.params.id));
  } catch (err) {
    if (isDomainError(err) && err.kind === 'notFound') {
      res.status(404).json(err.body ?? { error: err.message });
      return;
    }
    sendError(res, err, 'astrometry_job_failed');
  }
});

/**
 * @swagger
 * /api/astrometry/submissions:
 *   get:
 *     summary: One page of the user's Astrometry.net submissions, most recent first
 *     description: Only the submissions of the page are looked up on Astrometry.net.
 *     parameters:
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *           default: 0
 *         description: How many of the most recent submissions to skip
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 5
 *           maximum: 20
 *         description: How many submissions the page holds
 *     responses:
 *       200:
 *         description: The page and the number of submissions in all
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 submissions:
 *                   type: array
 *                   items:
 *                     type: object
 *                 total:
 *                   type: integer
 *       400:
 *         description: No API key (ASTROMETRY_NOT_CONFIGURED)
 *       429:
 *         description: Astrometry.net refuses for too many requests (ASTROMETRY_RATE_LIMITED)
 *       500:
 *         description: Server error
 */
// --- List user's astrometry.net submissions ---
novaSolveRouter.get('/api/astrometry/submissions', async (req, res) => {
  try {
    const offset = req.query.offset === undefined ? undefined : Number(req.query.offset);
    const limit = req.query.limit === undefined ? undefined : Number(req.query.limit);
    res.json(await novaSolve.listSubmissions({ offset, limit }));
  } catch (err: any) {
    if (sendRule(res, err, { ASTROMETRY_NOT_CONFIGURED: 'ASTROMETRY_API_KEY not configured' })) {
      return;
    }
    sendError(res, err, 'astrometry_list_submissions_failed');
  }
});

/**
 * @swagger
 * /api/astrometry/reuse:
 *   post:
 *     summary: Reuse an existing Astrometry.net submission for a new photo
 *     consumes:
 *       - multipart/form-data
 *     responses:
 *       200:
 *         description: >
 *           Submission reused ({ success: true, correspondences, dsoIds? }: dsoIds, the objects in the field), or not
 *           ({ success: false, error, code? }, the code
 *           being REUSE_JOB_NOT_SOLVED, REUSE_OTHER_IMAGE or REUSE_NO_STARS when the reason is known)
 *       429:
 *         description: Astrometry.net refuses for too many requests (ASTROMETRY_RATE_LIMITED)
 */
// --- Reuse existing astrometry.net submission ---
novaSolveRouter.post('/api/astrometry/reuse', upload.single('photo'), async (req, res) => {
  try {
    const lang = langOf(req.body);

    const notConfigured = msg.api.astrometryNotConfigured(lang);

    const file = req.file;
    if (!file) {
      // Without a file there is no service call to refuse for a missing key, and the key comes first.
      if (!(await novaSolve.isConfigured())) {
        res.status(400).json({ error: notConfigured, code: 'ASTROMETRY_NOT_CONFIGURED' });
        return;
      }
      res.status(400).json({
        error: msg.api.noFile(lang),
        code: 'NO_FILE',
      });
      return;
    }

    let result;
    try {
      result = await novaSolve.reuse(
        { fileName: file.originalname, bytes: file.buffer },
        parseInt(req.body.jobId, 10),
      );
    } catch (err) {
      if (
        sendRule(res, err, {
          ASTROMETRY_NOT_CONFIGURED: notConfigured,
          INVALID_JOB_ID: msg.api.invalidJobId(lang),
          CANNOT_DETERMINE_DIMENSIONS: msg.api.cannotDetermineImageDimensions(lang),
        })
      ) {
        return;
      }
      throw err;
    }

    if (result.success) {
      // With the objects astrometry.net found in the field, which join the photo's (as on the phone).
      res.json({
        success: true,
        correspondences: result.correspondences,
        ...(result.dsoIds ? { dsoIds: result.dsoIds } : {}),
      });
    } else {
      res.json({
        success: false,
        error: result.error,
        ...(result.code ? { code: result.code } : {}),
      });
    }
  } catch (err: any) {
    sendError(res, err, 'astrometry_reuse_failed');
  }
});
