import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  formatFlightCabinClass,
  formatTrainSeatType,
  FLIGHT_CABIN_LABELS,
  TRAIN_SEAT_LABELS,
  getTrainCategory,
  parseFlightTicket,
  parseTrainTicket,
  type FlightCabinClass,
  type FlightTicket,
  type Ticket,
  type TrainSeatType,
  type TrainTicket,
} from '@tripbox/shared';
import db from '../db/database';
import { generateId, getDeviceId, nowISO } from '../db/helpers';
import { isNativePlatform } from '../utils/platform';

const CSV_COLUMNS = [
  'type',
  'id',
  'createdAt',
  'updatedAt',
  'deletedAt',
  'syncVersion',
  'deviceId',
  'source',
  'notes',
  'tags',
  'departureTime',
  'arrivalTime',
  'durationMinutes',
  'distance',
  'ticketPrice',
  'seatNumber',
  'trainNumber',
  'trainCategory',
  'trainType',
  'departureStation',
  'arrivalStation',
  'departureStationCode',
  'arrivalStationCode',
  'seatType',
  'coachNumber',
  'orderNumber',
  'checkingPort',
  'flightNumber',
  'airline',
  'airlineIata',
  'departureAirport',
  'arrivalAirport',
  'departureAirportIata',
  'arrivalAirportIata',
  'departureCity',
  'arrivalCity',
  'cabinClass',
  'flightType',
  'tailNumber',
  'flightAge',
  'departureTerminal',
  'arrivalTerminal',
  'bookingReference',
] as const;
const UTF8_BOM = '\uFEFF';
const TRAIN_SEAT_LABEL_SET = new Set(Object.values(TRAIN_SEAT_LABELS));
const FLIGHT_CABIN_LABEL_SET = new Set(Object.values(FLIGHT_CABIN_LABELS));

type CsvColumn = (typeof CSV_COLUMNS)[number];
type CsvRow = Record<CsvColumn, string>;

export interface ImportExportSummary {
  trainTickets: number;
  flightTickets: number;
}

function createTimestamp() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  return `${year}${month}${day}-${hours}${minutes}${seconds}`;
}

function escapeCsvCell(value: string) {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }

  return value;
}

function nullableString(value: string | null | undefined) {
  return value ?? '';
}

function nullableNumber(value: number | null | undefined) {
  return value == null ? '' : String(value);
}

function tagsToString(tags: string[]) {
  return tags.join('|');
}

function formatSeatType(value: TrainSeatType) {
  return formatTrainSeatType(value);
}

function formatCabinClass(value: FlightCabinClass) {
  return formatFlightCabinClass(value);
}

function parseSeatType(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    return '其他' as TrainSeatType;
  }

  if (TRAIN_SEAT_LABEL_SET.has(trimmed)) {
    return trimmed as TrainSeatType;
  }

  return (TRAIN_SEAT_LABELS[trimmed] ?? trimmed) as TrainSeatType;
}

function parseCabinClass(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    return '经济舱' as FlightCabinClass;
  }

  if (FLIGHT_CABIN_LABEL_SET.has(trimmed)) {
    return trimmed as FlightCabinClass;
  }

  return (FLIGHT_CABIN_LABELS[trimmed] ?? trimmed) as FlightCabinClass;
}

