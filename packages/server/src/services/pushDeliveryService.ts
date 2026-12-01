import fs from 'node:fs';
import {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';
import { HttpsProxyAgent } from 'https-proxy-agent';
import webpush from 'web-push';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { pushSubscriptionService, type PushSubscriptionRecord } from './pushSubscriptionService.js';

export interface PushMessagePayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

export interface PushDeliveryResult {
  delivered: number;
  removed: number;
  failed: number;
  total: number;
}

interface PushErrorDetails {
  endpoint: string;
  endpointHost: string | null;
  statusCode: number | null;
  code: string | null;
  name: string | null;
  reason: string;
  body: string;
}

type SendNotificationWithOptions = (
  subscription: PushSubscriptionJSON,
  payload?: string,
  options?: { timeout?: number },
) => ReturnType<typeof webpush.sendNotification>;

const AUTH_FAILURE_REMOVE_THRESHOLD = 5;

// 内存中的订阅连续失败计数（401/403/400），连续失败达到阈值后清理死订阅。
const subscriptionFailureCounts = new Map<string, number>();
let vapidConfigured = false;
let fcmMessaging: Messaging | null = null;

export function clearSubscriptionFailureCount(endpoint: string) {
  subscriptionFailureCounts.delete(endpoint);
}

export function isFcmConfigured() {
  return Boolean(
    config.fcmServiceAccountJson
    || config.fcmServiceAccountPath
    || process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()
    || getApps().length > 0,
  );
}

function ensureWebPushConfigured() {
  if (!config.vapidPublicKey || !config.vapidPrivateKey || !config.vapidEmail) {
    throw new HttpError(503, '服务器未完成 Web Push 配置');
  }

  if (!vapidConfigured) {
    webpush.setVapidDetails(
      config.vapidEmail,
      config.vapidPublicKey,
      config.vapidPrivateKey,
    );
    vapidConfigured = true;
  }
}

function ensureFcmMessaging(): Messaging {
  if (fcmMessaging) {
    return fcmMessaging;
  }

  const existingApps = getApps();
  if (existingApps.length > 0) {
    fcmMessaging = getMessaging(existingApps[0]);
    return fcmMessaging;
  }

  let serviceAccountRaw: string | null = config.fcmServiceAccountJson;
  if (!serviceAccountRaw && config.fcmServiceAccountPath) {
    try {
      serviceAccountRaw = fs.readFileSync(config.fcmServiceAccountPath, 'utf8');
    } catch (error) {
      throw new HttpError(
        503,
        `读取 FCM 服务账号文件失败: ${error instanceof Error ? error.message : '未知错误'}`,
      );
    }
  }

  let httpAgent: HttpsProxyAgent<string> | undefined;
  if (config.fcmProxyUrl) {
    try {
      httpAgent = new HttpsProxyAgent(config.fcmProxyUrl);
    } catch (error) {
      throw new HttpError(
        503,
        `FCM 代理地址格式无效: ${error instanceof Error ? error.message : '未知错误'}`,
      );
    }
  }

  if (serviceAccountRaw) {
    let serviceAccount: ServiceAccount;
    try {
      serviceAccount = JSON.parse(serviceAccountRaw) as ServiceAccount;
    } catch {
      throw new HttpError(503, 'FCM 服务账号 JSON 格式无效');
    }

    const app = initializeApp({
      credential: cert(serviceAccount, httpAgent),
      httpAgent,
    });
    fcmMessaging = getMessaging(app);
    return fcmMessaging;
  }

  if (process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()) {
    const app = initializeApp({
      credential: applicationDefault(httpAgent),
      httpAgent,
    });
    fcmMessaging = getMessaging(app);
    return fcmMessaging;
  }

  throw new HttpError(503, '服务器未完成 FCM 推送配置（请设置 FCM_SERVICE_ACCOUNT_PATH 或 FCM_SERVICE_ACCOUNT_JSON）');
}

async function sendToSubscription(
  subscription: PushSubscriptionJSON,
  payload: PushMessagePayload,
) {
  ensureWebPushConfigured();
  await (webpush.sendNotification as SendNotificationWithOptions)(
    subscription,
    JSON.stringify(payload),
    { timeout: config.requestTimeoutMs },
  );
}

async function sendToFcmToken(
  token: string,
  payload: PushMessagePayload,
) {
  const messaging = ensureFcmMessaging();
  await messaging.send({
    token,
    notification: {
      title: payload.title,
      body: payload.body,
    },
    data: {
      url: payload.url ?? '/',
      tag: payload.tag ?? '',
    },
    android: {
      priority: 'high',
      notification: {
        channelId: 'tripbox_reminders',
        tag: payload.tag,
      },
    },
  });
}

function readEndpointHost(endpoint: string) {
  try {
    return new URL(endpoint).host;
  } catch {
    return null;
  }
}

function maskEndpoint(endpoint: string) {
  const suffix = endpoint.length > 8 ? `…${endpoint.slice(-8)}` : endpoint;

  try {
    return `${new URL(endpoint).origin}/${suffix}`;
  } catch {
    return suffix;
  }
}

function buildPushErrorDetails(endpoint: string, error: unknown): PushErrorDetails {
  const statusCode = typeof error === 'object' && error !== null && 'statusCode' in error
    ? Number((error as { statusCode?: unknown }).statusCode)
    : null;
  const body = typeof error === 'object' && error !== null && 'body' in error
    ? String((error as { body?: unknown }).body ?? '').trim()
    : '';
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code ?? '').trim() || null
    : null;
  const name = error instanceof Error
    ? error.name
    : typeof error === 'object' && error !== null && 'name' in error
      ? String((error as { name?: unknown }).name ?? '').trim() || null
      : null;
  const rawMessage = error instanceof Error
    ? error.message
    : typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message?: unknown }).message ?? '')
      : String(error ?? '');
  const reason = rawMessage.trim() || body || code || name || '未知错误';

  return {
    endpoint: maskEndpoint(endpoint),
    endpointHost: readEndpointHost(endpoint),
    statusCode: Number.isFinite(statusCode) ? statusCode : null,
    code,
    name,
    reason,
    body,
  };
}

