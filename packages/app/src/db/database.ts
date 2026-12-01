import Dexie, { type Table } from 'dexie';
import type {
  TrainTicket,
  FlightTicket,
  UserSettings,
  SyncMetaRecord,
} from '@tripbox/shared';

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
  /**
   * 墓碑标记：本地删除时间。
   * 非空表示该提醒已在服务器删除，本地保留墓碑防止被自动恢复逻辑"复活"，30 天后物理清理。
   * 该字段未建索引，无需 Dexie 版本迁移（旧记录缺省视为未删除）。
   */
  deletedAt?: string | null;
}

/**
 * App 侧扩展的用户设置：shared UserSettings + 仅本地使用的可选字段。
 * 存储在 settings 表中（非索引字段，无需 Dexie 版本迁移）。
 */
export interface AppUserSettings extends UserSettings {
  /** 12306 导入时按乘客姓名过滤；未设置或为空则导入全部乘客 */
  import12306PassengerName?: string;
}

class TripBoxDB extends Dexie {
  trainTickets!: Table<TrainTicket, string>;
  flightTickets!: Table<FlightTicket, string>;
  settings!: Table<AppUserSettings, string>;
  syncMeta!: Table<SyncMetaRecord, string>;
  saleReminders!: Table<SaleReminderRecord, string>;

  constructor() {
    super('TripBoxCommunityDB');

    this.version(1).stores({
      trainTickets: [
        'id',
        'departureTime',
        'trainNumber',
        'trainCategory',
        'departureStation',
        'arrivalStation',
        'seatType',
        'syncVersion',
        'deletedAt',
        'source',
        '[departureStation+arrivalStation]',
      ].join(', '),

      flightTickets: [
        'id',
        'departureTime',
        'flightNumber',
        'departureCity',
        'arrivalCity',
        'departureAirportIata',
        'arrivalAirportIata',
        'cabinClass',
        'syncVersion',
        'deletedAt',
        'source',
        '[departureCity+arrivalCity]',
      ].join(', '),

      trips: [
        'id',
        'startTime',
        'endTime',
        'syncVersion',
        'deletedAt',
      ].join(', '),

      settings: 'id',

      syncMeta: 'id',
    });

    this.version(2).stores({
      trainTickets: [
        'id',
        'departureTime',
        'trainNumber',
        'trainCategory',
        'departureStation',
        'arrivalStation',
        'seatType',
        'syncVersion',
        'deletedAt',
        'source',
        '[departureStation+arrivalStation]',
      ].join(', '),

      flightTickets: [
        'id',
        'departureTime',
        'flightNumber',
        'departureCity',
        'arrivalCity',
        'departureAirportIata',
        'arrivalAirportIata',
        'cabinClass',
        'syncVersion',
        'deletedAt',
        'source',
        '[departureCity+arrivalCity]',
      ].join(', '),

      trips: [
        'id',
        'startTime',
        'endTime',
        'syncVersion',
        'deletedAt',
      ].join(', '),

      settings: 'id',

      syncMeta: 'id',

      saleReminders: [
        'id',
        'deviceId',
        'departureDate',
        'departureStation',
        'saleDate',
        'remindAt',
        'notifiedAt',
        'updatedAt',
      ].join(', '),
    });

    this.version(3).stores({
      trips: null,
    });
  }
}

const db = new TripBoxDB();

export default db;