function buildRow(ticket: Ticket): CsvRow {
  const common: CsvRow = {
    type: ticket.type,
    id: ticket.id,
    // 导出原始 ISO 字符串（完整精度），导入侧 normalizeDateTime 兼容旧的 YYYY-MM-DD HH:mm 格式
    createdAt: nullableString(ticket.createdAt),
    updatedAt: nullableString(ticket.updatedAt),
    deletedAt: nullableString(ticket.deletedAt),
    syncVersion: String(ticket.syncVersion),
    deviceId: ticket.deviceId,
    source: ticket.source,
    notes: nullableString(ticket.notes),
    tags: tagsToString(ticket.tags),
    departureTime: nullableString(ticket.departureTime),
    arrivalTime: nullableString(ticket.arrivalTime),
    durationMinutes: nullableNumber(ticket.durationMinutes),
    distance: nullableNumber(ticket.distance),
    ticketPrice: nullableNumber(ticket.ticketPrice),
    seatNumber: nullableString(ticket.seatNumber),
    trainNumber: '',
    trainCategory: '',
    trainType: '',
    departureStation: '',
    arrivalStation: '',
    departureStationCode: '',
    arrivalStationCode: '',
    seatType: '',
    coachNumber: '',
    orderNumber: '',
    checkingPort: '',
    flightNumber: '',
    airline: '',
    airlineIata: '',
    departureAirport: '',
    arrivalAirport: '',
    departureAirportIata: '',
    arrivalAirportIata: '',
    departureCity: '',
    arrivalCity: '',
    cabinClass: '',
    flightType: '',
    tailNumber: '',
    flightAge: '',
    departureTerminal: '',
    arrivalTerminal: '',
    bookingReference: '',
  };

  if (ticket.type === 'train') {
    return {
      ...common,
      trainNumber: ticket.trainNumber,
      trainCategory: ticket.trainCategory,
      trainType: nullableString(ticket.trainType),
      departureStation: ticket.departureStation,
      arrivalStation: ticket.arrivalStation,
      departureStationCode: nullableString(ticket.departureStationCode),
      arrivalStationCode: nullableString(ticket.arrivalStationCode),
      seatType: formatSeatType(ticket.seatType),
      coachNumber: nullableString(ticket.coachNumber),
      orderNumber: nullableString(ticket.orderNumber),
      checkingPort: nullableString(ticket.checkingPort),
    };
  }

  return {
    ...common,
    flightNumber: ticket.flightNumber,
    airline: ticket.airline,
    airlineIata: nullableString(ticket.airlineIata),
    departureAirport: ticket.departureAirport,
    arrivalAirport: ticket.arrivalAirport,
    departureAirportIata: nullableString(ticket.departureAirportIata),
    arrivalAirportIata: nullableString(ticket.arrivalAirportIata),
    departureCity: ticket.departureCity,
    arrivalCity: ticket.arrivalCity,
    cabinClass: formatCabinClass(ticket.cabinClass),
    flightType: nullableString(ticket.flightType),
    tailNumber: nullableString(ticket.tailNumber),
    flightAge: nullableNumber(ticket.flightAge),
    departureTerminal: nullableString(ticket.departureTerminal),
    arrivalTerminal: nullableString(ticket.arrivalTerminal),
    bookingReference: nullableString(ticket.bookingReference),
  };
}

function serializeCsv(rows: CsvRow[]) {
  const header = CSV_COLUMNS.join(',');
  const body = rows.map((row) => CSV_COLUMNS.map((column) => escapeCsvCell(row[column] ?? '')).join(','));
  return [header, ...body].join('\r\n');
}

function parseCsv(text: string) {
  const rows: string[][] = [];
  let currentCell = '';
  let currentRow: string[] = [];
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];

    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          currentCell += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentCell += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
      continue;
    }

    if (char === ',') {
      currentRow.push(currentCell);
      currentCell = '';
      continue;
    }

    if (char === '\n') {
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
      continue;
    }

    if (char !== '\r') {
      currentCell += char;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }

  return rows.filter((row) => row.some((cell) => cell.trim().length > 0));
}

function readRowValue(row: Record<string, string>, key: CsvColumn) {
  return row[key]?.trim() ?? '';
}

function readNullableString(row: Record<string, string>, key: CsvColumn) {
  const value = readRowValue(row, key);
  return value ? value : null;
}

function readNullableNumber(row: Record<string, string>, key: CsvColumn) {
  const value = readRowValue(row, key);
  if (!value) {
    return null;
  }

  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    throw new Error(`${key} 不是有效数字`);
  }

  return numeric;
}

