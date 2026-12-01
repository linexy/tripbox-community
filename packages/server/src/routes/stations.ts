import { Router } from 'express';
import { getAllTrainStations, getAllAirports } from '../services/stationService.js';

export const stationRouter = Router();

stationRouter.get('/train', (_req, res) => {
  const stations = getAllTrainStations();
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.json(stations);
});

stationRouter.get('/airports', (_req, res) => {
  const airports = getAllAirports();
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.json(airports);
});
