import type { Import12306OrderItem } from '@tripbox/shared';
export type { Import12306OrderItem } from '@tripbox/shared';
import { isAndroidNative } from '../utils/platform';
import { getLocalRailConfig, localServices, railRequestFor, readLocalOrders } from './localServices';
import { readUserSettings } from '../db/repositories/settingsRepo';
import type { TrainSeatType, TrainTicket } from '@tripbox/shared';
import { getTrainCategory, parseTrainTicket, sendRailSms, verifyRailSms } from '@tripbox/shared';
import db from '../db/database';
import { generateId, getDeviceId, nowISO } from '../db/helpers';
import { readApiErrorMessage, requireApiRequestBase } from './apiRequestBase';
import { fetchTrainRouteDistance, saveTrainRouteDistance } from './routeDistanceService';

function normalizeStationName(value: string | null | undefined) {
  return (value ?? '').replace(/\s+/g, '').replace(/站$/u, '').trim();
}

function buildDistanceKey(from: string | null | undefined, to: string | null | undefined) {
  const normalized = [normalizeStationName(from), normalizeStationName(to)]
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right, 'zh-CN'));

  return normalized.length === 2 ? `${normalized[0]}|${normalized[1]}` : null;
}

function buildKnownDistanceMap(tickets: TrainTicket[]) {
  const knownDistances = new Map<string, number>();

  for (const ticket of tickets) {
    if (ticket.deletedAt !== null || ticket.distance == null) {
      continue;
    }

    const distanceKey = buildDistanceKey(ticket.departureStation, ticket.arrivalStation);
    if (!distanceKey || knownDistances.has(distanceKey)) {
      continue;
    }

    knownDistances.set(distanceKey, ticket.distance);
  }

  return knownDistances;
}

function inferDistanceFromLocalHistory(
  from: string | null | undefined,
  to: string | null | undefined,
  knownDistances: Map<string, number>,
) {
  const distanceKey = buildDistanceKey(from, to);
  if (!distanceKey) {
    return null;
  }

  return knownDistances.get(distanceKey) ?? null;
}

async function inferDistance(
  from: string | null | undefined,
  to: string | null | undefined,
  knownDistances: Map<string, number>,
  remoteDistanceCache: Map<string, Promise<number | null>>,
) {
  const distanceKey = buildDistanceKey(from, to);
  if (!distanceKey) {
    return null;
  }

  const localDistance = inferDistanceFromLocalHistory(from, to, knownDistances);
  if (localDistance != null) {
    return localDistance;
  }

  const cachedRemote = remoteDistanceCache.get(distanceKey);
  if (cachedRemote) {
    return cachedRemote;
  }

  const request = fetchTrainRouteDistance(from ?? '', to ?? '').then((distance) => {
    if (distance != null) {
      knownDistances.set(distanceKey, distance);
    }
    return distance;
  });

  remoteDistanceCache.set(distanceKey, request);
  return request;
}

interface Import12306OrdersResponse {
  total: number;
  pageCount: number;
  items: Import12306OrderItem[];
  login?: {
    username: string;
    message: string;
  };
  session?: Rail12306SessionStatus;
}

export interface Request12306SmsCodeResult {
  sessionId: string;
  message: string;
  accountLabel: string;
}

export interface Rail12306SessionStatus {
  id: string;
  username: string | null;
  authenticated: boolean;

}

export interface Import12306Result {
  total: number;
  fetched: number;
  created: number;
  updated: number;
  skipped: number;
  pageCount: number;
  items: Import12306OrderItem[];
  username?: string;
  session?: Rail12306SessionStatus;
}

function normalizeSeatType(seatTypeName: string): TrainSeatType {
  const name = seatTypeName.trim();
  return name || '其他';
}

function shouldReplaceSeatType(value: string | null) {
  const normalized = value?.trim();
  return !normalized || normalized === 'other' || normalized === '其他';
}

function normalizeOrderNumber(value: string | null | undefined) {
  return value?.trim() ?? '';
}

/**
 * 构建乘客过滤器：设置了 import12306PassengerName 则按其过滤，未设置则不过滤（导入全部乘客）
 */
function createPassengerFilter(targetPassengerName: string | undefined) {
  const normalized = targetPassengerName?.trim();
  if (!normalized) {
    return () => true;
  }

  return (item: Import12306OrderItem) => (item.passengerName?.trim() ?? '') === normalized;
}

function isRefundedStatus(status: string) {
  return status.includes('已退票');
}

function isRescheduledStatus(status: string) {
  return status.includes('已改签') || status.includes('改签票');
}

function getStatusPriority(status: string) {
  if (status.includes('改签票')) {
    return 3;
  }

  if (status.includes('已改签')) {
    return 0;
  }

  if (isRefundedStatus(status)) {
    return -1;
  }

  return 2;
}

