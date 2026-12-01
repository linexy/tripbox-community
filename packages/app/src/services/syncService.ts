import {
  parseFlightTicket,
  parseSyncPullResponse,
  parseSyncPushResponse,
  parseTrainTicket,
  type FlightTicket,
  type SyncChange,
  type SyncMetaRecord,
  type TrainTicket,
} from '@tripbox/shared';
import db from '../db/database';
import { getDeviceId, nowISO } from '../db/helpers';
import { readUserSettings } from '../db/repositories/settingsRepo';
import { readApiErrorPayload, requireApiRequestBase } from './apiRequestBase';
import { restoreSaleRemindersFromBackup } from './saleReminderService';

const SYNC_META_ID = 'primary';
const AUTO_SYNC_RETRY_DELAYS = [15_000, 30_000, 60_000, 120_000] as const;
const VISIBILITY_SYNC_THROTTLE_MS = 60_000;

export interface SyncSummary {
  pushed: number;
  pulled: number;
  conflicts: number;
  serverVersion: number;
}

type SyncTrigger = 'manual' | 'startup' | 'online' | 'visible' | 'retry';

export interface SyncRuntimeState {
  phase: 'idle' | 'syncing' | 'success' | 'error' | 'offline';
  isOnline: boolean;
  activeTrigger: SyncTrigger | null;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastError: string | null;
  lastSummary: SyncSummary | null;
  retryCount: number;
  nextRetryAt: string | null;
}

const listeners = new Set<(state: SyncRuntimeState) => void>();

let runtimeState: SyncRuntimeState = {
  phase: 'idle',
  isOnline: isNavigatorOnline(),
  activeTrigger: null,
  lastAttemptAt: null,
  lastSuccessAt: null,
  lastErrorAt: null,
  lastError: null,
  lastSummary: null,
  retryCount: 0,
  nextRetryAt: null,
};

let inFlightSync: Promise<SyncSummary> | null = null;
let retryTimer: number | null = null;
let lifecycleInitialized = false;
let removeOnlineListener: (() => void) | null = null;
let removeOfflineListener: (() => void) | null = null;
let removeVisibilityListener: (() => void) | null = null;

function isNavigatorOnline() {
  if (typeof navigator === 'undefined') {
    return true;
  }

  return navigator.onLine;
}

function emitRuntimeState() {
  for (const listener of listeners) {
    listener(runtimeState);
  }
}

function updateRuntimeState(patch: Partial<SyncRuntimeState>) {
  runtimeState = {
    ...runtimeState,
    ...patch,
  };
  emitRuntimeState();
}

