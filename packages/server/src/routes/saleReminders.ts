import { Router } from 'express';
import { HttpError } from '../errors.js';
import { requireAuth } from '../middleware/auth.js';
import { saleReminderService } from '../services/saleReminderService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { readNonEmptyString, requireNonEmptyString } from '../utils/validation.js';

function parsePayload(input: unknown) {
  if (typeof input !== 'object' || input === null) {
    throw new HttpError(400, '请求体格式无效');
  }

  const payload = input as {
    id?: unknown;
    deviceId?: unknown;
    departureDate?: unknown;
    departureStation?: unknown;
    reminderTime?: unknown;
  };

  return {
    id: readNonEmptyString(payload.id) ?? undefined,
    deviceId: requireNonEmptyString(payload.deviceId, 'deviceId'),
    departureDate: requireNonEmptyString(payload.departureDate, 'departureDate'),
    departureStation: requireNonEmptyString(payload.departureStation, 'departureStation'),
    reminderTime: requireNonEmptyString(payload.reminderTime, 'reminderTime'),
  };
}

export const saleReminderRouter = Router();

saleReminderRouter.use(requireAuth);

saleReminderRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const items = saleReminderService.listPending();
    res.json({ items });
  }),
);

saleReminderRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const payload = parsePayload(req.body);
    const item = saleReminderService.create(payload);
    res.status(201).json(item);
  }),
);

saleReminderRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = requireNonEmptyString(req.params.id, 'id');
    const payload = parsePayload(req.body);
    const item = saleReminderService.update(id, payload);
    res.json(item);
  }),
);

saleReminderRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = requireNonEmptyString(req.params.id, 'id');
    saleReminderService.remove(id);
    res.status(204).send();
  }),
);
