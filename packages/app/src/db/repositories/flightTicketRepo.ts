import db from '../database';
import { generateId, getDeviceId, nowISO } from '../helpers';
import type { FlightTicket } from '@tripbox/shared';
import { parseFlightTicket, parseFlightTicketInput, parseFlightTicketUpdate } from '@tripbox/shared';

/** 创建飞机票所需的输入字段 */
export type FlightTicketInput = Omit<
  FlightTicket,
  'id' | 'type' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'syncVersion' | 'deviceId'
>;

/** 更新飞机票的部分字段 */
export type FlightTicketUpdate = Partial<FlightTicketInput>;

/** 添加飞机票 */
export async function addFlightTicket(input: FlightTicketInput): Promise<string> {
  const parsedInput = parseFlightTicketInput(input);
  const now = nowISO();
  const ticket = parseFlightTicket({
    ...parsedInput,
    id: generateId(),
    type: 'flight',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncVersion: 0,
    deviceId: getDeviceId(),
  });
  await db.flightTickets.add(ticket);
  return ticket.id;
}

/** 更新飞机票 */
export async function updateFlightTicket(id: string, updates: FlightTicketUpdate): Promise<void> {
  const current = await db.flightTickets.get(id);
  if (!current) {
    throw new Error('未找到要更新的飞机票');
  }

  const parsedUpdates = parseFlightTicketUpdate(updates);
  const nextTicket = parseFlightTicket({
    ...current,
    ...parsedUpdates,
    updatedAt: nowISO(),
  });

  await db.flightTickets.put(nextTicket);
}

/** 软删除飞机票 */
export async function deleteFlightTicket(id: string): Promise<void> {
  await db.flightTickets.update(id, {
    deletedAt: nowISO(),
    updatedAt: nowISO(),
  });
}
