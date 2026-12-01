import type { TrainTicket } from '@tripbox/shared';
import { getDatabase } from '../db/sqlite.js';
import { HttpError } from '../errors.js';
import { proxyStationScreen } from './proxyService.js';
import { sendPushToAllDevices } from './pushDeliveryService.js';
import { ticketsService } from './ticketsService.js';

const PROCESS_INTERVAL_MS = 60_000;
const LOOKAHEAD_MS = 24 * 60 * 60 * 1000;
const LOOKBACK_MS = 2 * 60 * 60 * 1000;
const DEPARTURE_REMINDER_OFFSET_MS = 60 * 60 * 1000;
const BOARDING_REMINDER_OFFSET_MS = 15 * 60 * 1000;
const ARRIVAL_REMINDER_OFFSET_MS = 5 * 60 * 1000;
const LATE_GRACE_MS = 10 * 60 * 1000;
const REALTIME_QUERY_BUFFER_MS = 10 * 60 * 1000;
const NOTIFICATION_RECORD_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

type TrainReminderType =
  | 'train_departure_1h'
  | 'train_boarding_15m'
  | 'train_arrival_5m'
  | 'train_delay_1h_check';

interface DepartureRealtimeInfo {
  trainNo: string;
  checkingPort: string;
  waitingState: string;
  delayMinutes: number;
}

interface ArrivalRealtimeInfo {
  trainNo: string;
  arrivalState: string;
  delayMinutes: number;
}

let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let processing = false;
// 内存记录上次清理过期通知记录的日期（yyyy-mm-dd），每日仅清理一次。
let lastNotificationCleanupDateKey: string | null = null;

function normalizeTrainNumber(value: string) {
  return value.trim().toUpperCase();
}

