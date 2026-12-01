import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';

export const syncRecordTables = ['train_tickets', 'flight_tickets', 'trips'] as const;
export type SyncRecordTable = (typeof syncRecordTables)[number];
export type SqliteDatabase = DatabaseSync;
type WalCheckpointMode = 'PASSIVE' | 'FULL' | 'RESTART' | 'TRUNCATE';

interface WalCheckpointRow {
  busy?: number;
  log?: number;
  checkpointed?: number;
}

export interface WalCheckpointResult {
  busy: number;
  logFrames: number;
  checkpointedFrames: number;
}

export interface SyncRecordRow {
  id: string;
  data_json: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  sync_version: number;
  device_id: string;
}

const initialSchemaSql = `
CREATE TABLE IF NOT EXISTS train_tickets (
  id TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  sync_version INTEGER NOT NULL,
  device_id TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_train_tickets_sync_version
  ON train_tickets(sync_version, updated_at, id);

CREATE TABLE IF NOT EXISTS flight_tickets (
  id TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  sync_version INTEGER NOT NULL,
  device_id TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_flight_tickets_sync_version
  ON flight_tickets(sync_version, updated_at, id);

CREATE TABLE IF NOT EXISTS trips (
  id TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  sync_version INTEGER NOT NULL,
  device_id TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_trips_sync_version
  ON trips(sync_version, updated_at, id);

CREATE TABLE IF NOT EXISTS sync_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO sync_state (key, value, updated_at)
VALUES ('current_sync_version', '0', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
ON CONFLICT(key) DO NOTHING;
`;

const pushSubscriptionSchemaSql = `
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  subscription_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_device_id
  ON push_subscriptions(device_id, updated_at);
`;

const saleReminderSchemaSql = `
CREATE TABLE IF NOT EXISTS sale_reminders (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  departure_date TEXT NOT NULL,
  departure_station TEXT NOT NULL,
  sale_date TEXT NOT NULL,
  reminder_time TEXT NOT NULL,
  remind_at TEXT NOT NULL,
  notified_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sale_reminders_device_id
  ON sale_reminders(device_id, remind_at);

CREATE INDEX IF NOT EXISTS idx_sale_reminders_due
  ON sale_reminders(notified_at, remind_at);
`;

const ticketNotificationRecordSchemaSql = `
CREATE TABLE IF NOT EXISTS ticket_notification_records (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL,
  ticket_updated_at TEXT NOT NULL,
  device_id TEXT NOT NULL,
  reminder_type TEXT NOT NULL,
  notified_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ticket_notification_records_unique
  ON ticket_notification_records(ticket_id, ticket_updated_at, reminder_type);

CREATE INDEX IF NOT EXISTS idx_ticket_notification_records_device
  ON ticket_notification_records(device_id, notified_at);
`;

const routeDistanceSchemaSql = `
CREATE TABLE IF NOT EXISTS route_distances (
  id TEXT PRIMARY KEY,
  transport_type TEXT NOT NULL,
  station_a TEXT NOT NULL,
  station_b TEXT NOT NULL,
  distance_key TEXT NOT NULL,
  distance_km REAL NOT NULL,
  source TEXT NOT NULL,
  confidence TEXT NOT NULL,
  sample_count INTEGER NOT NULL DEFAULT 1,
  last_seen_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_route_distances_unique
  ON route_distances(transport_type, distance_key);
`;

const stationsSchemaSql = `
CREATE TABLE IF NOT EXISTS train_stations (
  id INTEGER PRIMARY KEY,
  station_name TEXT NOT NULL,
  telegraph_code TEXT NOT NULL,
  spell_code TEXT NOT NULL,
  city TEXT NOT NULL,
  province TEXT NOT NULL DEFAULT '',
  longitude REAL,
  latitude REAL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_train_stations_name
  ON train_stations(station_name);

CREATE TABLE IF NOT EXISTS airports (
  id INTEGER PRIMARY KEY,
  airport_name TEXT NOT NULL,
  airport_code TEXT NOT NULL,
  city TEXT NOT NULL,
  province TEXT NOT NULL DEFAULT '',
  longitude REAL,
  latitude REAL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_airports_code
  ON airports(airport_code);
`;

