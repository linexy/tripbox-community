import { Router } from 'express';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { requireAuth } from '../middleware/auth.js';
import { sendPushToDevice } from '../services/pushDeliveryService.js';
import { pushSubscriptionService, type PushPlatform } from '../services/pushSubscriptionService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { readNonEmptyString, requireNonEmptyString } from '../utils/validation.js';

function parseSubscription(input: unknown): PushSubscriptionJSON {
  if (typeof input !== 'object' || input === null) {
    throw new HttpError(400, 'subscription 格式无效');
  }

  const payload = input as {
    endpoint?: unknown;
    expirationTime?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown } | null;
  };

  return {
    endpoint: requireNonEmptyString(payload.endpoint, 'subscription.endpoint'),
    expirationTime: typeof payload.expirationTime === 'number' || payload.expirationTime === null
      ? payload.expirationTime
      : null,
    keys: {
      p256dh: requireNonEmptyString(payload.keys?.p256dh, 'subscription.keys.p256dh'),
      auth: requireNonEmptyString(payload.keys?.auth, 'subscription.keys.auth'),
    },
  };
}

function parseSubscribePayload(input: unknown) {
  if (typeof input !== 'object' || input === null) {
    throw new HttpError(400, '请求体格式无效');
  }

  const payload = input as {
    deviceId?: unknown;
    subscription?: unknown;
  };

  return {
    deviceId: requireNonEmptyString(payload.deviceId, 'deviceId'),
    subscription: parseSubscription(payload.subscription),
  };
}

function parseUnsubscribePayload(input: unknown) {
  if (typeof input !== 'object' || input === null) {
    throw new HttpError(400, '请求体格式无效');
  }

  const payload = input as {
    deviceId?: unknown;
    endpoint?: unknown;
  };

  return {
    deviceId: readNonEmptyString(payload.deviceId) ?? undefined,
    endpoint: requireNonEmptyString(payload.endpoint, 'endpoint'),
  };
}

function parseTestPushPayload(input: unknown) {
  if (typeof input !== 'object' || input === null) {
    throw new HttpError(400, '请求体格式无效');
  }

  const payload = input as {
    deviceId?: unknown;
    title?: unknown;
    body?: unknown;
    url?: unknown;
  };

  return {
    deviceId: requireNonEmptyString(payload.deviceId, 'deviceId'),
    title: readNonEmptyString(payload.title) ?? 'TripBox 测试推送',
    body: readNonEmptyString(payload.body) ?? '这是一条来自 TripBox 的测试推送通知',
    url: readNonEmptyString(payload.url) ?? '/settings',
  };
}

function parseFcmRegisterPayload(input: unknown) {
  if (typeof input !== 'object' || input === null) {
    throw new HttpError(400, '请求体格式无效');
  }

  const payload = input as {
    deviceId?: unknown;
    token?: unknown;
    platform?: unknown;
  };

  const rawPlatform = readNonEmptyString(payload.platform);
  const platform: PushPlatform = rawPlatform === 'ios' ? 'ios' : 'android';

  return {
    deviceId: requireNonEmptyString(payload.deviceId, 'deviceId'),
    token: requireNonEmptyString(payload.token, 'token'),
    platform,
  };
}

function parseFcmUnregisterPayload(input: unknown) {
  if (typeof input !== 'object' || input === null) {
    throw new HttpError(400, '请求体格式无效');
  }

  const payload = input as {
    deviceId?: unknown;
    token?: unknown;
  };

  return {
    deviceId: readNonEmptyString(payload.deviceId) ?? undefined,
    token: requireNonEmptyString(payload.token, 'token'),
  };
}

export const pushRouter = Router();

pushRouter.get(
  '/public-key',
  asyncHandler(async (_req, res) => {
    if (!config.vapidPublicKey) {
      throw new HttpError(503, '服务器未配置 VAPID 公钥');
    }

    res.json({
      publicKey: config.vapidPublicKey,
      enabled: Boolean(config.vapidPublicKey && config.vapidPrivateKey && config.vapidEmail),
    });
  }),
);

pushRouter.use(requireAuth);

pushRouter.get(
  '/subscriptions',
  asyncHandler(async (req, res) => {
    const deviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId.trim() : '';
    if (!deviceId) {
      throw new HttpError(400, '缺少 deviceId');
    }

    const subscriptions = pushSubscriptionService.listByDeviceId(deviceId);
    res.json({
      items: subscriptions,
    });
  }),
);

pushRouter.post(
  '/subscribe',
  asyncHandler(async (req, res) => {
    const payload = parseSubscribePayload(req.body);
    const record = pushSubscriptionService.upsert(payload.deviceId, payload.subscription);
    res.status(201).json({
      endpoint: record.endpoint,
      deviceId: record.deviceId,
      updatedAt: record.updatedAt,
    });
  }),
);

pushRouter.post(
  '/unsubscribe',
  asyncHandler(async (req, res) => {
    const payload = parseUnsubscribePayload(req.body);
    pushSubscriptionService.remove(payload.endpoint, payload.deviceId);
    res.status(204).send();
  }),
);

pushRouter.post(
  '/fcm/register',
  asyncHandler(async (req, res) => {
    const payload = parseFcmRegisterPayload(req.body);
    const record = pushSubscriptionService.upsertFcm(
      payload.deviceId,
      payload.token,
      payload.platform,
    );
    res.status(201).json({
      endpoint: record.endpoint,
      deviceId: record.deviceId,
      updatedAt: record.updatedAt,
    });
  }),
);

pushRouter.post(
  '/fcm/unregister',
  asyncHandler(async (req, res) => {
    const payload = parseFcmUnregisterPayload(req.body);
    pushSubscriptionService.removeFcm(payload.token, payload.deviceId);
    res.status(204).send();
  }),
);

pushRouter.post(
  '/test',
  asyncHandler(async (req, res) => {
    const payload = parseTestPushPayload(req.body);
    const result = await sendPushToDevice(payload.deviceId, {
      title: payload.title,
      body: payload.body,
      url: payload.url,
      tag: 'tripbox-test-push',
    });
    res.json(result);
  }),
);
