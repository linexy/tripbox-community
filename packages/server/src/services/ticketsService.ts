import { randomUUID } from 'node:crypto';
import {
  getTrainCategory,
  parseFlightTicket,
  parseFlightTicketInput,
  parseFlightTicketUpdate,
  parseTrainTicket,
  parseTrainTicketInput,
  parseTrainTicketUpdate,
  type FlightTicket,
  type TrainTicket,
} from '@tripbox/shared';
import { getDatabase, runInTransaction, type SyncRecordRow } from '../db/sqlite.js';
import { HttpError } from '../errors.js';
import { readCurrentSyncVersion, writeCurrentSyncVersion } from './syncService.js';

type TicketTable = 'train_tickets' | 'flight_tickets';

function nowIso() {
  return new Date().toISOString();
}

function nextSyncVersion() {
  const version = readCurrentSyncVersion() + 1;
  writeCurrentSyncVersion(version);
  return version;
}

function getRow(table: TicketTable, id: string) {
  const db = getDatabase();
  return db.prepare(`
    SELECT id, data_json, created_at, updated_at, deleted_at, sync_version, device_id
    FROM ${table}
    WHERE id = ?
  `).get(id) as SyncRecordRow | undefined;
}

function listRows(table: TicketTable) {
  const db = getDatabase();
  return db.prepare(`
    SELECT id, data_json, created_at, updated_at, deleted_at, sync_version, device_id
    FROM ${table}
    WHERE deleted_at IS NULL
    ORDER BY updated_at DESC, id DESC
  `).all() as unknown as SyncRecordRow[];
}

function putRow(table: TicketTable, row: SyncRecordRow) {
  const db = getDatabase();
  db.prepare(`
    INSERT INTO ${table} (
      id,
      data_json,
      created_at,
      updated_at,
      deleted_at,
      sync_version,
      device_id
    )
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      data_json = excluded.data_json,
      created_at = excluded.created_at,
      updated_at = excluded.updated_at,
      deleted_at = excluded.deleted_at,
      sync_version = excluded.sync_version,
      device_id = excluded.device_id
  `).run(
    row.id,
    row.data_json,
    row.created_at,
    row.updated_at,
    row.deleted_at,
    row.sync_version,
    row.device_id,
  );
}

function toTrainTicket(row: SyncRecordRow) {
  return parseTrainTicket(JSON.parse(row.data_json));
}

function toFlightTicket(row: SyncRecordRow) {
  return parseFlightTicket(JSON.parse(row.data_json));
}

function requireTrainTicket(id: string) {
  const row = getRow('train_tickets', id);
  if (!row || row.deleted_at) {
    throw new HttpError(404, '未找到火车票');
  }
  return row;
}

function requireFlightTicket(id: string) {
  const row = getRow('flight_tickets', id);
  if (!row || row.deleted_at) {
    throw new HttpError(404, '未找到飞机票');
  }
  return row;
}

function createTrainTicket(input: unknown, deviceId: string) {
  return runInTransaction(() => {
    const parsedInput = parseTrainTicketInput(input);
    const timestamp = nowIso();
    const ticket = parseTrainTicket({
      ...parsedInput,
      id: randomUUID(),
      type: 'train',
      trainCategory: getTrainCategory(parsedInput.trainNumber),
      createdAt: timestamp,
      updatedAt: timestamp,
      deletedAt: null,
      syncVersion: nextSyncVersion(),
      deviceId,
    });

    putRow('train_tickets', {
      id: ticket.id,
      data_json: JSON.stringify(ticket),
      created_at: ticket.createdAt,
      updated_at: ticket.updatedAt,
      deleted_at: ticket.deletedAt,
      sync_version: ticket.syncVersion,
      device_id: ticket.deviceId,
    });

    return ticket;
  });
}

function updateTrainTicket(id: string, input: unknown, deviceId: string) {
  return runInTransaction(() => {
    const current = toTrainTicket(requireTrainTicket(id));
    const updates = parseTrainTicketUpdate(input);
    const timestamp = nowIso();
    const trainNumber = updates.trainNumber ?? current.trainNumber;
    const ticket = parseTrainTicket({
      ...current,
      ...updates,
      trainCategory: getTrainCategory(trainNumber),
      updatedAt: timestamp,
      syncVersion: nextSyncVersion(),
      deviceId,
    });

    putRow('train_tickets', {
      id: ticket.id,
      data_json: JSON.stringify(ticket),
      created_at: ticket.createdAt,
      updated_at: ticket.updatedAt,
      deleted_at: ticket.deletedAt,
      sync_version: ticket.syncVersion,
      device_id: ticket.deviceId,
    });

    return ticket;
  });
}

function deleteTrainTicket(id: string, deviceId: string) {
  softDeleteRow('train_tickets', id, deviceId, '未找到火车票');
}

