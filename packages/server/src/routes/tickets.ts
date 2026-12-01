import { Router } from 'express';
import { nonEmptyStringSchema } from '@tripbox/shared';
import { requireAuth } from '../middleware/auth.js';
import { ticketsService } from '../services/ticketsService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../errors.js';

const MAX_DEVICE_ID_LENGTH = 128;

function getDeviceId(headerValue?: string | string[]) {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  const trimmed = raw?.trim() ?? '';

  if (trimmed.length > MAX_DEVICE_ID_LENGTH) {
    throw new HttpError(400, `x-device-id 长度不能超过 ${MAX_DEVICE_ID_LENGTH}`);
  }

  return trimmed || 'server';
}

function parseId(id: string | string[] | undefined) {
  const rawId = Array.isArray(id) ? id[0] : id;

  if (!rawId) {
    throw new HttpError(400, '缺少票据 ID');
  }

  return nonEmptyStringSchema.parse(rawId);
}

export const ticketsRouter = Router();

ticketsRouter.use(requireAuth);

ticketsRouter.route('/train')
  .get(asyncHandler(async (_req, res) => {
    res.json(ticketsService.listTrainTickets());
  }))
  .post(asyncHandler(async (req, res) => {
    const ticket = ticketsService.createTrainTicket(req.body, getDeviceId(req.header('x-device-id')));
    res.status(201).json(ticket);
  }));

ticketsRouter.route('/train/:id')
  .get(asyncHandler(async (req, res) => {
    res.json(ticketsService.getTrainTicket(parseId(req.params.id)));
  }))
  .put(asyncHandler(async (req, res) => {
    const ticket = ticketsService.updateTrainTicket(
      parseId(req.params.id),
      req.body,
      getDeviceId(req.header('x-device-id')),
    );
    res.json(ticket);
  }))
  .delete(asyncHandler(async (req, res) => {
    ticketsService.deleteTrainTicket(parseId(req.params.id), getDeviceId(req.header('x-device-id')));
    res.status(204).send();
  }));

ticketsRouter.route('/flight')
  .get(asyncHandler(async (_req, res) => {
    res.json(ticketsService.listFlightTickets());
  }))
  .post(asyncHandler(async (req, res) => {
    const ticket = ticketsService.createFlightTicket(req.body, getDeviceId(req.header('x-device-id')));
    res.status(201).json(ticket);
  }));

ticketsRouter.route('/flight/:id')
  .get(asyncHandler(async (req, res) => {
    res.json(ticketsService.getFlightTicket(parseId(req.params.id)));
  }))
  .put(asyncHandler(async (req, res) => {
    const ticket = ticketsService.updateFlightTicket(
      parseId(req.params.id),
      req.body,
      getDeviceId(req.header('x-device-id')),
    );
    res.json(ticket);
  }))
  .delete(asyncHandler(async (req, res) => {
    ticketsService.deleteFlightTicket(parseId(req.params.id), getDeviceId(req.header('x-device-id')));
    res.status(204).send();
  }));
