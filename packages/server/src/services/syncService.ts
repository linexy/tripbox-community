import {
  getTrainCategory,
  parseFlightTicket,
  parseTrainTicket,
  type SyncChange,
  type SyncConflict,
  type SyncPullRequest,
  type SyncPullResponse,
  type SyncPushPayload,
  type SyncPushResponse,
} from '@tripbox/shared';
import {
  getDatabase,
  runInTransaction,
  syncRecordTables,
  type SyncRecordRow,
  type SyncRecordTable,
} from '../db/sqlite.js';
import { HttpError, isValidationError } from '../errors.js';

type StoredRecord = Record<string, unknown>;

interface PersistedRecordInput {
  table: SyncRecordTable;
  id: string;
  dataJson: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  syncVersion: number;
  deviceId: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNonEmptyString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function readString(value: unknown) {
  return typeof value === 'string' ? value : null;
}

function pad2(value: number) {
  return String(value).padStart(2, '0');
}

function normalizeLegacyDateTime(value: unknown, nullable = false) {
  if (typeof value !== 'string') {
    return nullable ? null : '';
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return nullable ? null : '';
  }

  const normalizedIso = trimmed.replace(' ', 'T');
  if (
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(normalizedIso)
  ) {
    return normalizedIso;
  }

  const legacyMatch = trimmed.match(
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  );

  if (!legacyMatch) {
    return trimmed;
  }

  const [, year, month, day, hour = '0', minute = '0', second = '0'] = legacyMatch;
  return `${year}-${pad2(Number(month))}-${pad2(Number(day))}T${pad2(Number(hour))}:${pad2(Number(minute))}:${pad2(Number(second))}+08:00`;
}

function readNullableString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : null;
}

function readStringArray(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : [];
}

function readNullableNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readNumber(value: unknown, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function ensureTable(table: string): SyncRecordTable {
  if ((syncRecordTables as readonly string[]).includes(table)) {
    return table as SyncRecordTable;
  }

  throw new Error(`不支持的数据表: ${table}`);
}

function parseStoredJson(row: SyncRecordRow) {
  return JSON.parse(row.data_json) as StoredRecord;
}

function buildChange(table: SyncRecordTable, row: SyncRecordRow): SyncChange {
  return {
    table,
    id: row.id,
    data: parseStoredJson(row),
    syncVersion: row.sync_version,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function compareUpdatedAt(left: string, right: string) {
  const leftTime = Date.parse(left);
  const rightTime = Date.parse(right);
  return leftTime - rightTime;
}

function normalizeRecord(change: SyncChange, payloadDeviceId: string): StoredRecord {
  const baseData = isRecord(change.data) ? change.data : {};
  const createdAt = readNonEmptyString(baseData.createdAt) ?? change.updatedAt;
  const deviceId = readNonEmptyString(baseData.deviceId) ?? payloadDeviceId;

  if (change.table === 'train_tickets') {
    return parseTrainTicket({
      type: 'train',
      id: change.id,
      trainNumber: readNonEmptyString(baseData.trainNumber) ?? '',
      trainCategory: readNonEmptyString(baseData.trainCategory) ?? getTrainCategory(readString(baseData.trainNumber) ?? ''),
      trainType: readNullableString(baseData.trainType),
      departureStation: readNonEmptyString(baseData.departureStation) ?? '',
      arrivalStation: readNonEmptyString(baseData.arrivalStation) ?? '',
      departureStationCode: readNullableString(baseData.departureStationCode),
      arrivalStationCode: readNullableString(baseData.arrivalStationCode),
      departureTime: normalizeLegacyDateTime(baseData.departureTime, true),
      arrivalTime: normalizeLegacyDateTime(baseData.arrivalTime, true),
      durationMinutes: readNullableNumber(baseData.durationMinutes),
      distance: readNullableNumber(baseData.distance),
      seatType: readNonEmptyString(baseData.seatType) ?? '其他',
      coachNumber: readNullableString(baseData.coachNumber),
      seatNumber: readNullableString(baseData.seatNumber),
      ticketPrice: readNullableNumber(baseData.ticketPrice),
      orderNumber: readNullableString(baseData.orderNumber),
      checkingPort: readNullableString(baseData.checkingPort),
      source: readNonEmptyString(baseData.source) ?? 'manual',
      notes: readNullableString(baseData.notes),
      tags: readStringArray(baseData.tags),
      syncVersion: change.syncVersion,
      updatedAt: change.updatedAt,
      deletedAt: change.deletedAt,
      createdAt,
      deviceId,
    }) as StoredRecord;
  }

  if (change.table === 'flight_tickets') {
    return parseFlightTicket({
      type: 'flight',
      id: change.id,
      flightNumber: readNonEmptyString(baseData.flightNumber) ?? '',
      airline: readNonEmptyString(baseData.airline) ?? '',
      airlineIata: readNullableString(baseData.airlineIata),
      departureAirport: readNonEmptyString(baseData.departureAirport) ?? '',
      arrivalAirport: readNonEmptyString(baseData.arrivalAirport) ?? '',
      departureAirportIata: readNullableString(baseData.departureAirportIata),
      arrivalAirportIata: readNullableString(baseData.arrivalAirportIata),
      departureCity: readNonEmptyString(baseData.departureCity) ?? '',
      arrivalCity: readNonEmptyString(baseData.arrivalCity) ?? '',
      departureTime: normalizeLegacyDateTime(baseData.departureTime),
      arrivalTime: normalizeLegacyDateTime(baseData.arrivalTime),
      durationMinutes: readNumber(baseData.durationMinutes),
      distance: readNullableNumber(baseData.distance),
      cabinClass: readNonEmptyString(baseData.cabinClass) ?? '经济舱',
      seatNumber: readNullableString(baseData.seatNumber),
      flightType: readNullableString(baseData.flightType),
      tailNumber: readNullableString(baseData.tailNumber),
      flightAge: readNullableNumber(baseData.flightAge),
      departureTerminal: readNullableString(baseData.departureTerminal),
      arrivalTerminal: readNullableString(baseData.arrivalTerminal),
      ticketPrice: readNullableNumber(baseData.ticketPrice),
      bookingReference: readNullableString(baseData.bookingReference),
      source: readNonEmptyString(baseData.source) ?? 'manual',
      notes: readNullableString(baseData.notes),
      tags: readStringArray(baseData.tags),
      syncVersion: change.syncVersion,
      updatedAt: change.updatedAt,
      deletedAt: change.deletedAt,
      createdAt,
      deviceId,
    }) as StoredRecord;
  }

  return {
    ...baseData,
    id: change.id,
    createdAt,
    updatedAt: change.updatedAt,
    deletedAt: change.deletedAt,
    syncVersion: change.syncVersion,
    deviceId,
  };
}

function toPersistedRecord(
  table: SyncRecordTable,
  record: StoredRecord,
  change: SyncChange,
  serverSyncVersion: number,
): PersistedRecordInput {
  const normalizedRecord: StoredRecord = {
    ...record,
    syncVersion: serverSyncVersion,
    updatedAt: change.updatedAt,
    deletedAt: change.deletedAt,
  };

  return {
    table,
    id: change.id,
    dataJson: JSON.stringify(normalizedRecord),
    createdAt: readNonEmptyString(normalizedRecord.createdAt) ?? change.updatedAt,
    updatedAt: change.updatedAt,
    deletedAt: change.deletedAt,
    syncVersion: serverSyncVersion,
    deviceId: readNonEmptyString(normalizedRecord.deviceId) ?? '',
  };
}

function getCurrentSyncVersion() {
  const db = getDatabase();
  const row = db.prepare(
    "SELECT value FROM sync_state WHERE key = 'current_sync_version'",
  ).get() as { value: string } | undefined;

  return row ? Number(row.value) || 0 : 0;
}

function setCurrentSyncVersion(version: number) {
  const db = getDatabase();
  db.prepare(`
    INSERT INTO sync_state (key, value, updated_at)
    VALUES ('current_sync_version', ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = excluded.updated_at
  `).run(String(version), new Date().toISOString());
}

// 供 ticketsService 等复用，避免重复实现同一份 sync_state 读写逻辑。
export const readCurrentSyncVersion = getCurrentSyncVersion;
export const writeCurrentSyncVersion = setCurrentSyncVersion;

function getRecord(table: SyncRecordTable, id: string) {
  const db = getDatabase();
  return db.prepare(`
    SELECT id, data_json, created_at, updated_at, deleted_at, sync_version, device_id
    FROM ${table}
    WHERE id = ?
  `).get(id) as unknown as SyncRecordRow | undefined;
}

function upsertRecord(input: PersistedRecordInput) {
  const db = getDatabase();
  db.prepare(`
    INSERT INTO ${input.table} (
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
    input.id,
    input.dataJson,
    input.createdAt,
    input.updatedAt,
    input.deletedAt,
    input.syncVersion,
    input.deviceId,
  );
}

// 每表单次 pull 的最大返回条数，防止一次性拉取过多数据。
const PULL_PAGE_LIMIT = 500;

function listChangesSince(table: SyncRecordTable, lastSyncVersion: number) {
  const db = getDatabase();
  return db.prepare(`
    SELECT id, data_json, created_at, updated_at, deleted_at, sync_version, device_id
    FROM ${table}
    WHERE sync_version > ?
    ORDER BY sync_version ASC, updated_at ASC, id ASC
    LIMIT ?
  `).all(lastSyncVersion, PULL_PAGE_LIMIT) as unknown as SyncRecordRow[];
}

function createConflict(table: SyncRecordTable, clientChange: SyncChange, serverRow: SyncRecordRow): SyncConflict {
  return {
    id: clientChange.id,
    table,
    clientVersion: clientChange,
    serverVersion: buildChange(table, serverRow),
    resolution: 'server_wins',
  };
}

function push(payload: SyncPushPayload): SyncPushResponse {
  const accepted: string[] = [];
  const conflicts: SyncConflict[] = [];

  const serverVersion = runInTransaction(() => {
    let currentSyncVersion = getCurrentSyncVersion();

    for (const change of payload.changes) {
      const table = ensureTable(change.table);
      const currentRow = getRecord(table, change.id);

      // trips 表：updatedAt 必须是可解析日期，否则拒绝该记录并计入 conflicts。
      if (table === 'trips' && Number.isNaN(Date.parse(change.updatedAt))) {
        conflicts.push({
          id: change.id,
          table,
          clientVersion: change,
          serverVersion: currentRow ? buildChange(table, currentRow) : change,
          resolution: 'server_wins',
        });
        continue;
      }

      let normalizedRecord: StoredRecord;
      try {
        normalizedRecord = normalizeRecord(change, payload.deviceId);
      } catch (error) {
        if (isValidationError(error)) {
          const firstIssue = error.issues[0] as { path?: Array<string | number>; message?: string } | undefined;
          const issuePath = firstIssue?.path?.length ? ` ${firstIssue.path.join('.')}` : '';
          const issueMessage = firstIssue?.message ? `: ${firstIssue.message}` : '';
          throw new HttpError(
            400,
            `同步数据校验失败 (${table}/${change.id})${issuePath}${issueMessage}`,
            error.issues,
          );
        }

        if (error instanceof Error) {
          throw new HttpError(400, `同步数据校验失败 (${table}/${change.id}): ${error.message}`);
        }

        throw new HttpError(400, `同步数据校验失败 (${table}/${change.id})`);
      }

      if (currentRow) {
        const updatedAtDiff = compareUpdatedAt(change.updatedAt, currentRow.updated_at);
        // 时间比较结果为 NaN（任一侧时间无法解析）时按冲突处理，拒绝覆盖而非静默接受。
        if (Number.isNaN(updatedAtDiff) || updatedAtDiff < 0) {
          conflicts.push(createConflict(table, change, currentRow));
          continue;
        }
      }

      currentSyncVersion += 1;
      const nextRecord = toPersistedRecord(table, normalizedRecord, change, currentSyncVersion);
      upsertRecord(nextRecord);
      accepted.push(change.id);
    }

    setCurrentSyncVersion(currentSyncVersion);
    return currentSyncVersion;
  });

  return {
    accepted,
    conflicts,
    serverVersion,
  };
}

function pull(request: SyncPullRequest): SyncPullResponse {
  const perTable = syncRecordTables.map((table) => ({
    table,
    rows: listChangesSince(table, request.lastSyncVersion),
  }));

  // 任一表取满 LIMIT 即认为还有更多数据。
  const fullTables = perTable.filter(({ rows }) => rows.length >= PULL_PAGE_LIMIT);
  const hasMore = fullTables.length > 0;

  let changes = perTable
    .flatMap(({ table, rows }) => rows.map((row) => buildChange(table, row)))
    .sort((left, right) => {
      if (left.syncVersion !== right.syncVersion) {
        return left.syncVersion - right.syncVersion;
      }

      const updatedAtDiff = compareUpdatedAt(left.updatedAt, right.updatedAt);
      if (updatedAtDiff !== 0 && !Number.isNaN(updatedAtDiff)) {
        return updatedAtDiff;
      }

      if (left.table !== right.table) {
        return left.table.localeCompare(right.table);
      }

      return left.id.localeCompare(right.id);
    });

  let currentSyncVersion = getCurrentSyncVersion();

  if (hasMore) {
    // 本页游标取"各取满页的表已返回的最大 sync_version"的最小值，
    // 并丢弃超过该边界的记录：否则未取满的表可能包含边界之后的版本，
    // 客户端以返回值作为下一页游标继续拉时会漏掉取满表边界内未返回的数据。
    const pageBoundary = Math.min(
      ...fullTables.map(({ rows }) => rows[rows.length - 1].sync_version),
    );
    changes = changes.filter((change) => change.syncVersion <= pageBoundary);
    // hasMore=true 时 currentSyncVersion 返回本页最大 syncVersion（页边界），
    // 客户端用它作为 lastSyncVersion 继续拉取下一页。
    currentSyncVersion = pageBoundary;
  }

  return {
    changes,
    currentSyncVersion,
    hasMore,
  };
}

export const syncService = {
  push,
  pull,
};
