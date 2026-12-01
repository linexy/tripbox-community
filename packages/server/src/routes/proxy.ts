import express, { Router } from 'express';
import { HttpError } from '../errors.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requirePlainObject } from '../utils/validation.js';
import { proxyStationScreen, proxyTrainStopTime } from '../services/proxyService.js';

export const proxyRouter = Router();

proxyRouter.use(requireAuth);

proxyRouter.post(
  '/stationScreen',
  express.text({ type: 'application/x-www-form-urlencoded' }),
  asyncHandler(async (req, res) => {
    const data = await proxyStationScreen(typeof req.body === 'string' ? req.body : '');
    res.json(data);
  }),
);

proxyRouter.post(
  '/trainStopTime',
  asyncHandler(async (req, res) => {
    const payload = requirePlainObject(req.body);
    if (typeof payload.TrainNumber !== 'string' || typeof payload.DepartDate !== 'string') {
      throw new HttpError(400, 'TrainNumber 和 DepartDate 必须为字符串');
    }

    const data = await proxyTrainStopTime({
      TrainNumber: payload.TrainNumber,
      DepartDate: payload.DepartDate,
    });
    res.json(data);
  }),
);
