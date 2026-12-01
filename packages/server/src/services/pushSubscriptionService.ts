import { getDatabase, runInTransaction } from '../db/sqlite.js';
import { clearSubscriptionFailureCount } from './pushDeliveryService.js';

export type PushChannel = 'webpush' | 'fcm';
export type PushPlatform = 'android' | 'ios';

export interface FcmSubscriptionData {
  channel: 'fcm';
  token: string;
  platform: PushPlatform;
}

export interface PushSubscriptionRecord {
  endpoint: string;
  deviceId: string;
  channel: PushChannel;
  subscription: PushSubscriptionJSON | null;
  fcmToken: string | null;
  platform: PushPlatform | null;
  createdAt: string;
  updatedAt: string;
}

export function buildFcmEndpoint(token: string) {
  return `fcm://${token.trim()}`;
}

function nowIso() {
  return new Date().toISOString();
}

function mapRow(row: {
  endpoint: string;
  device_id: string;
  subscription_json: string;
  created_at: string;
  updated_at: string;
}): PushSubscriptionRecord {
  const parsed = JSON.parse(row.subscription_json) as PushSubscriptionJSON | FcmSubscriptionData;

  if (
    typeof parsed === 'object'
    && parsed !== null
    && 'channel' in parsed
    && parsed.channel === 'fcm'
    && typeof parsed.token === 'string'
  ) {
    return {
      endpoint: row.endpoint,
      deviceId: row.device_id,
      channel: 'fcm',
      subscription: null,
      fcmToken: parsed.token,
      platform: parsed.platform === 'ios' ? 'ios' : 'android',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    } satisfies PushSubscriptionRecord;
  }

  return {
    endpoint: row.endpoint,
    deviceId: row.device_id,
    channel: 'webpush',
    subscription: parsed as PushSubscriptionJSON,
    fcmToken: null,
    platform: null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  } satisfies PushSubscriptionRecord;
}

function listByDeviceId(deviceId: string) {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT endpoint, device_id, subscription_json, created_at, updated_at
    FROM push_subscriptions
    WHERE device_id = ?
    ORDER BY updated_at DESC, endpoint DESC
  `).all(deviceId) as Array<{
    endpoint: string;
    device_id: string;
    subscription_json: string;
    created_at: string;
    updated_at: string;
  }>;

  return rows.map(mapRow);
}

function listAll() {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT endpoint, device_id, subscription_json, created_at, updated_at
    FROM push_subscriptions
    ORDER BY updated_at DESC, endpoint DESC
  `).all() as Array<{
    endpoint: string;
    device_id: string;
    subscription_json: string;
    created_at: string;
    updated_at: string;
  }>;

  return rows.map(mapRow);
}

function upsert(deviceId: string, subscription: PushSubscriptionJSON) {
  const endpoint = subscription.endpoint?.trim();
  if (!endpoint) {
    throw new Error('订阅 endpoint 不能为空');
  }

  return runInTransaction(() => {
    const db = getDatabase();
    const timestamp = nowIso();
    db.prepare(`
      INSERT INTO push_subscriptions (
        endpoint,
        device_id,
        subscription_json,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET
        device_id = excluded.device_id,
        subscription_json = excluded.subscription_json,
        updated_at = excluded.updated_at
    `).run(
      endpoint,
      deviceId,
      JSON.stringify(subscription),
      timestamp,
      timestamp,
    );

    return {
      endpoint,
      deviceId,
      channel: 'webpush',
      subscription,
      fcmToken: null,
      platform: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    } satisfies PushSubscriptionRecord;
  });
}

function upsertFcm(deviceId: string, token: string, platform: PushPlatform = 'android') {
  const normalizedToken = token.trim();
  if (!normalizedToken) {
    throw new Error('FCM token 不能为空');
  }

  const endpoint = buildFcmEndpoint(normalizedToken);
  const fcmData: FcmSubscriptionData = {
    channel: 'fcm',
    token: normalizedToken,
    platform,
  };

  return runInTransaction(() => {
    const db = getDatabase();
    const timestamp = nowIso();
    db.prepare(`
      INSERT INTO push_subscriptions (
        endpoint,
        device_id,
        subscription_json,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET
        device_id = excluded.device_id,
        subscription_json = excluded.subscription_json,
        updated_at = excluded.updated_at
    `).run(
      endpoint,
      deviceId,
      JSON.stringify(fcmData),
      timestamp,
      timestamp,
    );

    return {
      endpoint,
      deviceId,
      channel: 'fcm',
      subscription: null,
      fcmToken: normalizedToken,
      platform,
      createdAt: timestamp,
      updatedAt: timestamp,
    } satisfies PushSubscriptionRecord;
  });
}

function remove(endpoint: string, deviceId?: string) {
  const db = getDatabase();

  if (deviceId) {
    db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND device_id = ?').run(endpoint, deviceId);
  } else {
    db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
  }

  clearSubscriptionFailureCount(endpoint);
}

function removeFcm(token: string, deviceId?: string) {
  remove(buildFcmEndpoint(token), deviceId);
}

export const pushSubscriptionService = {
  listByDeviceId,
  listAll,
  upsert,
  upsertFcm,
  remove,
  removeFcm,
};