function pickLatestOrderItem(items: Import12306OrderItem[]) {
  return [...items].sort((a, b) => {
    const priorityDiff = getStatusPriority(b.status) - getStatusPriority(a.status);
    if (priorityDiff !== 0) {
      return priorityDiff;
    }

    const aTime = Date.parse(a.departureTime ?? a.orderDate ?? '');
    const bTime = Date.parse(b.departureTime ?? b.orderDate ?? '');
    return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
  })[0];
}

function buildImportedTrainTicket(item: Import12306OrderItem, deviceId: string, distance: number | null) {
  const timestamp = nowISO();
  return parseTrainTicket({
    id: generateId(),
    type: 'train',
    trainNumber: item.trainNumber.trim().toUpperCase(),
    trainCategory: getTrainCategory(item.trainNumber.trim().toUpperCase()),
    trainType: null,
    departureStation: item.departureStation.trim(),
    arrivalStation: item.arrivalStation.trim(),
    departureStationCode: null,
    arrivalStationCode: null,
    departureTime: item.departureTime,
    arrivalTime: item.arrivalTime,
    durationMinutes: item.durationMinutes,
    distance,
    seatType: normalizeSeatType(item.seatTypeName),
    coachNumber: item.coachNumber,
    seatNumber: item.seatNumber,
    ticketPrice: item.ticketPrice,
    orderNumber: item.orderNumber,
    checkingPort: null,
    source: '12306_sync',
    notes: item.status ? `12306 订单状态：${item.status}` : null,
    tags: ['12306'],
    createdAt: item.orderDate ?? timestamp,
    updatedAt: timestamp,
    deletedAt: null,
    syncVersion: 0,
    deviceId,
  });
}

function mergeNotes(existing: TrainTicket, item: Import12306OrderItem) {
  const statusNote = item.status ? `12306 订单状态：${item.status}` : null;
  const currentNotes = existing.notes?.trim() ?? '';

  if (!statusNote) {
    return currentNotes || null;
  }

  if (!currentNotes) {
    return statusNote;
  }

  const cleaned = currentNotes
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('12306 订单状态：'));

  return [...cleaned, statusNote].join('\n');
}

function buildUpdatedTicket(existing: TrainTicket, item: Import12306OrderItem, distance: number | null) {
  return parseTrainTicket({
    ...existing,
    departureTime: existing.departureTime ?? item.departureTime,
    arrivalTime: existing.arrivalTime ?? item.arrivalTime,
    durationMinutes: existing.durationMinutes ?? item.durationMinutes,
    distance: existing.distance ?? distance,
    seatType: shouldReplaceSeatType(existing.seatType) ? normalizeSeatType(item.seatTypeName) : existing.seatType,
    coachNumber: existing.coachNumber ?? item.coachNumber,
    seatNumber: existing.seatNumber ?? item.seatNumber,
    ticketPrice: item.ticketPrice ?? existing.ticketPrice,
    orderNumber: existing.orderNumber ?? item.orderNumber,
    source: existing.source,
    notes: mergeNotes(existing, item),
    updatedAt: nowISO(),
  });
}

function buildRescheduledTicket(existing: TrainTicket, item: Import12306OrderItem, distance: number | null) {
  const sameRoute =
    buildDistanceKey(existing.departureStation, existing.arrivalStation)
    === buildDistanceKey(item.departureStation, item.arrivalStation);

  return parseTrainTicket({
    ...existing,
    trainNumber: item.trainNumber.trim().toUpperCase(),
    trainCategory: getTrainCategory(item.trainNumber.trim().toUpperCase()),
    departureStation: item.departureStation.trim(),
    arrivalStation: item.arrivalStation.trim(),
    departureTime: item.departureTime,
    arrivalTime: item.arrivalTime,
    durationMinutes: item.durationMinutes,
    distance: sameRoute ? (existing.distance ?? distance) : distance,
    seatType: normalizeSeatType(item.seatTypeName),
    coachNumber: item.coachNumber,
    seatNumber: item.seatNumber,
    ticketPrice: item.ticketPrice,
    orderNumber: item.orderNumber,
    source: existing.source,
    notes: mergeNotes(existing, item),
    updatedAt: nowISO(),
  });
}

async function get12306ApiBaseAndHeaders() {
  return requireApiRequestBase('/api/v1/import/12306', {
    missingConfigMessage: isAndroidNative() ? '请先填写本机 12306 账号，或配置同步服务器和认证 Token' : undefined,
  });
}

