import db, { type SaleReminderRecord } from '../db/database';
import { readApiErrorMessage, requireApiRequestBase } from './apiRequestBase';

export type SaleReminderItem = SaleReminderRecord;

/** 墓碑保留 30 天后物理清理 */
const TOMBSTONE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export interface SaveSaleReminderInput {
  departureDate: string;
  departureStation: string;
  reminderTime: string;
}

interface ApiContext {
  baseUrl: string;
  deviceId: string;
  headers: Record<string, string>;
}

interface RestoreSaleReminderResult {
  restoredCount: number;
  pendingCount: number;
}

function createReminderId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }

  return `sale-reminder-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function sortSaleReminders(items: SaleReminderItem[]) {
  return [...items].sort((left, right) => {
    const remindAtDiff = Date.parse(left.remindAt) - Date.parse(right.remindAt);
    if (remindAtDiff !== 0) {
      return remindAtDiff;
    }

    return left.createdAt.localeCompare(right.createdAt);
  });
}

function isTombstoned(item: SaleReminderItem) {
  return item.deletedAt != null;
}

function mergeSaleReminders(items: SaleReminderItem[]) {
  const itemMap = new Map<string, SaleReminderItem>();

  // 后写覆盖先写：调用方需将远端（服务器）数据放在数组末尾，保证同 id 时远端优先本地陈旧副本
  for (const item of items) {
    if (isTombstoned(item)) {
      continue;
    }

    itemMap.set(item.id, item);
  }

  return sortSaleReminders([...itemMap.values()]);
}

async function readErrorMessage(response: Response, fallbackMessage: string) {
  return readApiErrorMessage(response, fallbackMessage);
}

async function getApiContext(): Promise<ApiContext> {
  const { baseUrl, deviceId, headers } = await requireApiRequestBase('/api/v1/sale-reminders', {
    missingConfigMessage: '请先配置同步服务器和认证 Token',
    requireDeviceId: true,
  });

  return {
    baseUrl,
    deviceId,
    headers,
  };
}

async function pruneExpiredLocalSaleReminders(referenceIso = new Date().toISOString()) {
  const expiredIds = await db.saleReminders
    .where('remindAt')
    .belowOrEqual(referenceIso)
    .primaryKeys();

  if (expiredIds.length > 0) {
    await db.saleReminders.bulkDelete(expiredIds as string[]);
  }

  // 物理清理超过保留期的墓碑
  const referenceMs = Date.parse(referenceIso);
  const staleTombstoneIds = (await db.saleReminders.toArray())
    .filter((item) => {
      if (item.deletedAt == null) {
        return false;
      }

      const deletedMs = Date.parse(item.deletedAt);
      return !Number.isFinite(deletedMs) || referenceMs - deletedMs >= TOMBSTONE_RETENTION_MS;
    })
    .map((item) => item.id);

  if (staleTombstoneIds.length > 0) {
    await db.saleReminders.bulkDelete(staleTombstoneIds);
  }
}

async function getLocalTombstonedIds() {
  const items = await db.saleReminders.toArray();
  return new Set(items.filter(isTombstoned).map((item) => item.id));
}

async function listLocalSaleReminders() {
  await pruneExpiredLocalSaleReminders();
  const items = await db.saleReminders.toArray();
  return sortSaleReminders(items.filter((item) => !isTombstoned(item)));
}

async function upsertLocalSaleReminder(item: SaleReminderItem) {
  await db.saleReminders.put({ ...item, deletedAt: null });
}

async function upsertLocalSaleReminders(items: SaleReminderItem[], preloadedTombstones?: Set<string>) {
  if (items.length === 0) {
    return;
  }

  // 有本地墓碑的记录不回写，避免服务器仍返回的陈旧数据"复活"已删除的提醒
  const tombstonedIds = preloadedTombstones ?? await getLocalTombstonedIds();
  const writable = items
    .filter((item) => !tombstonedIds.has(item.id))
    .map((item) => ({ ...item, deletedAt: null }));

  if (writable.length > 0) {
    await db.saleReminders.bulkPut(writable);
  }
}

async function fetchRemoteSaleReminders(context: ApiContext) {
  const response = await fetch(context.baseUrl, {
    headers: context.headers,
  });

  if (!response.ok) {
    const message = await readErrorMessage(response, `加载抢票提醒失败: ${response.status}`);
    throw new Error(message);
  }

  const payload = await response.json() as { items?: SaleReminderItem[] };
  return payload.items ?? [];
}

async function createSaleReminderOnServer(
  context: ApiContext,
  input: SaveSaleReminderInput,
  id?: string,
) {
  const response = await fetch(context.baseUrl, {
    method: 'POST',
    headers: context.headers,
    body: JSON.stringify({
      id,
      deviceId: context.deviceId,
      ...input,
    }),
  });

  if (!response.ok) {
    const message = await readErrorMessage(response, `创建抢票提醒失败: ${response.status}`);
    throw new Error(message);
  }

  return response.json() as Promise<SaleReminderItem>;
}

async function restoreMissingSaleReminders(
  context: ApiContext,
  remoteItems: SaleReminderItem[],
  localItems?: SaleReminderItem[],
): Promise<{ restoredItems: SaleReminderItem[]; pendingItems: SaleReminderItem[] }> {
  const nextLocalItems = localItems ?? await listLocalSaleReminders();
  const remoteIdSet = new Set(remoteItems.map((item) => item.id));
  // 跳过有墓碑的本地记录，避免已删除的提醒被重新创建到服务器
  const missingItems = nextLocalItems.filter(
    (item) => !isTombstoned(item) && !remoteIdSet.has(item.id),
  );

  if (missingItems.length === 0) {
    return {
      restoredItems: [],
      pendingItems: [],
    };
  }

  const restoredItems: SaleReminderItem[] = [];
  const pendingItems: SaleReminderItem[] = [];

  for (const item of missingItems) {
    try {
      const restoredItem = await createSaleReminderOnServer(
        context,
        {
          departureDate: item.departureDate,
          departureStation: item.departureStation,
          reminderTime: item.reminderTime,
        },
        item.id,
      );
      restoredItems.push(restoredItem);
    } catch (error) {
      pendingItems.push(item);
      console.error('抢票提醒本地副本恢复失败，稍后重试:', item.id, error);
    }
  }

  await upsertLocalSaleReminders(restoredItems);

  return {
    restoredItems,
    pendingItems,
  };
}

export async function restoreSaleRemindersFromBackup(): Promise<RestoreSaleReminderResult> {
  const context = await getApiContext();
  await pruneExpiredLocalSaleReminders();

  const remoteItems = await fetchRemoteSaleReminders(context);
  await upsertLocalSaleReminders(remoteItems);

  const localItems = await listLocalSaleReminders();
  const { restoredItems, pendingItems } = await restoreMissingSaleReminders(context, remoteItems, localItems);

  return {
    restoredCount: restoredItems.length,
    pendingCount: pendingItems.length,
  };
}

export async function listSaleReminders() {
  const context = await getApiContext();
  const localItems = await listLocalSaleReminders();
  let remoteItems: SaleReminderItem[];

  try {
    remoteItems = await fetchRemoteSaleReminders(context);
  } catch (error) {
    if (localItems.length > 0) {
      console.warn('抢票提醒接口暂不可用，已回退到本地副本:', error);
      return localItems;
    }

    throw error;
  }

  const tombstonedIds = await getLocalTombstonedIds();
  await upsertLocalSaleReminders(remoteItems, tombstonedIds);
  const visibleRemoteItems = remoteItems.filter((item) => !tombstonedIds.has(item.id));
  const { restoredItems, pendingItems } = await restoreMissingSaleReminders(context, visibleRemoteItems, localItems);

  // 远端（服务器）数据放在末尾，同 id 时优先于本地陈旧副本
  return mergeSaleReminders([
    ...localItems,
    ...pendingItems,
    ...visibleRemoteItems,
    ...restoredItems,
  ]);
}

export async function createSaleReminder(input: SaveSaleReminderInput) {
  const context = await getApiContext();
  const item = await createSaleReminderOnServer(context, input, createReminderId());
  await upsertLocalSaleReminder(item);
  return item;
}

export async function updateSaleReminder(id: string, input: SaveSaleReminderInput) {
  const context = await getApiContext();
  const response = await fetch(`${context.baseUrl}/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: context.headers,
    body: JSON.stringify({
      deviceId: context.deviceId,
      ...input,
    }),
  });

  if (response.status === 404) {
    const restoredItem = await createSaleReminderOnServer(context, input, id);
    await upsertLocalSaleReminder(restoredItem);
    return restoredItem;
  }

  if (!response.ok) {
    const message = await readErrorMessage(response, `更新抢票提醒失败: ${response.status}`);
    throw new Error(message);
  }

  const item = await response.json() as SaleReminderItem;
  await upsertLocalSaleReminder(item);
  return item;
}

export async function deleteSaleReminder(id: string) {
  const context = await getApiContext();
  const response = await fetch(`${context.baseUrl}/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: context.headers,
  });

  if (!response.ok && response.status !== 404) {
    const message = await readErrorMessage(response, `删除抢票提醒失败: ${response.status}`);
    throw new Error(message);
  }

  // 服务器删除成功后本地不物理删除，改打墓碑标记，防止自动恢复逻辑把删除的提醒"复活"
  const existing = await db.saleReminders.get(id);
  const timestamp = new Date().toISOString();
  if (existing) {
    await db.saleReminders.put({
      ...existing,
      deletedAt: timestamp,
      updatedAt: timestamp,
    });
  }
}
