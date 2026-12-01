import type { PluginListenerHandle } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { readUserSettings } from '../db/repositories/settingsRepo';
import { checkNotificationPermissionState } from './notificationService';
import { readApiErrorPayload, requireApiRequestBase } from './apiRequestBase';
import { isAndroidNative, isNativePlatform } from '../utils/platform';

const SW_READY_TIMEOUT_MS = 8000;
const PUSH_STEP_TIMEOUT_MS = 12000;
const FCM_TOKEN_STORAGE_KEY = 'tripbox_community_fcm_token';
const ANDROID_NOTIFICATION_CHANNEL_ID = 'tripbox_reminders';

// 串行化订阅/退订操作，避免并发竞态导致后完成的退订误删新注册的 FCM Token
let pushOperationQueue: Promise<unknown> = Promise.resolve();

function enqueuePushOperation<T>(operation: () => Promise<T>): Promise<T> {
  const next = pushOperationQueue.then(operation, operation);
  pushOperationQueue = next.catch(() => undefined);
  return next;
}

function base64UrlToUint8Array(base64Url: string) {
  const padding = '='.repeat((4 - base64Url.length % 4) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

function getServiceWorkerUrl() {
  return '/push-sw.js';
}

function toUint8Array(value: ArrayBuffer | ArrayBufferView | null | undefined) {
  if (!value) {
    return null;
  }

  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }

  return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
}

function uint8ArrayEquals(left: Uint8Array | null, right: Uint8Array) {
  if (!left || left.length !== right.length) {
    return false;
  }

  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) {
      return false;
    }
  }

  return true;
}

function readCachedFcmToken(): string | null {
  try {
    const token = localStorage.getItem(FCM_TOKEN_STORAGE_KEY)?.trim();
    return token || null;
  } catch {
    return null;
  }
}

function writeCachedFcmToken(token: string | null) {
  try {
    if (token?.trim()) {
      localStorage.setItem(FCM_TOKEN_STORAGE_KEY, token.trim());
    } else {
      localStorage.removeItem(FCM_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage failures
  }
}

function buildFcmEndpoint(token: string) {
  return `fcm://${token}`;
}

async function ensureAndroidNotificationChannel() {
  if (!isAndroidNative()) {
    return;
  }

  await PushNotifications.createChannel({
    id: ANDROID_NOTIFICATION_CHANNEL_ID,
    name: '行程与抢票提醒',
    description: '列车出行提醒与 12306 抢票开售提醒',
    importance: 4,
    visibility: 1,
    vibration: true,
  }).catch(() => undefined);
}

async function readErrorMessage(response: Response, fallbackMessage: string) {
  const payload = await readApiErrorPayload<{
    message?: string;
    details?: {
      reason?: string;
      statusCode?: number | null;
      endpointHost?: string | null;
      code?: string | null;
    };
  }>(response);
  if (payload?.message) {
    const detailParts = [
      payload.details?.reason,
      payload.details?.code,
      payload.details?.endpointHost ? `网关: ${payload.details.endpointHost}` : null,
    ].filter(Boolean);
    return detailParts.length > 0
      ? `${payload.message} (${detailParts.join(' | ')})`
      : payload.message;
  }

  return fallbackMessage;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string) {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(message));
    }, timeoutMs);

    promise
      .then((value) => {
        window.clearTimeout(timer);
        resolve(value);
      })
      .catch((error) => {
        window.clearTimeout(timer);
        reject(error);
      });
  });
}

function isPushSupported() {
  if (isNativePlatform()) {
    return true;
  }

  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

async function registerPushServiceWorker() {
  if (!isPushSupported()) {
    throw new Error('当前浏览器不支持推送订阅');
  }

  return withTimeout(
    navigator.serviceWorker.register(getServiceWorkerUrl()).then(async (registration) => {
      await registration.update().catch(() => undefined);
      return registration;
    }),
    PUSH_STEP_TIMEOUT_MS,
    '注册 Service Worker 超时，请刷新页面后重试',
  );
}

async function getReadyPushRegistration() {
  const registration = await registerPushServiceWorker();

  try {
    const readyRegistration = await withTimeout(
      navigator.serviceWorker.ready,
      SW_READY_TIMEOUT_MS,
      'Service Worker 长时间未就绪，请关闭 PWA 后重新打开再试',
    );

    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => window.setTimeout(resolve, 300));
    }

    return readyRegistration ?? registration;
  } catch (error) {
    if (registration.active || registration.waiting || registration.installing) {
      return registration;
    }
    throw error;
  }
}

