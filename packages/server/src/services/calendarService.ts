import { formatTrainSeatType, type FlightTicket, type TrainTicket } from '@tripbox/shared';
import { ticketsService } from './ticketsService.js';

function escapeIcsText(value: string) {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function formatIcsDate(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

// RFC 5545 3.1：内容行超过 75 字节需折行，续行以单个空格开头。
// 按 UTF-8 字节数计算并保证不在多字节字符中间断开。
function foldLine(line: string) {
  if (Buffer.byteLength(line, 'utf8') <= 75) {
    return line;
  }

  const parts: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (const char of line) {
    const charBytes = Buffer.byteLength(char, 'utf8');
    if (currentBytes + charBytes > 75) {
      parts.push(current);
      current = ' ';
      currentBytes = 1;
    }

    current += char;
    currentBytes += charBytes;
  }

  parts.push(current);
  return parts.join('\r\n');
}

function buildSummary(ticket: TrainTicket | FlightTicket) {
  if (ticket.type === 'train') {
    const seatPart = [ticket.coachNumber ? `${ticket.coachNumber}车` : '', ticket.seatNumber ?? '']
      .filter(Boolean)
      .join('') || formatTrainSeatType(ticket.seatType) || '座位待定';
    return `${ticket.trainNumber} ${seatPart}`;
  }

  return `${ticket.flightNumber} ${ticket.seatNumber || ticket.cabinClass || '座位待定'}`;
}

function appendStationSuffix(stationName: string) {
  const normalized = stationName.trim();
  if (!normalized) {
    return '车站';
  }

  return normalized.endsWith('站') ? normalized : `${normalized}站`;
}

function buildLocation(ticket: TrainTicket | FlightTicket) {
  if (ticket.type === 'train') {
    return `${appendStationSuffix(ticket.departureStation)} -> ${appendStationSuffix(ticket.arrivalStation)}`;
  }

  return `${ticket.departureAirport} -> ${ticket.arrivalAirport}`;
}

function buildDescription(ticket: TrainTicket | FlightTicket) {
  const lines: string[] = [];

  if (ticket.type === 'train') {
    lines.push(`车次：${ticket.trainNumber}`);
    lines.push(`区间：${appendStationSuffix(ticket.departureStation)} -> ${appendStationSuffix(ticket.arrivalStation)}`);
    lines.push(`座位：${formatTrainSeatType(ticket.seatType)}`);
    if (ticket.coachNumber) lines.push(`车厢：${ticket.coachNumber}`);
    if (ticket.seatNumber) lines.push(`座位号：${ticket.seatNumber}`);
    if (ticket.checkingPort) lines.push(`检票口：${ticket.checkingPort}`);
  } else {
    lines.push(`航班：${ticket.flightNumber}`);
    lines.push(`区间：${ticket.departureAirport} -> ${ticket.arrivalAirport}`);
    lines.push(`航空公司：${ticket.airline}`);
    lines.push(`舱位：${ticket.cabinClass}`);
    if (ticket.seatNumber) lines.push(`座位号：${ticket.seatNumber}`);
    if (ticket.departureTerminal) lines.push(`出发航站楼：${ticket.departureTerminal}`);
    if (ticket.arrivalTerminal) lines.push(`到达航站楼：${ticket.arrivalTerminal}`);
  }

  if (ticket.notes) {
    lines.push(`备注：${ticket.notes}`);
  }

  return lines.join('\n');
}

function buildEvent(ticket: TrainTicket | FlightTicket) {
  if (!ticket.departureTime) {
    return '';
  }

  const start = formatIcsDate(ticket.departureTime);
  if (!start) {
    console.warn(`[calendar] 出发时间无效，跳过日历事件: ${ticket.id}`);
    return '';
  }

  // arrivalTime 缺失时沿用出发时间作为 DTEND；无效（无法解析）时省略 DTEND。
  const end = formatIcsDate(ticket.arrivalTime ?? ticket.departureTime);
  const updated = formatIcsDate(ticket.updatedAt) ?? formatIcsDate(new Date().toISOString())!;
  const summary = escapeIcsText(buildSummary(ticket));
  const description = escapeIcsText(buildDescription(ticket));
  const location = escapeIcsText(buildLocation(ticket));

  const lines = [
    'BEGIN:VEVENT',
    `UID:${ticket.id}@tripbox`,
    `DTSTAMP:${updated}`,
    `DTSTART:${start}`,
    ...(end ? [`DTEND:${end}`] : []),
    `SUMMARY:${summary}`,
    `DESCRIPTION:${description}`,
    `LOCATION:${location}`,
    'STATUS:CONFIRMED',
    'END:VEVENT',
  ];

  return lines.map(foldLine).join('\r\n');
}

export function buildCalendarFeed() {
  const tickets = [
    ...ticketsService.listTrainTickets(),
    ...ticketsService.listFlightTickets(),
  ]
    .filter((ticket) => ticket.departureTime)
    .sort((left, right) => Date.parse(left.departureTime!) - Date.parse(right.departureTime!));

  const events = tickets
    .map((ticket) => {
      // 单张票据构建失败只跳过该事件，不影响整个日历订阅输出。
      try {
        return buildEvent(ticket);
      } catch (error) {
        console.warn(`[calendar] 日历事件构建失败，已跳过: ${ticket.id}`, error);
        return '';
      }
    })
    .filter(Boolean)
    .join('\r\n');

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TripBox//Trip Calendar//CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    foldLine('X-WR-CALNAME:TripBox 行程'),
    'X-WR-TIMEZONE:Asia/Shanghai',
    events,
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