function readString(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function parseDelayMinutes(stateText: string) {
  if (!stateText.includes('晚点')) {
    return 0;
  }

  const matched = stateText.match(/(\d+)/);
  return matched ? Number.parseInt(matched[1], 10) : 0;
}

function processCheckingPort(raw: string) {
  if (!raw) {
    return '';
  }

  const parts = raw.split('/');
  return parts.length > 1 ? parts.slice(1).join('/').trim() : raw.trim();
}

function appendStationSuffix(stationName: string) {
  const normalized = stationName.trim();
  if (!normalized) {
    return '车站';
  }

  return normalized.endsWith('站') ? normalized : `${normalized}站`;
}

function formatBoardingSeat(ticket: TrainTicket) {
  const coachNumber = ticket.coachNumber?.trim() ?? '';
  const seatNumber = ticket.seatNumber?.trim() ?? '';

  if (coachNumber && seatNumber) {
    return seatNumber === '无座' ? `${coachNumber}车无座` : `${coachNumber}车${seatNumber}`;
  }

  if (coachNumber) {
    return `${coachNumber}车`;
  }

  if (seatNumber) {
    return seatNumber === '无座' ? '无座' : seatNumber;
  }

  return '请留意车票座位信息';
}

function buildNotificationUrl(ticket: TrainTicket) {
  return `/tickets/train/${ticket.id}/edit`;
}

function buildReminderIdentity(ticket: TrainTicket, reminderType: TrainReminderType) {
  const normalizedTrainNumber = normalizeTrainNumber(ticket.trainNumber);

  if (reminderType === 'train_arrival_5m') {
    return JSON.stringify([
      ticket.id,
      reminderType,
      normalizedTrainNumber,
      ticket.arrivalStation.trim(),
      ticket.arrivalTime ?? '',
    ]);
  }

  return JSON.stringify([
    ticket.id,
    reminderType,
    normalizedTrainNumber,
    ticket.departureStation.trim(),
    ticket.departureTime ?? '',
  ]);
}

function buildReminderRecordId(ticket: TrainTicket, reminderType: TrainReminderType) {
  return buildReminderIdentity(ticket, reminderType);
}

function getLegacyReminderSearchWindow(ticket: TrainTicket, reminderType: TrainReminderType) {
  if (
    reminderType === 'train_departure_1h'
    || reminderType === 'train_boarding_15m'
    || reminderType === 'train_delay_1h_check'
  ) {
    const departureAt = Date.parse(ticket.departureTime ?? '');
    if (!Number.isFinite(departureAt)) {
      return null;
    }

    const offset = reminderType === 'train_boarding_15m'
      ? BOARDING_REMINDER_OFFSET_MS
      : DEPARTURE_REMINDER_OFFSET_MS;

    return {
      startAt: departureAt - offset - PROCESS_INTERVAL_MS,
      endAt: departureAt + LOOKBACK_MS,
    };
  }

  if (reminderType === 'train_arrival_5m') {
    const arrivalAt = Date.parse(ticket.arrivalTime ?? '');
    if (!Number.isFinite(arrivalAt)) {
      return null;
    }

    return {
      startAt: arrivalAt - ARRIVAL_REMINDER_OFFSET_MS - PROCESS_INTERVAL_MS,
      endAt: arrivalAt + LOOKBACK_MS,
    };
  }

  return null;
}

function hasLegacyReminderBeenSent(ticket: TrainTicket, reminderType: TrainReminderType) {
  const window = getLegacyReminderSearchWindow(ticket, reminderType);
  if (!window) {
    return false;
  }

  const db = getDatabase();
  const rows = db.prepare(`
    SELECT notified_at
    FROM ticket_notification_records
    WHERE ticket_id = ?
      AND reminder_type = ?
      AND id NOT LIKE '[%'
    ORDER BY notified_at DESC
    LIMIT 10
  `).all(ticket.id, reminderType) as Array<{ notified_at: string }>;

  return rows.some((row) => {
    const notifiedAt = Date.parse(row.notified_at);
    return Number.isFinite(notifiedAt)
      && notifiedAt >= window.startAt
      && notifiedAt <= window.endAt;
  });
}

function hasReminderBeenSent(ticket: TrainTicket, reminderType: TrainReminderType) {
  const db = getDatabase();
  const row = db.prepare(`
    SELECT id
    FROM ticket_notification_records
    WHERE id = ?
    LIMIT 1
  `).get(buildReminderRecordId(ticket, reminderType)) as { id: string } | undefined;

  return Boolean(row) || hasLegacyReminderBeenSent(ticket, reminderType);
}

function markReminderSent(ticket: TrainTicket, reminderType: TrainReminderType) {
  const db = getDatabase();
  const timestamp = new Date().toISOString();
  db.prepare(`
    INSERT OR IGNORE INTO ticket_notification_records (
      id,
      ticket_id,
      ticket_updated_at,
      device_id,
      reminder_type,
      notified_at
    )
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    buildReminderRecordId(ticket, reminderType),
    ticket.id,
    ticket.updatedAt,
    ticket.deviceId,
    reminderType,
    timestamp,
  );
}

const beijingDateKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function buildBeijingDateKey(now: number) {
  return beijingDateKeyFormatter.format(new Date(now));
}

function cleanupExpiredNotificationRecords(now: number) {
  const dateKey = buildBeijingDateKey(now);
  if (lastNotificationCleanupDateKey === dateKey) {
    return;
  }

  lastNotificationCleanupDateKey = dateKey;

  try {
    const cutoff = new Date(now - NOTIFICATION_RECORD_RETENTION_MS).toISOString();
    const db = getDatabase();
    const result = db.prepare(`
      DELETE FROM ticket_notification_records
      WHERE notified_at < ?
    `).run(cutoff);

    if (result.changes > 0) {
      console.log(`已清理 ${result.changes} 条超过 30 天的列车通知记录`);
    }
  } catch (error) {
    console.error('清理过期列车通知记录失败:', error);
  }
}

async function requestDepartureRealtimeMap(stationName: string) {
  const body = new URLSearchParams({
    stationName: stationName.trim(),
    screenFlag: '0',
  }).toString();

  const payload = await proxyStationScreen(body) as {
    stationWaitingScreens?: Array<Record<string, unknown>>;
  };
  const result = new Map<string, DepartureRealtimeInfo>();

  for (const item of payload.stationWaitingScreens ?? []) {
    const trainNo = normalizeTrainNumber(readString(item.trainNo));
    if (!trainNo) {
      continue;
    }

    const waitingState = readString(item.waitingState) || '准点';
    result.set(trainNo, {
      trainNo,
      checkingPort: processCheckingPort(readString(item.checkingPort)),
      waitingState,
      delayMinutes: parseDelayMinutes(waitingState),
    });
  }

  return result;
}

async function requestArrivalRealtimeMap(stationName: string) {
  const body = new URLSearchParams({
    stationName: stationName.trim(),
    screenFlag: '1',
  }).toString();

  const payload = await proxyStationScreen(body) as {
    stationArrivalScreens?: Array<Record<string, unknown>>;
  };
  const result = new Map<string, ArrivalRealtimeInfo>();

  for (const item of payload.stationArrivalScreens ?? []) {
    const trainNo = normalizeTrainNumber(readString(item.trainNo));
    if (!trainNo) {
      continue;
    }

    const arrivalState = readString(item.arrivalState) || '正点';
    result.set(trainNo, {
      trainNo,
      arrivalState,
      delayMinutes: parseDelayMinutes(arrivalState),
    });
  }

  return result;
}

function isRelevantTicket(ticket: TrainTicket, now: number) {
  if (!ticket.departureTime) {
    return false;
  }

  const departureAt = Date.parse(ticket.departureTime);
  if (!Number.isFinite(departureAt)) {
    return false;
  }

  const arrivalAt = ticket.arrivalTime ? Date.parse(ticket.arrivalTime) : Number.NaN;
  const relevantByDeparture = departureAt >= now - LOOKBACK_MS && departureAt <= now + LOOKAHEAD_MS;
  const relevantByArrival = Number.isFinite(arrivalAt) && arrivalAt >= now - LOOKBACK_MS && arrivalAt <= now + LOOKAHEAD_MS;

  return relevantByDeparture || relevantByArrival;
}

function resolveArrivalDelayMinutes(arrivalInfo: ArrivalRealtimeInfo | null, departureDelayMinutes: number) {
  if (!arrivalInfo) {
    return departureDelayMinutes;
  }

  if (arrivalInfo.arrivalState === '暂无信息' || arrivalInfo.arrivalState === '查询失败') {
    return departureDelayMinutes;
  }

  return arrivalInfo.delayMinutes;
}

function shouldSend(now: number, remindAt: number, eventAt: number) {
  return now >= remindAt && now <= eventAt + LATE_GRACE_MS;
}

/**
 * 实时大屏查询门控：仅当进入「事件时间 - 提醒offset - 10分钟缓冲」窗口后才允许外呼上游，
 * 窗口外直接用票面时间判断，避免 24 小时内每分钟无意义外呼。
 */
function shouldQueryRealtime(now: number, eventAt: number, reminderOffsetMs: number) {
  return now >= eventAt - reminderOffsetMs - REALTIME_QUERY_BUFFER_MS
    && now <= eventAt + LOOKBACK_MS;
}

/**
 * grace 补发场景下，根据 now 与实际发车时间差动态生成提前量文案，
 * 避免临近或已过点时仍提示「将于1小时后发车」。
 */
function formatDepartureLeadText(now: number, actualDepartureAt: number) {
  const minutesLeft = Math.round((actualDepartureAt - now) / 60_000);

  if (minutesLeft >= 55) {
    return '将于1小时后';
  }

  if (minutesLeft >= 1) {
    return `将于${minutesLeft}分钟后`;
  }

  return '即将';
}

async function deliverReminder(
  ticket: TrainTicket,
  reminderType: TrainReminderType,
  payload: {
    title: string;
    body: string;
    tag: string;
  },
) {
  if (hasReminderBeenSent(ticket, reminderType)) {
    return;
  }

  try {
    const result = await sendPushToAllDevices({
      ...payload,
      url: buildNotificationUrl(ticket),
    });
    markReminderSent(ticket, reminderType);
    console.log(`列车提醒已发送 (${reminderType}):`, {
      ticketId: ticket.id,
      trainNumber: ticket.trainNumber,
      delivered: result.delivered,
      removed: result.removed,
      total: result.total,
      originalDeviceId: ticket.deviceId,
    });
  } catch (error) {
    if (error instanceof HttpError && error.statusCode === 404) {
      console.warn(`列车提醒未发送（当前无可用订阅）(${reminderType}):`, {
        ticketId: ticket.id,
        trainNumber: ticket.trainNumber,
        originalDeviceId: ticket.deviceId,
      });
      return;
    }

    console.error(`列车提醒发送失败 (${reminderType}):`, {
      ticketId: ticket.id,
      trainNumber: ticket.trainNumber,
      originalDeviceId: ticket.deviceId,
      error,
    });
  }
}

async function processTicket(
  ticket: TrainTicket,
  now: number,
  departureCache: Map<string, Promise<Map<string, DepartureRealtimeInfo>>>,
  arrivalCache: Map<string, Promise<Map<string, ArrivalRealtimeInfo>>>,
) {
  const departureAt = Date.parse(ticket.departureTime ?? '');
  if (!Number.isFinite(departureAt)) {
    return;
  }

  const normalizedTrainNo = normalizeTrainNumber(ticket.trainNumber);
  const departureStation = ticket.departureStation.trim();
  const arrivalStation = ticket.arrivalStation.trim();
  const arrivalAt = ticket.arrivalTime ? Date.parse(ticket.arrivalTime) : Number.NaN;

  let departureInfo: DepartureRealtimeInfo | null = null;
  if (departureStation && shouldQueryRealtime(now, departureAt, DEPARTURE_REMINDER_OFFSET_MS)) {
    try {
      const cacheKey = departureStation.toLowerCase();
      const pending = departureCache.get(cacheKey) ?? requestDepartureRealtimeMap(departureStation);
      departureCache.set(cacheKey, pending);
      departureInfo = (await pending).get(normalizedTrainNo) ?? null;
    } catch (error) {
      console.error('查询出发站大屏失败:', departureStation, error);
    }
  }

  let arrivalInfo: ArrivalRealtimeInfo | null = null;
  if (
    arrivalStation
    && Number.isFinite(arrivalAt)
    && shouldQueryRealtime(now, arrivalAt, ARRIVAL_REMINDER_OFFSET_MS)
  ) {
    try {
      const cacheKey = arrivalStation.toLowerCase();
      const pending = arrivalCache.get(cacheKey) ?? requestArrivalRealtimeMap(arrivalStation);
      arrivalCache.set(cacheKey, pending);
      arrivalInfo = (await pending).get(normalizedTrainNo) ?? null;
    } catch (error) {
      console.error('查询到达站大屏失败:', arrivalStation, error);
    }
  }

  const departureDelayMinutes = departureInfo?.delayMinutes ?? 0;
  const actualDepartureAt = departureAt + departureDelayMinutes * 60_000;
  const departureStationLabel = appendStationSuffix(ticket.departureStation);
  const checkingPortLabel = departureInfo?.checkingPort || ticket.checkingPort?.trim() || '';

  if (shouldSend(now, actualDepartureAt - DEPARTURE_REMINDER_OFFSET_MS, actualDepartureAt)) {
    const leadText = formatDepartureLeadText(now, actualDepartureAt);
    await deliverReminder(ticket, 'train_departure_1h', {
      title: '发车提醒',
      body: checkingPortLabel
        ? `${ticket.trainNumber}次列车${leadText}于${departureStationLabel}发车，检票口 ${checkingPortLabel}。`
        : `${ticket.trainNumber}次列车${leadText}于${departureStationLabel}发车。`,
      tag: `train-departure-${ticket.id}`,
    });
  }

  if (shouldSend(now, actualDepartureAt - BOARDING_REMINDER_OFFSET_MS, actualDepartureAt)) {
    await deliverReminder(ticket, 'train_boarding_15m', {
      title: '检票提醒',
      body: `${ticket.trainNumber}次列车即将开始检票，${formatBoardingSeat(ticket)}。`,
      tag: `train-boarding-${ticket.id}`,
    });
  }

  if (
    departureDelayMinutes > 0
    && shouldSend(now, departureAt - DEPARTURE_REMINDER_OFFSET_MS, actualDepartureAt)
  ) {
    await deliverReminder(ticket, 'train_delay_1h_check', {
      title: '晚点提醒',
      body: `${ticket.trainNumber}次列车预计晚点${departureDelayMinutes}分。`,
      tag: `train-delay-${ticket.id}`,
    });
  }

  if (!Number.isFinite(arrivalAt)) {
    return;
  }

  const arrivalDelayMinutes = resolveArrivalDelayMinutes(arrivalInfo, departureDelayMinutes);
  const actualArrivalAt = arrivalAt + arrivalDelayMinutes * 60_000;
  const arrivalStationLabel = appendStationSuffix(ticket.arrivalStation);

  if (shouldSend(now, actualArrivalAt - ARRIVAL_REMINDER_OFFSET_MS, actualArrivalAt)) {
    await deliverReminder(ticket, 'train_arrival_5m', {
      title: '到站提醒',
      body: `${ticket.trainNumber}次列车即将到达${arrivalStationLabel}。`,
      tag: `train-arrival-${ticket.id}`,
    });
  }
}

async function processTrainReminders() {
  if (processing) {
    return;
  }

  processing = true;

  try {
    const now = Date.now();
    cleanupExpiredNotificationRecords(now);
    const windowStartDateKey = buildBeijingDateKey(now - 2 * 86_400_000);
    const windowEndDateKey = buildBeijingDateKey(now + 2 * 86_400_000);
    const tickets = ticketsService
      .listTrainTicketsByDateWindow(windowStartDateKey, windowEndDateKey)
      .filter((ticket) => isRelevantTicket(ticket, now));
    const departureCache = new Map<string, Promise<Map<string, DepartureRealtimeInfo>>>();
    const arrivalCache = new Map<string, Promise<Map<string, ArrivalRealtimeInfo>>>();

    for (const ticket of tickets) {
      await processTicket(ticket, now, departureCache, arrivalCache);
    }
  } catch (error) {
    console.error('处理列车提醒时发生未预期错误:', error);
  } finally {
    processing = false;
  }
}

export function startTrainReminderScheduler() {
  if (schedulerTimer) {
    return;
  }

  void processTrainReminders();
  schedulerTimer = setInterval(() => {
    void processTrainReminders();
  }, PROCESS_INTERVAL_MS);
  schedulerTimer.unref?.();
}

export function stopTrainReminderScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
