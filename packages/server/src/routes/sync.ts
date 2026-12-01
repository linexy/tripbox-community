import { Router } from 'express';
import { parseSyncPullRequest, parseSyncPushPayload } from '@tripbox/shared';
import { requireAuth } from '../middleware/auth.js';
import { syncService } from '../services/syncService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const syncRouter = Router();

syncRouter.use(requireAuth);

syncRouter.post(
  '/push',
  asyncHandler(async (req, res) => {
    const payload = parseSyncPushPayload(req.body);
    const response = syncService.push(payload);
    res.json(response);
  }),
);

syncRouter.post(
  '/pull',
  asyncHandler(async (req, res) => {
    const request = parseSyncPullRequest(req.body);
    const response = syncService.pull(request);
    res.json(response);
  }),
);