function clearRetryTimer() {
  if (retryTimer !== null) {
    window.clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function isAutomaticTrigger(trigger: SyncTrigger) {
  return trigger !== 'manual';
}

async function canAutoSync() {
  const settings = await readUserSettings();
  return Boolean(
    settings.autoSyncEnabled &&
    settings.serverUrl?.trim() &&
    settings.authToken?.trim(),
  );
}

function runAutoSync(trigger: SyncTrigger) {
  runSync(trigger).catch((error: unknown) => {
    console.warn(`自动同步(${trigger})失败:`, error);
  });
}

function scheduleRetry(nextTrigger: SyncTrigger) {
  clearRetryTimer();
  const retryCount = runtimeState.retryCount + 1;
  const delay = AUTO_SYNC_RETRY_DELAYS[Math.min(retryCount - 1, AUTO_SYNC_RETRY_DELAYS.length - 1)];
  const nextRetryAt = new Date(Date.now() + delay).toISOString();

  updateRuntimeState({
    retryCount,
    nextRetryAt,
  });

  retryTimer = window.setTimeout(() => {
    retryTimer = null;
    runAutoSync(nextTrigger);
  }, delay);
}

function shouldSyncOnVisible() {
  if (document.visibilityState !== 'visible') {
    return false;
  }

  if (!runtimeState.lastAttemptAt) {
    return true;
  }

  return Date.now() - Date.parse(runtimeState.lastAttemptAt) >= VISIBILITY_SYNC_THROTTLE_MS;
}

async function readErrorMessage(response: Response, fallbackMessage: string) {
  const payload = await readApiErrorPayload<{
    message?: string;
    issues?: Array<{ path?: Array<string | number>; message?: string }>;
    details?: Array<{ path?: Array<string | number>; message?: string }> | unknown;
  }>(response);

  const issues = Array.isArray(payload?.issues)
    ? payload.issues
    : Array.isArray(payload?.details)
      ? payload.details as Array<{ path?: Array<string | number>; message?: string }>
      : undefined;

  const issue = issues?.[0];
  if (issue?.message) {
    const path = issue.path && issue.path.length > 0 ? ` (${issue.path.join('.')})` : '';
    return `${payload?.message ?? fallbackMessage}${path}: ${issue.message}`;
  }

  if (payload?.message) {
    return payload.message;
  }

  return fallbackMessage;
}

async function getSyncMeta(serverUrl: string): Promise<SyncMetaRecord> {
  const existing = await db.syncMeta.get(SYNC_META_ID);
  if (existing?.serverUrl === serverUrl) {
    return existing;
  }

  const initialMeta: SyncMetaRecord = {
    id: SYNC_META_ID,
    lastSyncVersion: 0,
    lastSyncTime: new Date(0).toISOString(),
    serverUrl,
  };
  await db.syncMeta.put(initialMeta);
  return initialMeta;
}

function createHeaders(token: string, deviceId: string) {
  return {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    'x-device-id': deviceId,
  };
}

function shouldPushRecord(
  record: TrainTicket | FlightTicket,
  lastSyncTime: string,
  lastSyncVersion: number,
) {
  if (record.syncVersion === 0) {
    return true;
  }

  const updatedAtMs = Date.parse(record.updatedAt);
  const lastSyncTimeMs = Date.parse(lastSyncTime);
  if (Number.isFinite(updatedAtMs) && Number.isFinite(lastSyncTimeMs) && updatedAtMs > lastSyncTimeMs) {
    return true;
  }

  return record.syncVersion > lastSyncVersion;
}

function toSyncChange(table: 'train_tickets' | 'flight_tickets', record: TrainTicket | FlightTicket): SyncChange {
  return {
    table,
    id: record.id,
    data: record as unknown as Record<string, unknown>,
    syncVersion: record.syncVersion,
    updatedAt: record.updatedAt,
    deletedAt: record.deletedAt,
  };
}

async function collectLocalChanges(lastSyncTime: string, lastSyncVersion: number) {
  const [trainTickets, flightTickets] = await Promise.all([
    db.trainTickets.toArray(),
    db.flightTickets.toArray(),
  ]);

  const changes: SyncChange[] = [];

  for (const ticket of trainTickets) {
    if (shouldPushRecord(ticket, lastSyncTime, lastSyncVersion)) {
      changes.push(toSyncChange('train_tickets', ticket));
    }
  }

  for (const ticket of flightTickets) {
    if (shouldPushRecord(ticket, lastSyncTime, lastSyncVersion)) {
      changes.push(toSyncChange('flight_tickets', ticket));
    }
  }

  changes.sort((left, right) => {
    const timeDiff = Date.parse(left.updatedAt) - Date.parse(right.updatedAt);
    if (timeDiff !== 0) return timeDiff;
    return left.id.localeCompare(right.id);
  });

  return changes;
}

function materializeTrainTicket(change: SyncChange) {
  return parseTrainTicket({
    ...(change.data as Record<string, unknown>),
    id: change.id,
    type: 'train',
    syncVersion: change.syncVersion,
    updatedAt: change.updatedAt,
    deletedAt: change.deletedAt,
  });
}

function materializeFlightTicket(change: SyncChange) {
  return parseFlightTicket({
    ...(change.data as Record<string, unknown>),
    id: change.id,
    type: 'flight',
    syncVersion: change.syncVersion,
    updatedAt: change.updatedAt,
    deletedAt: change.deletedAt,
  });
}

function isLocalRecordNewer(
  local: { updatedAt: string } | undefined,
  remoteUpdatedAt: string,
) {
  if (!local) {
    return false;
  }

  const localMs = Date.parse(local.updatedAt);
  const remoteMs = Date.parse(remoteUpdatedAt);
  if (!Number.isFinite(localMs) || !Number.isFinite(remoteMs)) {
    return false;
  }

  return localMs > remoteMs;
}

async function applyRemoteChanges(changes: SyncChange[]) {
  let applied = 0;

  await db.transaction('rw', db.trainTickets, db.flightTickets, async () => {
    for (const change of changes) {
      if (change.table === 'train_tickets') {
        const local = await db.trainTickets.get(change.id);
        if (isLocalRecordNewer(local, change.updatedAt)) {
          continue;
        }

        await db.trainTickets.put(materializeTrainTicket(change));
        applied += 1;
        continue;
      }

      if (change.table === 'flight_tickets') {
        const local = await db.flightTickets.get(change.id);
        if (isLocalRecordNewer(local, change.updatedAt)) {
          continue;
        }

        await db.flightTickets.put(materializeFlightTicket(change));
        applied += 1;
      }
    }
  });

  return applied;
}

async function executeSync(): Promise<SyncSummary> {
  const { serverUrl, authToken, deviceId: configuredDeviceId } = await requireApiRequestBase('', {
    missingServerMessage: '请先配置同步服务器地址',
    missingTokenMessage: '请先配置同步认证 Token',
  });
  const deviceId = configuredDeviceId || getDeviceId();
  const normalizedUrl = serverUrl;
  const syncMeta = await getSyncMeta(normalizedUrl);
  // 在收集本地变更之前记录时间戳，避免同步期间产生的修改被 lastSyncTime 窗口漏掉
  const syncStartedAt = nowISO();
  const changes = await collectLocalChanges(syncMeta.lastSyncTime, syncMeta.lastSyncVersion);
  const headers = createHeaders(authToken, deviceId);

  const pushResponse = await fetch(`${normalizedUrl}/api/v1/sync/push`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      deviceId,
      lastSyncVersion: syncMeta.lastSyncVersion,
      changes,
    }),
  });

  if (!pushResponse.ok) {
    const message = await readErrorMessage(pushResponse, `推送同步失败: ${pushResponse.status}`);
    throw new Error(message);
  }

  const pushedPayload = parseSyncPushResponse(await pushResponse.json());

  // 分页 pull：apply 本页后若 hasMore 为 true，用返回的 currentSyncVersion 继续拉取
  let pullCursor = syncMeta.lastSyncVersion;
  let currentSyncVersion = syncMeta.lastSyncVersion;
  let pulled = 0;
  let hasMore = true;

  while (hasMore) {
    const pullResponse = await fetch(`${normalizedUrl}/api/v1/sync/pull`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        deviceId,
        lastSyncVersion: pullCursor,
      }),
    });

    if (!pullResponse.ok) {
      const message = await readErrorMessage(pullResponse, `拉取同步失败: ${pullResponse.status}`);
      throw new Error(message);
    }

    const pulledPayload = parseSyncPullResponse(await pullResponse.json());
    pulled += await applyRemoteChanges(pulledPayload.changes);
    currentSyncVersion = pulledPayload.currentSyncVersion;
    hasMore = pulledPayload.hasMore;

    if (hasMore) {
      if (pulledPayload.currentSyncVersion <= pullCursor) {
        // 服务器游标未推进，避免死循环
        break;
      }
      pullCursor = pulledPayload.currentSyncVersion;
    }
  }

  await db.syncMeta.put({
    id: SYNC_META_ID,
    lastSyncVersion: currentSyncVersion,
    lastSyncTime: syncStartedAt,
    serverUrl: normalizedUrl,
  });

  return {
    pushed: pushedPayload.accepted.length,
    pulled,
    conflicts: pushedPayload.conflicts.length,
    serverVersion: currentSyncVersion,
  };
}