async function getApiBaseAndHeaders() {
  const { baseUrl, deviceId, headers } = await requireApiRequestBase('/api/v1/push', {
    missingConfigMessage: '请先配置同步服务器、Token 和设备信息',
    requireDeviceId: true,
    missingDeviceIdMessage: '请先配置同步服务器、Token 和设备信息',
  });

  return {
    baseUrl,
    deviceId,
    headers,
  };
}

async function registerNativeFcmToken(): Promise<string> {
  await ensureAndroidNotificationChannel();

  let settled = false;
  const handles: PluginListenerHandle[] = [];

  const tokenPromise = new Promise<string>((resolve, reject) => {
    void Promise.all([
      PushNotifications.addListener('registration', (token) => {
        const value = token.value?.trim();
        if (!value) {
          reject(new Error('FCM 返回的设备令牌为空'));
          return;
        }
        writeCachedFcmToken(value);
        resolve(value);
      }),
      PushNotifications.addListener('registrationError', (err) => {
        reject(new Error(err?.error || 'FCM 注册失败，请确认设备支持 Google Play 服务'));
      }),
    ])
      .then(([reg, regErr]) => {
        if (settled) {
          void reg.remove().catch(() => undefined);
          void regErr.remove().catch(() => undefined);
          return undefined;
        }
        handles.push(reg, regErr);
        return PushNotifications.register();
      })
      .catch((error) => {
        reject(error);
      });
  });

  try {
    return await withTimeout(
      tokenPromise,
      PUSH_STEP_TIMEOUT_MS,
      '获取 FCM 推送令牌超时，请确认设备网络连接 Google 服务正常后重试',
    );
  } finally {
    settled = true;
    await Promise.all(handles.map((handle) => handle.remove().catch(() => undefined)));
  }
}

async function registerFcmTokenWithServer(token: string) {
  const { baseUrl, deviceId, headers } = await getApiBaseAndHeaders();
  const platform = isAndroidNative() ? 'android' : 'ios';

  const response = await withTimeout(
    fetch(`${baseUrl}/fcm/register`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        deviceId,
        token,
        platform,
      }),
    }),
    PUSH_STEP_TIMEOUT_MS,
    '保存 FCM 推送订阅超时，请检查服务器连接后重试',
  );

  if (!response.ok) {
    const message = await readErrorMessage(response, `保存 FCM 推送订阅失败: ${response.status}`);
    throw new Error(message);
  }

  return buildFcmEndpoint(token);
}

