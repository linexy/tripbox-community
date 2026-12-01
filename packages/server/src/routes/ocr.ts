import { Router } from 'express';
import { HttpError } from '../errors.js';
import { requireAuth } from '../middleware/auth.js';
import { ocrService } from '../services/ocrService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const ocrRouter = Router();

function parseImagePayload(body: unknown) {
  const image = typeof (body as { image?: unknown } | null)?.image === 'string'
    ? (body as { image: string }).image.trim()
    : '';

  if (!image) {
    throw new HttpError(400, '图片内容不能为空');
  }

  return { image };
}

ocrRouter.use(requireAuth);

ocrRouter.post('/train', asyncHandler(async (req, res) => {
  const payload = parseImagePayload(req.body);
  const result = await ocrService.recognizeTrainTicket(payload.image);
  res.json(result);
}));

ocrRouter.post('/flight', asyncHandler(async (req, res) => {
  const payload = parseImagePayload(req.body);
  const result = await ocrService.recognizeFlightTicket(payload.image);
  res.json(result);
}));

ocrRouter.post('/auto', asyncHandler(async (req, res) => {
  const payload = parseImagePayload(req.body);
  const result = await ocrService.recognizeAutoTicket(payload.image);
  res.json(result);
}));