export async function runSync(trigger: SyncTrigger = 'manual'): Promise<SyncSummary> {
  const isOnline = isNavigatorOnline();
  updateRuntimeState({ isOnline });

  if (!isOnline) {
    updateRuntimeState({
      phase: 'offline',
      activeTrigger: trigger,
      lastAttemptAt: nowISO(),
      lastError: '当前处于离线状态，暂时无法同步',
      lastErrorAt: nowISO(),
    });

    if (isAutomaticTrigger(trigger) && await canAutoSync()) {
      scheduleRetry('retry');
    }

    throw new Error('当前处于离线状态，暂时无法同步');
  }

  if (inFlightSync) {
    return inFlightSync;
  }

  clearRetryTimer();
  updateRuntimeState({
    phase: 'syncing',
    activeTrigger: trigger,
    lastAttemptAt: nowISO(),
    lastError: null,
    nextRetryAt: null,
  });

  inFlightSync = executeSync()
    .then((summary) => {
      void restoreSaleRemindersFromBackup().catch((error) => {
        console.error('自动恢复抢票提醒失败:', error);
      });

      updateRuntimeState({
        phase: 'success',
        activeTrigger: trigger,
        lastSuccessAt: nowISO(),
        lastSummary: summary,
        lastError: null,
        lastErrorAt: null,
        retryCount: 0,
        nextRetryAt: null,
      });
      return summary;
    })
    .catch(async (error: unknown) => {
      const message = error instanceof Error ? error.message : '同步失败';
      updateRuntimeState({
        phase: 'error',
        activeTrigger: trigger,
        lastError: message,
        lastErrorAt: nowISO(),
      });

      if (isAutomaticTrigger(trigger) && await canAutoSync()) {
        scheduleRetry('retry');
      }

      throw error;
    })
    .finally(() => {
      inFlightSync = null;
    });

  return inFlightSync;
}