async function subscribePushInternal() {
  if (isNativePlatform()) {
    await getApiBaseAndHeaders();
    if (isAndroidNative() && !__ANDROID_FCM_CONFIGURED__) {
      throw new Error('此安装包未配置 Firebase 推送');
    }
    const permission = await checkNotificationPermissionState();
    if (permission !== 'granted') {
      throw new Error('请先授予通知权限');
    }

    // 每次需要重新订阅时都向 FCM 原生层申请最新令牌，确保 setAutoInitEnabled(true) 且不复用失效缓存
    const token = await registerNativeFcmToken();
    return registerFcmTokenWithServer(token);
  }

  if (Notification.permission !== 'granted') {
    throw new Error('请先授予通知权限');
  }

  const registration = await getReadyPushRegistration();
  const { baseUrl, deviceId, headers } = await getApiBaseAndHeaders();

  const publicKeyResponse = await withTimeout(
    fetch(`${baseUrl}/public-key`),
    PUSH_STEP_TIMEOUT_MS,
    '获取推送公钥超时，请检查服务器连接后重试',
  );
  if (!publicKeyResponse.ok) {
    const message = await readErrorMessage(publicKeyResponse, `获取推送公钥失败: ${publicKeyResponse.status}`);
    throw new Error(message);
  }

  const publicKeyPayload = await publicKeyResponse.json() as { publicKey?: string; enabled?: boolean };
  if (!publicKeyPayload.publicKey || publicKeyPayload.enabled === false) {
    throw new Error('服务器未返回推送公钥');
  }

  const expectedApplicationServerKey = base64UrlToUint8Array(publicKeyPayload.publicKey);

  const existing = await withTimeout(
    registration.pushManager.getSubscription(),
    PUSH_STEP_TIMEOUT_MS,
    '读取当前推送订阅超时，请关闭 PWA 后重新打开再试',
  );
  const existingApplicationServerKey = toUint8Array(existing?.options.applicationServerKey ?? null);

  if (existing && !uint8ArrayEquals(existingApplicationServerKey, expectedApplicationServerKey)) {
    await withTimeout(
      existing.unsubscribe(),
      PUSH_STEP_TIMEOUT_MS,
      '清理旧推送订阅超时，请稍后重试',
    );
  }

  const currentSubscription = await withTimeout(
    registration.pushManager.getSubscription(),
    PUSH_STEP_TIMEOUT_MS,
    '再次读取推送订阅超时，请稍后重试',
  );

  const subscription = currentSubscription ?? await withTimeout(
    registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: expectedApplicationServerKey,
    }),
    PUSH_STEP_TIMEOUT_MS,
    '创建推送订阅超时，请确认当前已通过 Safari 安装为主屏 PWA 后重试',
  );

  const payload = subscription.toJSON();
  if (!payload.endpoint || !payload.keys?.auth || !payload.keys.p256dh) {
    throw new Error('浏览器返回的推送订阅数据不完整');
  }

  const response = await withTimeout(
    fetch(`${baseUrl}/subscribe`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        deviceId,
        subscription: payload,
      }),
    }),
    PUSH_STEP_TIMEOUT_MS,
    '保存推送订阅超时，请检查服务器连接后重试',
  );

  if (!response.ok) {
    const message = await readErrorMessage(response, `保存推送订阅失败: ${response.status}`);
    throw new Error(message);
  }

  return payload.endpoint;
}

export function subscribePush() {
  return enqueuePushOperation(() => subscribePushInternal());
}

async function unsubscribePushInternal() {
  if (isNativePlatform()) {
    const token = readCachedFcmToken();
    if (!token) {
      return false;
    }

    try {
      const { baseUrl, deviceId, headers } = await getApiBaseAndHeaders();
      const response = await fetch(`${baseUrl}/fcm/unregister`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          deviceId,
          token,
        }),
      });

      if (!response.ok) {
        console.warn(`服务器取消 FCM 推送订阅失败: ${response.status}`);
      }
    } catch (error) {
      console.warn('服务器取消 FCM 推送订阅请求失败:', error);
    }

    writeCachedFcmToken(null);
    await PushNotifications.unregister().catch(() => undefined);
    return true;
  }

  if (!isPushSupported()) {
    return false;
  }

  // 无已有 registration 时直接返回 false，不为了取消订阅而去注册新的 Service Worker
  const registration = await navigator.serviceWorker.getRegistration(getServiceWorkerUrl())
    ?? await navigator.serviceWorker.getRegistration();
  if (!registration) {
    return false;
  }

  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    return false;
  }

  try {
    const { baseUrl, deviceId, headers } = await getApiBaseAndHeaders();
    const response = await fetch(`${baseUrl}/unsubscribe`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        deviceId,
        endpoint: subscription.endpoint,
      }),
    });

    if (!response.ok) {
      console.warn(`服务器取消推送订阅失败: ${response.status}`);
    }
  } catch (error) {
    console.warn('服务器取消推送订阅请求失败:', error);
  }
  await subscription.unsubscribe();
  return true;
}