function buildPushErrorMessage(details: PushErrorDetails) {
  if (details.code === 'ETIMEDOUT') {
    return details.endpointHost?.includes('googleapis.com')
      ? '服务器当前无法连接 Google 推送网关 fcm.googleapis.com，请切换可访问 Google 的网络环境，或将服务端部署到可访问外网的主机后再试'
      : '服务器连接推送网关超时，请检查当前网络是否可访问对应的推送服务'
  }

  if (details.code === 'ENOTFOUND') {
    return `服务器无法解析推送网关域名${details.endpointHost ? ` ${details.endpointHost}` : ''}，请检查 DNS 或网络环境`;
  }

  if (details.code === 'ECONNREFUSED' || details.code === 'ECONNRESET') {
    return '服务器连接推送网关失败，请检查网络连通性或代理配置';
  }

  if (details.statusCode === 401 || details.statusCode === 403) {
    return '推送网关拒绝了当前订阅，请先取消订阅并重新订阅推送后再试';
  }

  return `推送网关发送失败${details.statusCode ? ` (${details.statusCode})` : ''}: ${details.reason}`;
}

function trackSubscriptionFailure(endpoint: string, deviceId: string) {
  const nextCount = (subscriptionFailureCounts.get(endpoint) ?? 0) + 1;
  subscriptionFailureCounts.set(endpoint, nextCount);

  if (nextCount >= AUTH_FAILURE_REMOVE_THRESHOLD) {
    console.warn('推送订阅连续失败达到阈值，清理死订阅:', {
      endpoint: maskEndpoint(endpoint),
      failures: nextCount,
    });
    pushSubscriptionService.remove(endpoint, deviceId);
    subscriptionFailureCounts.delete(endpoint);
    return true;
  }

  return false;
}

