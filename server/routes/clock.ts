import express from 'express';
import { DomainError } from '@myastrosky/core/domain/errors';
import { machineClockOffset } from '../ntp.js';
import { sendError } from './http-errors.js';

export const clockRouter = express.Router();

/**
 * @swagger
 * /api/clock:
 *   get:
 *     summary: The true time, from an online time server (NTP)
 *     description: >
 *       The server's clock corrected by an NTP exchange with pool.ntp.org (time.google.com when it does not
 *       answer), kept for a minute. The caller adds half its own round trip to `utcMs` to get the time when the
 *       answer reached it. Used to set a goto mount's time precisely.
 *     responses:
 *       200:
 *         description: The corrected time
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 utcMs: { type: number, description: "True UTC time when the answer was made, ms since the epoch" }
 *                 uncertaintyMs: { type: number, description: "Half the NTP round trip, ms" }
 *       502:
 *         description: No time server answered (NETWORK_ERROR)
 */
clockRouter.get('/api/clock', async (_req, res) => {
  try {
    let offset;
    try {
      offset = await machineClockOffset();
    } catch (err) {
      const failure = new DomainError('upstream', 'No time server answered', {
        code: 'NETWORK_ERROR',
      });
      failure.cause = err;
      throw failure;
    }
    res.json({
      utcMs: Date.now() + offset.offsetMs,
      uncertaintyMs: Math.max(1, Math.abs(offset.delayMs) / 2),
    });
  } catch (err) {
    sendError(res, err, 'clock_ntp_failed');
  }
});
