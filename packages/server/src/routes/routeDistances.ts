import { Router } from 'express';
import { HttpError } from '../errors.js';
import { requireAuth } from '../middleware/auth.js';
import { routeDistanceService } from '../services/routeDistanceService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireNonEmptyString, requirePlainObject } from '../utils/validation.js';

function readPositiveNumber(value: unknown, field: string) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    throw new HttpError(400, `${field} 必须为正数`);
  }

  return numeric;
}

export const routeDistanceRouter = Router();
routeDistanceRouter.use(requireAuth);

routeDistanceRouter.get('/train', asyncHandler(async (req, res) => {
  const from = requireNonEmptyString(req.query.from, 'from');
  const to = requireNonEmptyString(req.query.to, 'to');
  const item = routeDistanceService.findTrainDistance(from, to);
  res.json({ item });
}));

routeDistanceRouter.post('/train', asyncHandler(async (req, res) => {
  const payload = requirePlainObject(req.body) as {
    from?: unknown;
    to?: unknown;
    distanceKm?: unknown;
    distance?: unknown;
  };

  const from = requireNonEmptyString(payload.from, 'from');
  const to = requireNonEmptyString(payload.to, 'to');
  const distanceKm = payload.distanceKm != null
    ? readPositiveNumber(payload.distanceKm, 'distanceKm')
    : readPositiveNumber(payload.distance, 'distance');

  const item = routeDistanceService.upsertTrainDistance({
    from,
    to,
    distanceKm,
    source: 'manual',
    confidence: 'high',
  });

  res.status(201).json({ item });
}));