async function deliverSingleSubscription(
  record: PushSubscriptionRecord,
  payload: PushMessagePayload,
) {
  if (record.channel === 'fcm') {
    if (!record.fcmToken) {
      pushSubscriptionService.remove(record.endpoint, record.deviceId);
      return { kind: 'removed' as const };
    }

    try {
      await sendToFcmToken(record.fcmToken, payload);
      subscriptionFailureCounts.delete(record.endpoint);
      return { kind: 'delivered' as const };
    } catch (error) {
      if (error instanceof HttpError) {
        throw error;
      }

      const details = buildPushErrorDetails(record.endpoint, error);
      console.error('FCM 推送发送失败:', details);

      if (
        details.code === 'messaging/registration-token-not-registered'
        || details.code === 'messaging/invalid-registration-token'
      ) {
        pushSubscriptionService.remove(record.endpoint, record.deviceId);
        subscriptionFailureCounts.delete(record.endpoint);
        return { kind: 'removed' as const };
      }

      return { kind: 'failed' as const, details };
    }
  }

  if (!record.subscription) {
    pushSubscriptionService.remove(record.endpoint, record.deviceId);
    return { kind: 'removed' as const };
  }

  try {
    await sendToSubscription(record.subscription, payload);
    subscriptionFailureCounts.delete(record.endpoint);
    return { kind: 'delivered' as const };
  } catch (error) {
    if (error instanceof HttpError) {
      throw error;
    }

    const details = buildPushErrorDetails(record.endpoint, error);
    console.error('Web Push 发送失败:', details);

    if (details.statusCode === 404 || details.statusCode === 410) {
      pushSubscriptionService.remove(record.endpoint, record.deviceId);
      subscriptionFailureCounts.delete(record.endpoint);
      return { kind: 'removed' as const };
    }

    if (details.statusCode === 400 || details.statusCode === 401 || details.statusCode === 403) {
      const removedByThreshold = trackSubscriptionFailure(record.endpoint, record.deviceId);
      if (removedByThreshold) {
        return { kind: 'removed' as const };
      }
    }

    return { kind: 'failed' as const, details };
  }
}

async function sendPushToSubscriptions(
  subscriptions: PushSubscriptionRecord[],
  payload: PushMessagePayload,
  emptyMessage: string,
): Promise<PushDeliveryResult> {
  if (subscriptions.length === 0) {
    throw new HttpError(404, emptyMessage);
  }

  const hasWebPush = subscriptions.some((item) => item.channel === 'webpush');
  const hasFcm = subscriptions.some((item) => item.channel === 'fcm');

  if (hasWebPush && !hasFcm) {
    ensureWebPushConfigured();
  } else if (hasFcm && !hasWebPush) {
    ensureFcmMessaging();
  }

  let delivered = 0;
  let removed = 0;
  let failed = 0;
  let primaryHttpError: HttpError | null = null;
  const failureDetails: PushErrorDetails[] = [];

  const results = await Promise.allSettled(
    subscriptions.map((subscription) => deliverSingleSubscription(subscription, payload)),
  );

  for (const result of results) {
    if (result.status !== 'fulfilled') {
      if (result.reason instanceof HttpError) {
        failed += 1;
        if (!primaryHttpError) {
          primaryHttpError = result.reason;
        }
        console.error('推送通道不可用:', result.reason.message);
      }
      continue;
    }

    if (result.value.kind === 'delivered') {
      delivered += 1;
    } else if (result.value.kind === 'removed') {
      removed += 1;
    } else {
      failed += 1;
      failureDetails.push(result.value.details);
    }
  }

  if (delivered === 0) {
    if (primaryHttpError) {
      throw primaryHttpError;
    }

    if (failed > 0) {
      const primary = failureDetails[0];
      throw new HttpError(502, buildPushErrorMessage(primary), {
        failures: failureDetails,
        delivered,
        removed,
        failed,
        total: subscriptions.length,
      });
    }
  }

  return {
    delivered,
    removed,
    failed,
    total: subscriptions.length,
  };
}

export async function sendPushToDevice(deviceId: string, payload: PushMessagePayload) {
  const subscriptions = pushSubscriptionService.listByDeviceId(deviceId);
  return sendPushToSubscriptions(subscriptions, payload, '当前设备还没有可用的推送订阅');
}

export async function sendPushToAllDevices(payload: PushMessagePayload) {
  const subscriptions = pushSubscriptionService.listAll();
  return sendPushToSubscriptions(subscriptions, payload, '当前还没有可用的推送订阅');
}