export async function request12306SmsCode() {
  const local = await getLocalRailConfig();
  if (local) {
    const session = await localServices.startRailSession();
    const result = await sendRailSms(railRequestFor(session.id), local.username, local.identity);
    return { ...result, sessionId: session.id };
  }
  const { baseUrl, headers } = await get12306ApiBaseAndHeaders();
  const response = await fetch(`${baseUrl}/sms-code`, {
    method: 'POST',
    headers,
  });

  if (!response.ok) {
    const message = await readApiErrorMessage(response, `发送 12306 短信验证码失败: ${response.status}`);
    throw new Error(message);
  }

  return response.json() as Promise<Request12306SmsCodeResult>;
}

export async function get12306SessionStatus(sessionId: string) {
  if (sessionId.startsWith('android-')) return localServices.railStatus({ id: sessionId });
  const { baseUrl, headers } = await get12306ApiBaseAndHeaders();
  const response = await fetch(`${baseUrl}/session/${encodeURIComponent(sessionId)}`, {
    method: 'GET',
    headers: {
      authorization: headers.authorization,
    },
  });

  if (!response.ok) {
    const message = await readApiErrorMessage(response, `获取 12306 会话状态失败: ${response.status}`);
    throw new Error(message);
  }

  return response.json() as Promise<Rail12306SessionStatus>;
}

export async function fetch12306RecentOrders(sessionId: string): Promise<Import12306OrdersResponse> {
  if (sessionId.startsWith('android-')) return readLocalOrders(sessionId);
  const { baseUrl, headers } = await get12306ApiBaseAndHeaders();
  const response = await fetch(`${baseUrl}/orders?sessionId=${encodeURIComponent(sessionId)}`, {
    method: 'GET',
    headers: {
      authorization: headers.authorization,
    },
  });

  if (!response.ok) {
    const message = await readApiErrorMessage(response, `获取 12306 近 30 天订单失败: ${response.status}`);
    throw new Error(message);
  }

  return response.json() as Promise<Import12306OrdersResponse>;
}

async function getOrdersForImport(sessionId: string, smsCode?: string): Promise<Import12306OrdersResponse> {
  if (sessionId.startsWith('android-')) {
    const local = await getLocalRailConfig();
    if (!local) throw new Error('请先保存本机 12306 账号');
    const login = smsCode
      ? await verifyRailSms(railRequestFor(sessionId), local.username, local.password, smsCode.trim())
      : undefined;
    const orders = await readLocalOrders(sessionId);
    return { ...orders, login, session: await localServices.railStatus({ id: sessionId }) };
  }
  const { baseUrl, headers } = await get12306ApiBaseAndHeaders();

  const response = await fetch(`${baseUrl}/orders`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      sessionId,
      smsCode: smsCode?.trim() || undefined,
    }),
  });

  if (!response.ok) {
    const message = await readApiErrorMessage(response, `12306 同步失败: ${response.status}`);
    throw new Error(message);
  }

  return response.json();
}