export function unsubscribePush() {
  return enqueuePushOperation(() => unsubscribePushInternal());
}

export async function getPushSubscriptionStatus() {
  if (isNativePlatform()) {
    const token = readCachedFcmToken();
    return {
      supported: true,
      subscribed: Boolean(token),
      endpoint: token ? buildFcmEndpoint(token) : null,
    };
  }

  if (!isPushSupported()) {
    return {
      supported: false,
      subscribed: false,
    };
  }

  const registration = await navigator.serviceWorker.getRegistration(getServiceWorkerUrl())
    ?? await navigator.serviceWorker.getRegistration()
    ?? await getReadyPushRegistration();
  const subscription = await registration.pushManager.getSubscription();
  return {
    supported: true,
    subscribed: Boolean(subscription),
    endpoint: subscription?.endpoint ?? null,
  };
}

async function ensurePushSubscriptionInternal() {
  if (!isPushSupported()) {
    return {
      supported: false,
      subscribed: false,
    };
  }

  const status = await getPushSubscriptionStatus();
  if (status.subscribed) {
    try {
      const { baseUrl, deviceId, headers } = await getApiBaseAndHeaders();
      const response = await fetch(`${baseUrl}/subscriptions?deviceId=${encodeURIComponent(deviceId)}`, {
        headers: {
          authorization: headers.authorization,
        },
      });

      if (response.ok) {
        const payload = await response.json() as { items?: Array<{ endpoint?: string }> };
        const serverHasSubscription = payload.items?.some((item) => item.endpoint === status.endpoint) ?? false;
        if (serverHasSubscription) {
          return status;
        }
      }
    } catch {
      // ignore and fall through to re-subscribe
    }
  }

  await subscribePushInternal();
  return getPushSubscriptionStatus();
}

export function ensurePushSubscription() {
  return enqueuePushOperation(() => ensurePushSubscriptionInternal());
}

export async function sendTestPush() {
  const { baseUrl, deviceId, headers } = await getApiBaseAndHeaders();
  const response = await withTimeout(
    fetch(`${baseUrl}/test`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        deviceId,
        title: 'TripBox 测试推送',
        body: '如果你看到了这条消息，说明服务端推送已经打通。',
        url: '/settings',
      }),
    }),
    PUSH_STEP_TIMEOUT_MS,
    '发送测试通知超时，请检查服务器推送链路后重试',
  );

  if (!response.ok) {
    const message = await readErrorMessage(response, `发送测试推送失败: ${response.status}`);
    throw new Error(message);
  }

  return response.json() as Promise<{ delivered: number; removed: number; total: number }>;
}

export function initNativePushListeners(onNavigate: (url: string) => void): () => void {
  if (!isNativePlatform()) {
    return () => {};
  }

  let disposed = false;
  const handles: PluginListenerHandle[] = [];

  void ensureAndroidNotificationChannel();

  void Promise.all([
    PushNotifications.addListener('registration', (token) => {
      const nextToken = token.value?.trim();
      if (!nextToken) {
        return;
      }

      const previousToken = readCachedFcmToken();
      writeCachedFcmToken(nextToken);

      if (previousToken === nextToken) {
        return;
      }

      void readUserSettings()
        .then((settings) => {
          if (!settings.notificationsEnabled) {
            return;
          }
          return registerFcmTokenWithServer(nextToken);
        })
        .catch(() => undefined);
    }),
    PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      const targetUrl = typeof action.notification?.data?.url === 'string'
        ? action.notification.data.url.trim()
        : '';
      if (targetUrl) {
        onNavigate(targetUrl);
      }
    }),
  ])
    .then((createdHandles) => {
      if (disposed) {
        createdHandles.forEach((handle) => {
          void handle.remove().catch(() => undefined);
        });
        return;
      }
      handles.push(...createdHandles);
    })
    .catch((error) => {
      console.warn('初始化原生推送监听失败:', error);
    });

  return () => {
    disposed = true;
    handles.forEach((handle) => {
      void handle.remove().catch(() => undefined);
    });
  };
}