export function runManualSync() {
  return runSync('manual');
}

export function subscribeSyncState(listener: (state: SyncRuntimeState) => void) {
  listeners.add(listener);
  listener(runtimeState);

  return () => {
    listeners.delete(listener);
  };
}

export function getSyncState() {
  return runtimeState;
}

export function startSyncLifecycle() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => undefined;
  }

  if (lifecycleInitialized) {
    // 已初始化时返回 no-op 清理函数，避免第二个调用方卸载时拆掉首个调用方的监听
    return () => undefined;
  }

  lifecycleInitialized = true;

  const handleOnline = () => {
    updateRuntimeState({ isOnline: true });
    void canAutoSync().then((enabled) => {
      if (enabled) {
        runAutoSync('online');
      }
    });
  };

  const handleOffline = () => {
    updateRuntimeState({ isOnline: false, phase: 'offline' });
  };

  const handleVisibilityChange = () => {
    if (!shouldSyncOnVisible()) {
      return;
    }

    updateRuntimeState({ isOnline: isNavigatorOnline() });
    void canAutoSync().then((enabled) => {
      if (enabled) {
        runAutoSync('visible');
      }
    });
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  removeOnlineListener = () => {
    window.removeEventListener('online', handleOnline);
  };
  removeOfflineListener = () => {
    window.removeEventListener('offline', handleOffline);
  };
  removeVisibilityListener = () => {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
  };

  updateRuntimeState({ isOnline: isNavigatorOnline() });
  void canAutoSync().then((enabled) => {
    if (enabled && isNavigatorOnline()) {
      runAutoSync('startup');
    }
  });

  return () => {
    stopSyncLifecycle();
  };
}

function stopSyncLifecycle() {
  clearRetryTimer();
  removeOnlineListener?.();
  removeOnlineListener = null;
  removeOfflineListener?.();
  removeOfflineListener = null;
  removeVisibilityListener?.();
  removeVisibilityListener = null;
  lifecycleInitialized = false;
}