export async function sync12306OrdersWithSmsCode(sessionId: string, smsCode?: string): Promise<Import12306Result> {
  const payload = await getOrdersForImport(sessionId, smsCode);
  const settings = await readUserSettings();
  const deviceId = getDeviceId();
  const localImport = sessionId.startsWith('android-');
  const matchesPassenger = createPassengerFilter(settings.import12306PassengerName);
  const filteredItems = payload.items.filter((item) => matchesPassenger(item) && normalizeOrderNumber(item.orderNumber));
  const existingTickets = await db.trainTickets.filter((ticket) => ticket.deletedAt === null).toArray();
  const existingByOrderNumber = new Map(
    existingTickets
      .filter((ticket) => normalizeOrderNumber(ticket.orderNumber))
      .map((ticket) => [normalizeOrderNumber(ticket.orderNumber), ticket]),
  );
  const knownDistances = buildKnownDistanceMap(existingTickets);
  const remoteDistanceCache = new Map<string, Promise<number | null>>();

  let created = 0;
  let updated = 0;
  let skipped = 0;
  const routeDistancesToSave = new Map<string, { from: string; to: string; distanceKm: number }>();

  const itemsByOrderNumber = new Map<string, Import12306OrderItem[]>();
  for (const item of filteredItems) {
    const orderNumber = normalizeOrderNumber(item.orderNumber);
    const bucket = itemsByOrderNumber.get(orderNumber) ?? [];
    bucket.push(item);
    itemsByOrderNumber.set(orderNumber, bucket);
  }

  const inferredDistanceByOrderNumber = new Map<string, number | null>();
  await Promise.all(
    [...itemsByOrderNumber.entries()].map(async ([orderNumber, items]) => {
      if (items.some((item) => isRefundedStatus(item.status))) {
        return;
      }

      const activeItems = items.filter((item) => !isRefundedStatus(item.status));
      if (activeItems.length === 0) {
        return;
      }

      const latestItem = pickLatestOrderItem(activeItems);
      const { departureStation, arrivalStation } = latestItem;
      const inferredDistance = localImport
        ? inferDistanceFromLocalHistory(departureStation, arrivalStation, knownDistances)
        : await inferDistance(departureStation, arrivalStation, knownDistances, remoteDistanceCache);
      inferredDistanceByOrderNumber.set(orderNumber, inferredDistance);
    }),
  );

  await db.transaction('rw', db.trainTickets, async () => {
    for (const [orderNumber, items] of itemsByOrderNumber.entries()) {
      const existing = existingByOrderNumber.get(orderNumber);
      const refundedItem = items.find((item) => isRefundedStatus(item.status));
      if (refundedItem) {
        if (!existing) {
          skipped += 1;
          continue;
        }

        await db.trainTickets.update(existing.id, {
          deletedAt: nowISO(),
          updatedAt: nowISO(),
        });
        existingByOrderNumber.delete(orderNumber);
        updated += 1;
        continue;
      }

      const activeItems = items.filter((item) => !isRefundedStatus(item.status));
      if (activeItems.length === 0) {
        skipped += 1;
        continue;
      }

      const latestItem = pickLatestOrderItem(activeItems);
      const inferredDistance = inferredDistanceByOrderNumber.get(orderNumber) ?? null;

      if (!existing) {
        if (isRefundedStatus(latestItem.status)) {
          skipped += 1;
          continue;
        }

        const createdTicket = buildImportedTrainTicket(latestItem, deviceId, inferredDistance);
        await db.trainTickets.put(createdTicket);
        if (!localImport && createdTicket.distance != null) {
          const distanceKey = buildDistanceKey(createdTicket.departureStation, createdTicket.arrivalStation);
          if (distanceKey) {
            routeDistancesToSave.set(distanceKey, {
              from: createdTicket.departureStation,
              to: createdTicket.arrivalStation,
              distanceKm: createdTicket.distance,
            });
          }
        }
        existingByOrderNumber.set(orderNumber, createdTicket);
        created += 1;
        continue;
      }

      const nextTicket = isRescheduledStatus(latestItem.status)
        ? buildRescheduledTicket(existing, latestItem, inferredDistance)
        : buildUpdatedTicket(existing, latestItem, inferredDistance);

      const changed = JSON.stringify({
        trainNumber: existing.trainNumber,
        departureStation: existing.departureStation,
        arrivalStation: existing.arrivalStation,
        departureTime: existing.departureTime,
        arrivalTime: existing.arrivalTime,
        durationMinutes: existing.durationMinutes,
        distance: existing.distance,
        trainType: existing.trainType,
        seatType: existing.seatType,
        coachNumber: existing.coachNumber,
        seatNumber: existing.seatNumber,
        ticketPrice: existing.ticketPrice,
        orderNumber: existing.orderNumber,
        notes: existing.notes,
        deletedAt: existing.deletedAt,
      }) !== JSON.stringify({
        trainNumber: nextTicket.trainNumber,
        departureStation: nextTicket.departureStation,
        arrivalStation: nextTicket.arrivalStation,
        departureTime: nextTicket.departureTime,
        arrivalTime: nextTicket.arrivalTime,
        durationMinutes: nextTicket.durationMinutes,
        distance: nextTicket.distance,
        trainType: nextTicket.trainType,
        seatType: nextTicket.seatType,
        coachNumber: nextTicket.coachNumber,
        seatNumber: nextTicket.seatNumber,
        ticketPrice: nextTicket.ticketPrice,
        orderNumber: nextTicket.orderNumber,
        notes: nextTicket.notes,
        deletedAt: nextTicket.deletedAt,
      });

      if (!changed) {
        skipped += 1;
        continue;
      }

      await db.trainTickets.put(nextTicket);
      if (!localImport && nextTicket.distance != null) {
        const distanceKey = buildDistanceKey(nextTicket.departureStation, nextTicket.arrivalStation);
        if (distanceKey) {
          routeDistancesToSave.set(distanceKey, {
            from: nextTicket.departureStation,
            to: nextTicket.arrivalStation,
            distanceKm: nextTicket.distance,
          });
        }
      }
      existingByOrderNumber.set(orderNumber, nextTicket);
      updated += 1;
    }
  });

  void Promise.allSettled(
    [...routeDistancesToSave.values()].map((item) => saveTrainRouteDistance(item.from, item.to, item.distanceKm)),
  );

  return {
    total: payload.total,
    fetched: payload.items.length,
    created,
    updated,
    skipped,
    pageCount: payload.pageCount,
    items: filteredItems,
    username: payload.login?.username,
    session: payload.session,
  };
}