function normalizeDateTime(value: string, nullable = false) {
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

  const match = trimmed.match(
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (!match) {
    return trimmed;
  }

  const [, year, month, day, hour = '0', minute = '0', second = '0'] = match;
  return `${year}-${String(Number(month)).padStart(2, '0')}-${String(Number(day)).padStart(2, '0')}T${String(Number(hour)).padStart(2, '0')}:${minute.padStart(2, '0')}:${second.padStart(2, '0')}+08:00`;
}

function splitTags(value: string) {
  return value
    .split('|')
    .map((item) => item.trim())
    .filter(Boolean);
}

function buildTrainTicketFromRow(row: Record<string, string>) {
  const timestamp = nowISO();
  return parseTrainTicket({
    id: readRowValue(row, 'id') || generateId(),
    type: 'train',
    createdAt: normalizeDateTime(readRowValue(row, 'createdAt')) || timestamp,
    updatedAt: normalizeDateTime(readRowValue(row, 'updatedAt')) || timestamp,
    deletedAt: normalizeDateTime(readRowValue(row, 'deletedAt'), true),
    syncVersion: readNullableNumber(row, 'syncVersion') ?? 0,
    deviceId: readRowValue(row, 'deviceId') || getDeviceId(),
    trainNumber: readRowValue(row, 'trainNumber'),
    trainCategory: readRowValue(row, 'trainCategory') || getTrainCategory(readRowValue(row, 'trainNumber')),
    trainType: readNullableString(row, 'trainType'),
    departureStation: readRowValue(row, 'departureStation'),
    arrivalStation: readRowValue(row, 'arrivalStation'),
    departureStationCode: readNullableString(row, 'departureStationCode'),
    arrivalStationCode: readNullableString(row, 'arrivalStationCode'),
    departureTime: normalizeDateTime(readRowValue(row, 'departureTime'), true),
    arrivalTime: normalizeDateTime(readRowValue(row, 'arrivalTime'), true),
    durationMinutes: readNullableNumber(row, 'durationMinutes'),
    distance: readNullableNumber(row, 'distance'),
    seatType: parseSeatType(readRowValue(row, 'seatType')),
    coachNumber: readNullableString(row, 'coachNumber'),
    seatNumber: readNullableString(row, 'seatNumber'),
    ticketPrice: readNullableNumber(row, 'ticketPrice'),
    orderNumber: readNullableString(row, 'orderNumber'),
    checkingPort: readNullableString(row, 'checkingPort'),
    source: readRowValue(row, 'source') || 'import',
    notes: readNullableString(row, 'notes'),
    tags: splitTags(readRowValue(row, 'tags')),
  });
}

function buildFlightTicketFromRow(row: Record<string, string>) {
  const timestamp = nowISO();
  return parseFlightTicket({
    id: readRowValue(row, 'id') || generateId(),
    type: 'flight',
    createdAt: normalizeDateTime(readRowValue(row, 'createdAt')) || timestamp,
    updatedAt: normalizeDateTime(readRowValue(row, 'updatedAt')) || timestamp,
    deletedAt: normalizeDateTime(readRowValue(row, 'deletedAt'), true),
    syncVersion: readNullableNumber(row, 'syncVersion') ?? 0,
    deviceId: readRowValue(row, 'deviceId') || getDeviceId(),
    flightNumber: readRowValue(row, 'flightNumber'),
    airline: readRowValue(row, 'airline'),
    airlineIata: readNullableString(row, 'airlineIata'),
    departureAirport: readRowValue(row, 'departureAirport'),
    arrivalAirport: readRowValue(row, 'arrivalAirport'),
    departureAirportIata: readNullableString(row, 'departureAirportIata'),
    arrivalAirportIata: readNullableString(row, 'arrivalAirportIata'),
    departureCity: readRowValue(row, 'departureCity'),
    arrivalCity: readRowValue(row, 'arrivalCity'),
    departureTime: normalizeDateTime(readRowValue(row, 'departureTime')),
    arrivalTime: normalizeDateTime(readRowValue(row, 'arrivalTime')),
    durationMinutes: readNullableNumber(row, 'durationMinutes') ?? 0,
    distance: readNullableNumber(row, 'distance'),
    cabinClass: parseCabinClass(readRowValue(row, 'cabinClass')),
    seatNumber: readNullableString(row, 'seatNumber'),
    flightType: readNullableString(row, 'flightType'),
    tailNumber: readNullableString(row, 'tailNumber'),
    flightAge: readNullableNumber(row, 'flightAge'),
    departureTerminal: readNullableString(row, 'departureTerminal'),
    arrivalTerminal: readNullableString(row, 'arrivalTerminal'),
    ticketPrice: readNullableNumber(row, 'ticketPrice'),
    bookingReference: readNullableString(row, 'bookingReference'),
    source: readRowValue(row, 'source') || 'import',
    notes: readNullableString(row, 'notes'),
    tags: splitTags(readRowValue(row, 'tags')),
  });
}

function mapRow(headers: string[], values: string[]) {
  const row = {} as Record<string, string>;
  headers.forEach((header, index) => {
    row[header] = values[index] ?? '';
  });
  return row;
}

export async function exportBackup(): Promise<{ fileName: string; summary: ImportExportSummary }> {
  const [trainTickets, flightTickets] = await Promise.all([
    db.trainTickets.toArray(),
    db.flightTickets.toArray(),
  ]);

  const rows = [...trainTickets, ...flightTickets].map(buildRow);
  const content = `${UTF8_BOM}${serializeCsv(rows)}`;
  const fileName = `tripbox-tickets-${createTimestamp()}.csv`;

  if (isNativePlatform()) {
    const writeResult = await Filesystem.writeFile({
      path: fileName,
      data: content,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    await Share.share({
      title: fileName,
      files: [writeResult.uri],
      dialogTitle: '导出 TripBox 车票备份',
    });

    return {
      fileName,
      summary: {
        trainTickets: trainTickets.length,
        flightTickets: flightTickets.length,
      },
    };
  }

  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
  } finally {
    // 延迟 revoke，避免部分浏览器（尤其 iOS Safari）尚未开始下载就失效
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  return {
    fileName,
    summary: {
      trainTickets: trainTickets.length,
      flightTickets: flightTickets.length,
    },
  };
}

export async function importBackup(file: File): Promise<ImportExportSummary> {
  const text = await file.text();
  const rows = parseCsv(text);
  if (rows.length === 0) {
    throw new Error('CSV 文件为空');
  }

  const [headerRow, ...dataRows] = rows;
  const headers = headerRow.map((header, index) => {
    const trimmed = header.trim();
    return index === 0 ? trimmed.replace(/^\uFEFF/, '') : trimmed;
  });
  if (!headers.includes('type')) {
    throw new Error('CSV 缺少 type 列，无法识别火车票或飞机票');
  }

  const trainTickets: TrainTicket[] = [];
  const flightTickets: FlightTicket[] = [];

  dataRows.forEach((values, index) => {
    const rowNumber = index + 2;
    const row = mapRow(headers, values);
    const type = (row.type ?? '').trim();

    if (!type) {
      return;
    }

    try {
      if (type === 'train') {
        trainTickets.push(buildTrainTicketFromRow(row));
        return;
      }

      if (type === 'flight') {
        flightTickets.push(buildFlightTicketFromRow(row));
        return;
      }

      throw new Error(`type=${type} 不受支持`);
    } catch (error) {
      throw new Error(
        `第 ${rowNumber} 行导入失败：${error instanceof Error ? error.message : '数据格式错误'}`,
      );
    }
  });

  // trips 不在 CSV 备份内，导入时不清空 trips 表
  await db.transaction('rw', [db.trainTickets, db.flightTickets, db.syncMeta], async () => {
    await Promise.all([
      db.trainTickets.clear(),
      db.flightTickets.clear(),
      db.syncMeta.clear(),
    ]);

    if (trainTickets.length > 0) {
      await db.trainTickets.bulkPut(trainTickets);
    }

    if (flightTickets.length > 0) {
      await db.flightTickets.bulkPut(flightTickets);
    }
  });

  return {
    trainTickets: trainTickets.length,
    flightTickets: flightTickets.length,
  };
}
