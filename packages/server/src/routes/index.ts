import express, { Router, type Router as ExpressRouter } from 'express';
import { config } from '../config.js';
import { hasValidAuthToken } from '../middleware/auth.js';
import { icalRouter } from './ical.js';
import { import12306Router } from './import12306.js';
import { ocrRouter } from './ocr.js';
import { proxyRouter } from './proxy.js';
import { pushRouter } from './push.js';
import { saleReminderRouter } from './saleReminders.js';
import { routeDistanceRouter } from './routeDistances.js';
import { stationRouter } from './stations.js';
import { syncRouter } from './sync.js';
import { ticketsRouter } from './tickets.js';

export const apiRouter: ExpressRouter = Router();

const API_VERSION = '0.2.0';

apiRouter.get('/status', (req, res) => {
  // 未携带有效令牌时只暴露最小信息；带有效 Bearer token 才返回完整状态
  if (!hasValidAuthToken(req)) {
    res.json({
      status: 'ok',
      version: API_VERSION,
    });
    return;
  }

  res.json({
    status: 'ok',
    version: API_VERSION,
    name: 'TripBox API',
    timestamp: new Date().toISOString(),
    modules: ['proxy', 'sync', 'tickets', 'ical', 'push', 'import12306', 'sale-reminders', 'route-distances', 'stations', 'ocr'],
    features: {
      sync: true,
      ical: Boolean(config.icalToken),
      push: Boolean(config.vapidPublicKey && config.vapidPrivateKey && config.vapidEmail),
      saleReminders: true,
      ticketOcr: Boolean(config.ocrApiUrl && config.ocrApiKey),
      import12306: true,
      import12306SmsLoginConfigured: Boolean(
        config.rail12306Username && config.rail12306Password && config.rail12306Identity,
      ),
      import12306Keepalive: config.rail12306KeepaliveEnabled,
      localFirst: true,
    },
    environment: {
      nodeEnv: config.nodeEnv,
      requestTimeoutMs: config.requestTimeoutMs,
      rail12306KeepaliveIntervalMinutes: config.rail12306KeepaliveIntervalMinutes,
      rail12306KeepaliveActiveWindowHours: config.rail12306KeepaliveActiveWindowHours,
    },
    pushHints: {
      webPushRequiresOutboundNetwork: true,
      chromiumGatewayHost: 'fcm.googleapis.com',
    },
  });
});

// OCR 与同步接口的 JSON body 上限为 8mb（全局 1mb 解析在 app.ts 中已跳过这两个路径前缀）
const largeJsonParser = express.json({ limit: '8mb' });

apiRouter.use('/ical', icalRouter);
apiRouter.use('/import/12306', import12306Router);
apiRouter.use('/ocr', largeJsonParser, ocrRouter);
apiRouter.use('/push', pushRouter);
apiRouter.use('/sale-reminders', saleReminderRouter);
apiRouter.use('/route-distances', routeDistanceRouter);
apiRouter.use('/stations', stationRouter);
apiRouter.use('/proxy', proxyRouter);
apiRouter.use('/sync', largeJsonParser, syncRouter);
apiRouter.use('/tickets', ticketsRouter);
