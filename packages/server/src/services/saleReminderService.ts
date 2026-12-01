import { randomUUID } from 'node:crypto';
import { HttpError } from '../errors.js';
import { getDatabase, runInTransaction } from '../db/sqlite.js';
import { clearSaleReminderRetryState } from './saleReminderSchedulerService.js';

const ADVANCE_SALE_OFFSET_DAYS = 14;

export interface SaleReminderRecord {
  id: string;
  deviceId: string;
  departureDate: string;
  departureStation: string;
  saleDate: string;
  reminderTime: string;
  remindAt: string;
  notifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SaveSaleReminderInput {
  id?: string;
  deviceId: string;
  departureDate: string;
  departureStation: string;
  reminderTime: string;
}

interface SaleReminderRow {
  id: string;
  device_id: string;
  departure_date: string;
  departure_station: string;
  sale_date: string;
  reminder_time: string;
  remind_at: string;
  notified_at: string | null;
  created_at: string;
  updated_at: string;
}

function nowIso() {
  return new Date().toISOString();
}

function pad(value: number) {
  return String(value).padStart(2, '0');
}

function parseDateKey(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) {
    throw new HttpError(400, 'departureDate 格式无效，应为 yyyy-mm-dd');
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcDate = new Date(Date.UTC(year, month - 1, day));

  if (
    utcDate.getUTCFullYear() !== year
    || utcDate.getUTCMonth() !== month - 1
    || utcDate.getUTCDate() !== day
  ) {
    throw new HttpError(400, 'departureDate 不是有效日期');
  }

  return utcDate;
}

function formatDateKey(date: Date) {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function calculateSaleDate(departureDate: string) {
  const utcDate = parseDateKey(departureDate);
  utcDate.setUTCDate(utcDate.getUTCDate() - ADVANCE_SALE_OFFSET_DAYS);
  return formatDateKey(utcDate);
}

function normalizeReminderTime(value: string) {
  const normalized = value.trim();
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(normalized);
  if (!match) {
    throw new HttpError(400, 'reminderTime 格式无效，应为 HH:mm');
  }

  return normalized;
}

function buildRemindAt(saleDate: string, reminderTime: string) {
  const remindAt = new Date(`${saleDate}T${reminderTime}:00+08:00`);
  if (Number.isNaN(remindAt.getTime())) {
    throw new HttpError(400, 'reminderTime 不是有效时间');
  }

  return remindAt.toISOString();
}

function normalizeStation(value: string) {
  const normalized = value.trim();
  if (!normalized) {
    throw new HttpError(400, 'departureStation 不能为空');
  }

  return normalized;
}

function mapRow(row: SaleReminderRow): SaleReminderRecord {
  return {
    id: row.id,
    deviceId: row.device_id,
    departureDate: row.departure_date,
    departureStation: row.departure_station,
    saleDate: row.sale_date,
    reminderTime: row.reminder_time,
    remindAt: row.remind_at,
    notifiedAt: row.notified_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function listPending() {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT
      id,
      device_id,
      departure_date,
      departure_station,
      sale_date,
      reminder_time,
      remind_at,
      notified_at,
      created_at,
      updated_at
    FROM sale_reminders
    WHERE notified_at IS NULL
      AND remind_at > ?
    ORDER BY remind_at ASC, created_at ASC
  `).all(nowIso()) as unknown as SaleReminderRow[];

  return rows.map(mapRow);
}

function listDue(limit = 100) {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT
      id,
      device_id,
      departure_date,
      departure_station,
      sale_date,
      reminder_time,
      remind_at,
      notified_at,
      created_at,
      updated_at
    FROM sale_reminders
    WHERE notified_at IS NULL
      AND remind_at <= ?
    ORDER BY remind_at ASC, created_at ASC
    LIMIT ?
  `).all(nowIso(), limit) as unknown as SaleReminderRow[];

  return rows.map(mapRow);
}

function create(input: SaveSaleReminderInput) {
  const reminderId = input.id?.trim() || randomUUID();
  const deviceId = input.deviceId.trim();
  if (!deviceId) {
    throw new HttpError(400, 'deviceId 不能为空');
  }

  const departureDate = formatDateKey(parseDateKey(input.departureDate));
  const departureStation = normalizeStation(input.departureStation);
  const reminderTime = normalizeReminderTime(input.reminderTime);
  const saleDate = calculateSaleDate(departureDate);
  const remindAt = buildRemindAt(saleDate, reminderTime);
  const timestamp = nowIso();

  return runInTransaction(() => {
    const db = getDatabase();
    const existing = db.prepare(`
      SELECT
        id,
        device_id,
        departure_date,
        departure_station,
        sale_date,
        reminder_time,
        remind_at,
        notified_at,
        created_at,
        updated_at
      FROM sale_reminders
      WHERE id = ?
    `).get(reminderId) as SaleReminderRow | undefined;

    if (existing) {
      return mapRow(existing);
    }

    db.prepare(`
      INSERT INTO sale_reminders (
        id,
        device_id,
        departure_date,
        departure_station,
        sale_date,
        reminder_time,
        remind_at,
        notified_at,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
    `).run(
      reminderId,
      deviceId,
      departureDate,
      departureStation,
      saleDate,
      reminderTime,
      remindAt,
      timestamp,
      timestamp,
    );

    return {
      id: reminderId,
      deviceId,
      departureDate,
      departureStation,
      saleDate,
      reminderTime,
      remindAt,
      notifiedAt: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    } satisfies SaleReminderRecord;
  });
}

function update(id: string, input: SaveSaleReminderInput) {
  const reminderId = id.trim();
  if (!reminderId) {
    throw new HttpError(400, 'id 不能为空');
  }

  const deviceId = input.deviceId.trim();
  if (!deviceId) {
    throw new HttpError(400, 'deviceId 不能为空');
  }

  const departureDate = formatDateKey(parseDateKey(input.departureDate));
  const departureStation = normalizeStation(input.departureStation);
  const reminderTime = normalizeReminderTime(input.reminderTime);
  const saleDate = calculateSaleDate(departureDate);
  const remindAt = buildRemindAt(saleDate, reminderTime);
  const timestamp = nowIso();

  const updated = runInTransaction(() => {
    const db = getDatabase();
    const existing = db.prepare(`
      SELECT id, created_at
      FROM sale_reminders
      WHERE id = ?
    `).get(reminderId) as { id: string; created_at: string } | undefined;

    if (!existing) {
      throw new HttpError(404, '抢票提醒不存在');
    }

    db.prepare(`
      UPDATE sale_reminders
      SET device_id = ?,
          departure_date = ?,
          departure_station = ?,
          sale_date = ?,
          reminder_time = ?,
          remind_at = ?,
          notified_at = NULL,
          updated_at = ?
      WHERE id = ?
    `).run(
      deviceId,
      departureDate,
      departureStation,
      saleDate,
      reminderTime,
      remindAt,
      timestamp,
      reminderId,
    );

    return {
      id: reminderId,
      deviceId,
      departureDate,
      departureStation,
      saleDate,
      reminderTime,
      remindAt,
      notifiedAt: null,
      createdAt: existing.created_at,
      updatedAt: timestamp,
    } satisfies SaleReminderRecord;
  });

  clearSaleReminderRetryState(reminderId);
  return updated;
}

function remove(id: string) {
  const reminderId = id.trim();
  if (!reminderId) {
    throw new HttpError(400, 'id 不能为空');
  }

  const db = getDatabase();
  const result = db.prepare(`
    DELETE FROM sale_reminders
    WHERE id = ?
  `).run(reminderId);

  if (result.changes === 0) {
    throw new HttpError(404, '抢票提醒不存在');
  }

  clearSaleReminderRetryState(reminderId);
}

function markNotified(id: string) {
  const reminderId = id.trim();
  if (!reminderId) {
    return;
  }

  const db = getDatabase();
  const timestamp = nowIso();
  db.prepare(`
    UPDATE sale_reminders
    SET notified_at = ?,
        updated_at = ?
    WHERE id = ?
  `).run(timestamp, timestamp, reminderId);
}

export const saleReminderService = {
  listPending,
  listDue,
  create,
  update,
  remove,
  markNotified,
};
