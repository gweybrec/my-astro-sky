import express from 'express';
import { horizon } from '../services.js';
import { sendError } from './http-errors.js';

export const horizonRouter = express.Router();

/**
 * @swagger
 * /api/horizon:
 *   get:
 *     summary: Compute (or return cached) terrain horizon profile for a location
 *     description: >
 *       Ray-traces open DEM elevation tiles around the given latitude/longitude to
 *       produce the observer's real skyline — horizon altitude (degrees) sampled once
 *       per degree of azimuth (0 = North, clockwise). Also returns a best-effort
 *       `summits` array of named peaks (from OpenStreetMap) sitting on that skyline.
 *       Cached by rounded location.
 *     parameters:
 *       - in: query
 *         name: lat
 *         required: true
 *         schema: { type: number }
 *       - in: query
 *         name: lon
 *         required: true
 *         schema: { type: number }
 *       - in: query
 *         name: radiusKm
 *         schema: { type: number, default: 40 }
 *       - in: query
 *         name: obsHeightM
 *         description: Eye height above local ground in metres (default 1.7).
 *         schema: { type: number }
 *     responses:
 *       200:
 *         description: Horizon profile returned
 *       400:
 *         description: Invalid or missing lat/lon, or a latitude beyond ±85.05° (no elevation tiles)
 *       502:
 *         description: Failed to fetch or process elevation data
 */
horizonRouter.get('/api/horizon', async (req, res) => {
  try {
    const profile = await horizon.getProfile({
      lat: Number(req.query.lat),
      lon: Number(req.query.lon),
      radiusKm: req.query.radiusKm === undefined ? undefined : Number(req.query.radiusKm),
      obsHeightM:
        req.query.obsHeightM !== undefined && Number.isFinite(Number(req.query.obsHeightM))
          ? Number(req.query.obsHeightM)
          : null,
    });
    res.json(profile);
  } catch (err) {
    // The compute failure is an upstream error: sendError logs its cause, the original error.
    sendError(res, err, 'horizon_compute_failed');
  }
});

/**
 * @swagger
 * /api/elevation:
 *   get:
 *     summary: Ground elevation of a place, in metres
 *     description: >
 *       Read from one open Terrarium elevation tile (AWS `elevation-tiles-prod`), the same data as the
 *       terrain horizon; sea level where the tiles have no data. Not cached.
 *     parameters:
 *       - in: query
 *         name: lat
 *         required: true
 *         schema: { type: number }
 *       - in: query
 *         name: lon
 *         required: true
 *         schema: { type: number }
 *     responses:
 *       200:
 *         description: Elevation returned
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 elevationM: { type: number }
 *       400:
 *         description: Invalid or missing lat/lon, or a latitude beyond ±85.05° (no elevation tiles)
 *       502:
 *         description: Failed to fetch or decode the elevation tile
 */
horizonRouter.get('/api/elevation', async (req, res) => {
  try {
    res.json(
      await horizon.getElevation({ lat: Number(req.query.lat), lon: Number(req.query.lon) }),
    );
  } catch (err) {
    sendError(res, err, 'elevation_failed');
  }
});
