import db from '../database';
import { generateId, getDeviceId, nowISO } from '../helpers';
import type { TrainTicket } from '@tripbox/shared';
import { getTrainCategory, parseTrainTicket, parseTrainTicketInput, parseTrainTicketUpdate } from '@tripbox/shared';
import { fetchTrainRouteDistance, saveTrainRouteDistance } from '../../services/routeDistanceService';

function normalizeStationName(value: string | null | undefined) {
  return (value ?? '').replace(/\s+/g, '').replace(/站$/u, '').trim();
}

function buildDistanceKey(from: string | null | undefined, to: string | null | undefined) {
  const normalized = [normalizeStationName(from), normalizeStationName(to)]
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right, 'zh-CN'));

  return normalized.length === 2 ? `${normalized[0]}|${normalized[1]}` : null;
}

async function inferDistanceFromLocalHistory(from: string | null | undefined, to: string | null | undefined) {
  const distanceKey = buildDistanceKey(from, to);
  if (!distanceKey) {
    return null;
  }

  const tickets = await db.trainTickets
    .filter((ticket) => ticket.deletedAt === null && ticket.distance != null)
    .toArray();

  const matched = tickets.find((ticket) =>
    buildDistanceKey(ticket.departureStation, ticket.arrivalStation) === distanceKey,
  );

  return matched?.distance ?? null;
}

async function inferDistance(from: string | null | undefined, to: string | null | undefined) {
  const localDistance = await inferDistanceFromLocalHistory(from, to);
  if (localDistance != null) {
    return localDistance;
  }

  try {
    return await fetchTrainRouteDistance(from ?? '', to ?? '');
  } catch (error) {
    console.warn('查询列车里程失败，已回退为空:', error);
    return null;
  }
}

/** 创建火车票所需的输入字段 (排除自动生成字段) */
export type TrainTicketInput = Omit<
  TrainTicket,
  'id' | 'type' | 'trainCategory' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'syncVersion' | 'deviceId'
>;

/** 更新火车票的部分字段 */
export type TrainTicketUpdate = Partial<TrainTicketInput>;

async function assertUniqueOrderNumber(orderNumber: string | null, excludeId?: string) {
  const normalizedOrderNumber = orderNumber?.trim();
  if (!normalizedOrderNumber) {
    return;
  }

  const existingTickets = await db.trainTickets
    .filter((ticket) => ticket.deletedAt === null)
    .toArray();

  const duplicatedTicket = existingTickets.find((ticket) =>
    ticket.orderNumber?.trim() === normalizedOrderNumber && ticket.id !== excludeId
  );

  if (duplicatedTicket) {
    throw new Error(`订单号 ${normalizedOrderNumber} 已存在，不能重复录入`);
  }
}

/** 添加火车票 */
export async function addTrainTicket(input: TrainTicketInput): Promise<string> {
  const parsedInput = parseTrainTicketInput(input);
  await assertUniqueOrderNumber(parsedInput.orderNumber);
  const inferredDistance = parsedInput.distance ?? await inferDistance(
    parsedInput.departureStation,
    parsedInput.arrivalStation,
  );
  const now = nowISO();
  const ticket = parseTrainTicket({
    ...parsedInput,
    distance: inferredDistance,
    id: generateId(),
    type: 'train',
    trainCategory: getTrainCategory(parsedInput.trainNumber),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncVersion: 0,
    deviceId: getDeviceId(),
  });
  await db.trainTickets.add(ticket);

  if (ticket.distance != null) {
    void saveTrainRouteDistance(ticket.departureStation, ticket.arrivalStation, ticket.distance);
  }

  return ticket.id;
}

/** 更新火车票 */
export async function updateTrainTicket(id: string, updates: TrainTicketUpdate): Promise<void> {
  const current = await db.trainTickets.get(id);
  if (!current) {
    throw new Error('未找到要更新的火车票');
  }

  const parsedUpdates = parseTrainTicketUpdate(updates);
  await assertUniqueOrderNumber(parsedUpdates.orderNumber ?? current.orderNumber, id);
  const mergedTrainNumber = parsedUpdates.trainNumber ?? current.trainNumber;
  const mergedDepartureStation = parsedUpdates.departureStation ?? current.departureStation;
  const mergedArrivalStation = parsedUpdates.arrivalStation ?? current.arrivalStation;
  const stationsChanged =
    buildDistanceKey(mergedDepartureStation, mergedArrivalStation)
    !== buildDistanceKey(current.departureStation, current.arrivalStation);
  const inferredDistance = parsedUpdates.distance !== undefined
    ? parsedUpdates.distance
    : stationsChanged
      ? await inferDistance(mergedDepartureStation, mergedArrivalStation)
      : (current.distance ?? await inferDistance(mergedDepartureStation, mergedArrivalStation));
  const nextTicket = parseTrainTicket({
    ...current,
    ...parsedUpdates,
    distance: inferredDistance,
    trainCategory: getTrainCategory(mergedTrainNumber),
    updatedAt: nowISO(),
  });

  await db.trainTickets.put(nextTicket);

  if (nextTicket.distance != null) {
    void saveTrainRouteDistance(nextTicket.departureStation, nextTicket.arrivalStation, nextTicket.distance);
  }
}

/** 软删除火车票 */
export async function deleteTrainTicket(id: string): Promise<void> {
  await db.trainTickets.update(id, {
    deletedAt: nowISO(),
    updatedAt: nowISO(),
  });
}