function createFlightTicket(input: unknown, deviceId: string) {
  return runInTransaction(() => {
    const parsedInput = parseFlightTicketInput(input);
    const timestamp = nowIso();
    const ticket = parseFlightTicket({
      ...parsedInput,
      id: randomUUID(),
      type: 'flight',
      createdAt: timestamp,
      updatedAt: timestamp,
      deletedAt: null,
      syncVersion: nextSyncVersion(),
      deviceId,
    });

    putRow('flight_tickets', {
      id: ticket.id,
      data_json: JSON.stringify(ticket),
      created_at: ticket.createdAt,
      updated_at: ticket.updatedAt,
      deleted_at: ticket.deletedAt,
      sync_version: ticket.syncVersion,
      device_id: ticket.deviceId,
    });

    return ticket;
  });
}

function updateFlightTicket(id: string, input: unknown, deviceId: string) {
  return runInTransaction(() => {
    const current = toFlightTicket(requireFlightTicket(id));
    const updates = parseFlightTicketUpdate(input);
    const timestamp = nowIso();
    const ticket = parseFlightTicket({
      ...current,
      ...updates,
      updatedAt: timestamp,
      syncVersion: nextSyncVersion(),
      deviceId,
    });

    putRow('flight_tickets', {
      id: ticket.id,
      data_json: JSON.stringify(ticket),
      created_at: ticket.createdAt,
      updated_at: ticket.updatedAt,
      deleted_at: ticket.deletedAt,
      sync_version: ticket.syncVersion,
      device_id: ticket.deviceId,
    });

    return ticket;
  });
}

function deleteFlightTicket(id: string, deviceId: string) {
  softDeleteRow('flight_tickets', id, deviceId, '未找到飞机票');
}

// 软删除不要求 data_json 通过 schema 校验：直接按 id 更新行级元数据，
// 尽力同步 data_json 内的冗余字段，JSON 解析失败时保留原文并告警。
function softDeleteRow(table: TicketTable, id: string, deviceId: string, notFoundMessage: string) {
  runInTransaction(() => {
    const row = getRow(table, id);
    if (!row || row.deleted_at) {
      throw new HttpError(404, notFoundMessage);
    }

    const timestamp = nowIso();
    const syncVersion = nextSyncVersion();

    let dataJson = row.data_json;
    try {
      const data = JSON.parse(row.data_json) as Record<string, unknown>;
      dataJson = JSON.stringify({
        ...data,
        updatedAt: timestamp,
        deletedAt: timestamp,
        syncVersion,
        deviceId,
      });
    } catch {
      console.warn(`[tickets] 删除时票据数据无法解析，仅更新行级元数据: ${table}/${id}`);
    }

    putRow(table, {
      ...row,
      data_json: dataJson,
      updated_at: timestamp,
      deleted_at: timestamp,
      sync_version: syncVersion,
      device_id: deviceId,
    });
  });
}

// 单行解析失败时跳过并告警，避免个别脏数据导致整表读取 500。
function mapRowsSafely<T>(table: TicketTable, rows: SyncRecordRow[], mapRow: (row: SyncRecordRow) => T) {
  const results: T[] = [];

  for (const row of rows) {
    try {
      results.push(mapRow(row));
    } catch (error) {
      console.warn(`[tickets] 票据数据解析失败，已跳过: ${table}/${row.id}`, error);
    }
  }

  return results;
}

function listTrainTickets() {
  return mapRowsSafely('train_tickets', listRows('train_tickets'), toTrainTicket).sort(sortByDepartureDesc);
}

function listTrainTicketsByDateWindow(startDateKey: string, endDateKey: string) {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT id, data_json, created_at, updated_at, deleted_at, sync_version, device_id
    FROM train_tickets
    WHERE deleted_at IS NULL
      AND (
        substr(json_extract(data_json, '$.departureTime'), 1, 10) BETWEEN ? AND ?
        OR substr(json_extract(data_json, '$.arrivalTime'), 1, 10) BETWEEN ? AND ?
      )
    ORDER BY updated_at DESC, id DESC
  `).all(startDateKey, endDateKey, startDateKey, endDateKey) as unknown as SyncRecordRow[];

  return mapRowsSafely('train_tickets', rows, toTrainTicket).sort(sortByDepartureDesc);
}

function listFlightTickets() {
  return mapRowsSafely('flight_tickets', listRows('flight_tickets'), toFlightTicket).sort(sortByDepartureDesc);
}

function getTrainTicket(id: string) {
  return toTrainTicket(requireTrainTicket(id));
}

function getFlightTicket(id: string) {
  return toFlightTicket(requireFlightTicket(id));
}

function sortByDepartureDesc(left: TrainTicket | FlightTicket, right: TrainTicket | FlightTicket) {
  const leftTime = left.departureTime ? Date.parse(left.departureTime) : Number.NEGATIVE_INFINITY;
  const rightTime = right.departureTime ? Date.parse(right.departureTime) : Number.NEGATIVE_INFINITY;
  if (leftTime === rightTime) {
    return 0;
  }
  return rightTime - leftTime;
}

export const ticketsService = {
  listTrainTickets,
  listTrainTicketsByDateWindow,
  getTrainTicket,
  createTrainTicket,
  updateTrainTicket,
  deleteTrainTicket,
  listFlightTickets,
  getFlightTicket,
  createFlightTicket,
  updateFlightTicket,
  deleteFlightTicket,
};