const tuneNotificationAndReminderIndexesSql = `
CREATE INDEX IF NOT EXISTS idx_ticket_notification_records_notified_at
  ON ticket_notification_records(notified_at);

CREATE INDEX IF NOT EXISTS idx_ticket_notification_records_legacy
  ON ticket_notification_records(ticket_id, reminder_type, notified_at);

DROP INDEX IF EXISTS idx_sale_reminders_device_id;
`;

let database: SqliteDatabase | null = null;
let walCheckpointTimer: ReturnType<typeof setInterval> | null = null;

function resolveDatabasePath(dbPath: string) {
  if (path.isAbsolute(dbPath)) {
    return dbPath;
  }

  return path.resolve(process.cwd(), dbPath);
}

function ensureDatabaseDirectory(filePath: string) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function applyPragmas(db: SqliteDatabase) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
  `);
}

function runMigrations(db: SqliteDatabase) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const migrations = [
    { name: '001_init_sync_schema', sql: initialSchemaSql },
    { name: '002_add_push_subscriptions', sql: pushSubscriptionSchemaSql },
    { name: '003_add_sale_reminders', sql: saleReminderSchemaSql },
    { name: '004_add_ticket_notification_records', sql: ticketNotificationRecordSchemaSql },
    { name: '005_add_route_distances', sql: routeDistanceSchemaSql },
    { name: '006_add_stations', sql: stationsSchemaSql },
    { name: '007_tune_notification_and_reminder_indexes', sql: tuneNotificationAndReminderIndexesSql },
  ] as const;

  for (const migration of migrations) {
    const existing = db
      .prepare('SELECT name FROM schema_migrations WHERE name = ?')
      .get(migration.name) as { name: string } | undefined;

    if (existing) {
      continue;
    }

    // 迁移 SQL 与 schema_migrations 记录写入放在同一事务，保证原子性
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)')
        .run(migration.name, new Date().toISOString());
      db.exec('COMMIT');
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch (rollbackError) {
        console.error('SQLite 迁移事务回滚失败:', rollbackError);
      }
      throw error;
    }
  }
}

export function getDatabase(): SqliteDatabase {
  if (database) {
    return database;
  }

  const filePath = resolveDatabasePath(config.dbPath);
  ensureDatabaseDirectory(filePath);

  database = new DatabaseSync(filePath);
  applyPragmas(database);
  runMigrations(database);

  return database;
}

export function initializeDatabase(): void {
  getDatabase();
}

function checkpointDatabase(mode: WalCheckpointMode = 'TRUNCATE'): WalCheckpointResult | null {
  if (!database) {
    return null;
  }

  const row = database.prepare(`PRAGMA wal_checkpoint(${mode})`).get() as WalCheckpointRow | undefined;

  return {
    busy: Number(row?.busy ?? 0),
    logFrames: Number(row?.log ?? 0),
    checkpointedFrames: Number(row?.checkpointed ?? 0),
  };
}

export function startWalCheckpointScheduler(intervalMs = config.sqliteWalCheckpointIntervalMs): void {
  if (walCheckpointTimer) {
    return;
  }

  const runCheckpoint = () => {
    try {
      const result = checkpointDatabase('TRUNCATE');
      if (!result || result.busy <= 0) {
        return;
      }

      console.warn(
        'SQLite WAL checkpoint 未完全完成，仍有活跃读事务:',
        JSON.stringify(result),
      );
    } catch (error) {
      console.error('SQLite WAL checkpoint 失败:', error);
    }
  };

  runCheckpoint();
  walCheckpointTimer = setInterval(runCheckpoint, intervalMs);
  walCheckpointTimer.unref?.();
}

function stopWalCheckpointScheduler(): void {
  if (!walCheckpointTimer) {
    return;
  }

  clearInterval(walCheckpointTimer);
  walCheckpointTimer = null;
}

export function closeDatabase(): void {
  stopWalCheckpointScheduler();

  if (!database) {
    return;
  }

  try {
    checkpointDatabase('TRUNCATE');
  } catch (error) {
    console.error('SQLite 最终 checkpoint 失败:', error);
  }

  database.close();
  database = null;
}

export function runInTransaction<T>(handler: () => T): T {
  const db = getDatabase();
  db.exec('BEGIN IMMEDIATE');

  try {
    const result = handler();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch (rollbackError) {
      console.error('SQLite 事务回滚失败:', rollbackError);
    }
    throw error;
  }
}
