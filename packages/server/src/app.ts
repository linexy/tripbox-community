import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { config } from './config.js';
import { initializeDatabase, startWalCheckpointScheduler } from './db/sqlite.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { apiRouter } from './routes/index.js';
import { startRail12306KeepaliveScheduler } from './services/rail12306KeepaliveService.js';
import { routeDistanceService } from './services/routeDistanceService.js';
import { startSaleReminderScheduler } from './services/saleReminderSchedulerService.js';
import { seedStations } from './services/stationService.js';
import { startTrainReminderScheduler } from './services/trainReminderSchedulerService.js';

initializeDatabase();
seedStations();
startWalCheckpointScheduler();
routeDistanceService.bootstrapTrainDistancesFromHistoricalTickets();
startSaleReminderScheduler();
startTrainReminderScheduler();
startRail12306KeepaliveScheduler();

const app = express();
const staticDir = path.resolve(process.cwd(), config.staticDir);
const staticIndexPath = path.join(staticDir, 'index.html');

app.use(cors(config.corsAllowedOrigins ? { origin: config.corsAllowedOrigins } : {}));

// 全局 JSON 体积限制 1mb；OCR 与同步接口需要大 body，
// 由 routes/index.ts 挂载处单独使用 8mb 的 express.json，这里跳过以免先被 1mb 拒掉。
const LARGE_JSON_PATH_PREFIXES = ['/api/v1/ocr', '/api/v1/sync'];
const defaultJsonParser = express.json({ limit: '1mb' });

app.use((req, res, next) => {
  const isLargeJsonPath = LARGE_JSON_PATH_PREFIXES.some(
    (prefix) => req.path === prefix || req.path.startsWith(`${prefix}/`),
  );

  if (isLargeJsonPath) {
    next();
    return;
  }

  defaultJsonParser(req, res, next);
});

app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    env: config.nodeEnv,
  });
});

app.use('/api/v1', apiRouter);

if (fs.existsSync(staticIndexPath)) {
  app.use(express.static(staticDir));

  app.get('*', (req, res, next) => {
    const acceptsHtml = (req.headers.accept ?? '').includes('text/html');
    if (!acceptsHtml || req.path.startsWith('/api/') || req.path === '/health') {
      next();
      return;
    }

    res.sendFile(staticIndexPath);
  });
}

app.use(notFoundHandler);
app.use(errorHandler);

export { app, config };
