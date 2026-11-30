import express from 'express';
import type { ObservatoryChanges, ObservatoryInput } from '@myastrosky/core/domain/observatories';
import { observatories } from '../services.js';
import { sendError } from './http-errors.js';

export const observatoriesRouter = express.Router();

// ─── Observatories ───────────────────────────────────────────────────────────

/**
 * @swagger
 * components:
 *   schemas:
 *     Observatory:
 *       type: object
 *       properties:
 *         id: { type: string }
 *         name: { type: string }
 *         lat: { type: number, description: "Latitude, degrees north (-90..90)" }
 *         lon: { type: number, description: "Longitude, degrees east (-180..180)" }
 *         elevationM: { type: number, nullable: true, description: "Ground elevation in metres" }
 *         elevationManual: { type: boolean, description: "True when the user typed the elevation" }
 *         eyeHeightM: { type: number, description: "Eye height above the ground in metres" }
 *         skyRegionId: { type: string, nullable: true, description: "Sky region visible from here, or null for the whole sky" }
 *         timeZone: { type: string, nullable: true, description: "Time zone (Europe/Paris), or null for the device's" }
 *         horizon: { type: object, nullable: true, description: "Terrain horizon profile (cleared when the site moves or the eye height changes)" }
 *         position: { type: number }
 */

/**
 * @swagger
 * /api/observatories:
 *   get:
 *     summary: Get every observatory (named observing site)
 *     responses:
 *       200:
 *         description: Observatories ordered by position
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items: { $ref: '#/components/schemas/Observatory' }
 *       500:
 *         description: Server error
 */
observatoriesRouter.get('/api/observatories', async (_req, res) => {
  try {
    res.json(await observatories.list());
  } catch (err) {
    sendError(res, err, 'observatories_list_failed');
  }
});

/**
 * @swagger
 * /api/observatories:
 *   post:
 *     summary: Create an observatory
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, lat, lon]
 *             properties:
 *               name: { type: string }
 *               lat: { type: number }
 *               lon: { type: number }
 *               elevationM: { type: number, nullable: true }
 *               elevationManual: { type: boolean }
 *               eyeHeightM: { type: number }
 *               skyRegionId: { type: string, nullable: true }
 *               timeZone: { type: string, nullable: true }
 *               horizon: { type: object, nullable: true }
 *     responses:
 *       200:
 *         description: Observatory created
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 id: { type: string }
 *       400:
 *         description: Missing name, invalid position (INVALID_LAT_LON) or invalid elevation/eye height (OBSERVATORY_FIELD_INVALID)
 *       500:
 *         description: Server error
 */
observatoriesRouter.post('/api/observatories', async (req, res) => {
  try {
    res.json(await observatories.create(req.body as ObservatoryInput));
  } catch (err) {
    sendError(res, err, 'observatories_create_failed');
  }
});

/**
 * @swagger
 * /api/observatories/{id}:
 *   patch:
 *     summary: Change an observatory (only the fields sent)
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name: { type: string }
 *               lat: { type: number }
 *               lon: { type: number }
 *               elevationM: { type: number, nullable: true }
 *               elevationManual: { type: boolean }
 *               eyeHeightM: { type: number }
 *               skyRegionId: { type: string, nullable: true }
 *               timeZone: { type: string, nullable: true }
 *               horizon: { type: object, nullable: true }
 *               position: { type: number }
 *     responses:
 *       200:
 *         description: Observatory changed
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 ok: { type: boolean }
 *       400:
 *         description: Invalid field
 *       404:
 *         description: Observatory not found (OBSERVATORY_NOT_FOUND)
 *       500:
 *         description: Server error
 */
observatoriesRouter.patch('/api/observatories/:id', async (req, res) => {
  try {
    await observatories.update(req.params.id, req.body as ObservatoryChanges);
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'observatories_update_failed');
  }
});

/**
 * @swagger
 * /api/observatories/{id}:
 *   delete:
 *     summary: Delete an observatory (its photos lose it; refused while a plan uses it)
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Observatory deleted
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 ok: { type: boolean }
 *       404:
 *         description: Observatory not found (OBSERVATORY_NOT_FOUND)
 *       409:
 *         description: A plan uses the observatory (OBSERVATORY_IN_USE)
 *       500:
 *         description: Server error
 */
observatoriesRouter.delete('/api/observatories/:id', async (req, res) => {
  try {
    await observatories.remove(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'observatories_delete_failed');
  }
});

/**
 * @swagger
 * /api/observatories:
 *   delete:
 *     summary: Delete every observatory (photos and plans lose theirs)
 *     responses:
 *       200:
 *         description: Number of observatories deleted
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 deleted: { type: number }
 *       500:
 *         description: Server error
 */
observatoriesRouter.delete('/api/observatories', async (_req, res) => {
  try {
    res.json({ deleted: await observatories.removeAll() });
  } catch (err) {
    sendError(res, err, 'observatories_delete_all_failed');
  }
});
