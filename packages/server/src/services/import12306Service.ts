import { HttpError } from '../errors.js';
import { formEncode, requestRail12306Json } from './rail12306ClientService.js';
import { proxyTrainStopTime } from './proxyService.js';
import { isRail12306SessionAuthenticated } from './rail12306SessionService.js';

interface QueryMyOrderResponse {
  status: boolean;
  httpstatus: number;
  messages?: string[];
  data?: {
    order_total_number?: string | number;
    OrderDTODataList?: Array<OrderDTO>;
  };
}

interface OrderDTO {
  sequence_no: string;
  order_date?: string;
  ticket_total_price_page?: string;
  train_code_page?: string;
  tickets?: OrderTicketDTO[];
}

interface OrderTicketDTO {
  ticket_status_name?: string;
  seat_type_name?: string;
  seat_name?: string;
  seat_no?: string;
  coach_name?: string;
  str_ticket_price_page?: string;
  ticket_price?: number;
  start_train_date_page?: string;
  passenger_name?: string;
  passenger_name_page?: string;
  passenger_name_all?: string;
  passengerDTO?: {
    passenger_name?: string;
  };
  stationTrainDTO?: {
    station_train_code?: string;
    from_station_name?: string;
    to_station_name?: string;
    start_time?: string;
    arrive_time?: string;
    start_time_local?: string;
    arrive_time_local?: string;
    arrive_date_local?: string;
  };
}

interface TrainStopTimeResponse {
  TrainNumber?: string;
  StopList?: TrainStopDTO[];
}

interface TrainStopDTO {
  StationName?: string;
  ArriveTime?: string;
  DepartTime?: string;
}

export interface Import12306OrderItem {
  orderNumber: string;
  orderDate: string | null;
  passengerName: string | null;
  trainNumber: string;
  departureStation: string;
  arrivalStation: string;
  departureTime: string | null;
  arrivalTime: string | null;
  durationMinutes: number | null;
  seatTypeName: string;
  coachNumber: string | null;
  seatNumber: string | null;
  ticketPriceText: string | null;
  ticketPrice: number | null;
  status: string;
}

export interface Import12306OrdersResult {
  total: number;
  pageCount: number;
  items: Import12306OrderItem[];
}

function parseTotal(value?: string | number) {
  if (typeof value === 'number') {
    return value;
  }

  if (!value) {
    return 0;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatIsoDateTimeWithOffset(date: Date) {
  const offsetDate = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const year = offsetDate.getUTCFullYear();
  const month = String(offsetDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(offsetDate.getUTCDate()).padStart(2, '0');
  const hours = String(offsetDate.getUTCHours()).padStart(2, '0');
  const minutes = String(offsetDate.getUTCMinutes()).padStart(2, '0');
  const seconds = String(offsetDate.getUTCSeconds()).padStart(2, '0');

  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}+08:00`;
}

function normalizeDate(value?: string | null) {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  // 先统一分隔符并压缩中间空白为单个空格，再替换为 T，
  // 保证 "YYYY-MM-DD HH:MM(:SS)"（含多空格/制表符分隔）都能解析。
  const normalized = trimmed.replace(/\//g, '-').replace(/\s+/g, ' ').replace(' ', 'T');
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(normalized)) {
    return `${normalized.length === 16 ? `${normalized}:00` : normalized}+08:00`;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    return `${normalized}T00:00:00+08:00`;
  }

  return null;
}

function parseClockMinutes(value?: string | null) {
  if (!value) {
    return null;
  }

  const matched = value.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!matched) {
    return null;
  }

  const hours = Number(matched[1]);
  const minutes = Number(matched[2]);
  if (hours > 23 || minutes > 59) {
    return null;
  }

  return hours * 60 + minutes;
}

function addMinutesToIsoDateTime(dateTime: string, minutes: number) {
  return formatIsoDateTimeWithOffset(new Date(new Date(dateTime).getTime() + minutes * 60 * 1000));
}

function computeDurationMinutes(departureTime: string | null, arrivalTime: string | null) {
  if (!departureTime || !arrivalTime) {
    return null;
  }

  const duration = Math.round((new Date(arrivalTime).getTime() - new Date(departureTime).getTime()) / 60000);
  return duration >= 0 ? duration : null;
}

function normalizeStationName(value?: string | null) {
  return value?.replace(/\s+/g, '').replace(/站$/, '') ?? '';
}

function parsePriceTextFen(priceText?: string | null) {
  if (!priceText) {
    return null;
  }

  const normalized = priceText.replace(/[^\d.]/g, '');
  if (!normalized) {
    return null;
  }

  const numeric = Number(normalized);
  return Number.isFinite(numeric) ? Math.round(numeric * 100) : null;
}

function parsePriceFen(priceText?: string | null, priceNumber?: number | null) {
  // 价格换算依据（12306 queryMyOrder 响应）：
  // - str_ticket_price_page 是"元"为单位的字符串（带小数，如 "202.5"），乘 100 得到分；
  // - ticket_price 数字字段是"分"为单位（如 20250，对应 202.5 元）。
  // 因此统一以文本价格优先，数字字段直接按"分"取整，不再用 >=1000 猜单位。
  const parsedFromText = parsePriceTextFen(priceText);
  if (parsedFromText !== null) {
    return parsedFromText;
  }

  if (typeof priceNumber === 'number' && Number.isFinite(priceNumber)) {
    return Math.round(priceNumber);
  }

  return null;
}

function resolveTicketPriceText(order: OrderDTO, ticket: OrderTicketDTO) {
  if (ticket.str_ticket_price_page?.trim()) {
    return ticket.str_ticket_price_page.trim();
  }

  if ((order.tickets?.length ?? 0) === 1 && order.ticket_total_price_page?.trim()) {
    return order.ticket_total_price_page.trim();
  }

  return null;
}

function readRawString(record: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }

  return null;
}

function normalizePotentialArrivalTime(value: string | null, departureTime: string | null) {
  if (!value) {
    return null;
  }

  const normalizedDate = normalizeDate(value);
  if (normalizedDate) {
    return normalizedDate;
  }

  if (!departureTime) {
    return null;
  }

  const clockMinutes = parseClockMinutes(value);
  if (clockMinutes === null) {
    return null;
  }

  const departureClockMinutes = parseClockMinutes(departureTime.slice(11, 16));
  if (departureClockMinutes === null) {
    return null;
  }

  const dayOffset = clockMinutes < departureClockMinutes ? 1 : 0;
  return addMinutesToIsoDateTime(departureTime, dayOffset * 24 * 60 + (clockMinutes - departureClockMinutes));
}

function extractDirectArrivalTime(order: OrderDTO, ticket: OrderTicketDTO, departureTime: string | null) {
  const stationTrain = ticket.stationTrainDTO;
  const stationArrivalDate = normalizeDate(stationTrain?.arrive_date_local);
  const stationArrivalClock =
    stationTrain?.arrive_time_local?.trim()
    || stationTrain?.arrive_time?.trim()
    || null;

  if (stationArrivalDate && stationArrivalClock) {
    const dateKey = stationArrivalDate.slice(0, 10);
    const timeMatch = stationArrivalClock.match(/(\d{2}:\d{2})(?::\d{2})?$/);
    if (timeMatch) {
      return `${dateKey}T${timeMatch[1]}:00+08:00`;
    }
  }

  const ticketRecord = ticket as unknown as Record<string, unknown>;
  const orderRecord = order as unknown as Record<string, unknown>;

  const directValue =
    readRawString(ticketRecord, [
      'arrive_time_page',
      'arrive_time',
      'arrival_time',
      'to_station_time_page',
      'to_station_time',
      'end_time',
      'endTime',
    ]) ??
    readRawString(orderRecord, [
      'arrive_time_page',
      'arrive_time',
      'arrival_time',
      'to_station_time_page',
      'to_station_time',
      'end_time',
      'endTime',
    ]);

  return normalizePotentialArrivalTime(directValue, departureTime);
}

function buildStopTimeline(stopList: TrainStopDTO[]) {
  let dayOffset = 0;
  let lastAbsoluteMinutes = -1;

  return stopList.map((stop) => {
    const arriveMinutes = parseClockMinutes(stop.ArriveTime);
    let arriveAbsoluteMinutes: number | null = null;
    if (arriveMinutes !== null) {
      while (arriveMinutes + dayOffset * 24 * 60 < lastAbsoluteMinutes) {
        dayOffset += 1;
      }

      arriveAbsoluteMinutes = arriveMinutes + dayOffset * 24 * 60;
      lastAbsoluteMinutes = arriveAbsoluteMinutes;
    }

    const departMinutes = parseClockMinutes(stop.DepartTime);
    let departAbsoluteMinutes: number | null = null;
    if (departMinutes !== null) {
      while (departMinutes + dayOffset * 24 * 60 < lastAbsoluteMinutes) {
        dayOffset += 1;
      }

      departAbsoluteMinutes = departMinutes + dayOffset * 24 * 60;
      lastAbsoluteMinutes = departAbsoluteMinutes;
    }

    return {
      stationName: stop.StationName?.trim() ?? '',
      normalizedStationName: normalizeStationName(stop.StationName),
      arriveAbsoluteMinutes,
      departAbsoluteMinutes,
    };
  });
}

function resolveArrivalFromStopList(item: Import12306OrderItem, stopList: TrainStopDTO[]) {
  if (!item.departureTime || stopList.length === 0) {
    return null;
  }

  const departureStationName = normalizeStationName(item.departureStation);
  const arrivalStationName = normalizeStationName(item.arrivalStation);
  const timeline = buildStopTimeline(stopList);
  const departureIndex = timeline.findIndex((stop) => stop.normalizedStationName === departureStationName);

  if (departureIndex === -1) {
    return null;
  }

  const arrivalIndex = timeline.findIndex(
    (stop, index) => index >= departureIndex && stop.normalizedStationName === arrivalStationName,
  );

  if (arrivalIndex === -1) {
    return null;
  }

  const departureStop = timeline[departureIndex];
  const arrivalStop = timeline[arrivalIndex];
  const departureMinutes = departureStop.departAbsoluteMinutes ?? departureStop.arriveAbsoluteMinutes;
  const arrivalMinutes = arrivalStop.arriveAbsoluteMinutes ?? arrivalStop.departAbsoluteMinutes;

  if (departureMinutes === null || arrivalMinutes === null || arrivalMinutes < departureMinutes) {
    return null;
  }

  const durationMinutes = arrivalMinutes - departureMinutes;
  return {
    arrivalTime: addMinutesToIsoDateTime(item.departureTime, durationMinutes),
    durationMinutes,
  };
}

async function enrichOrderItemArrivalTime(item: Import12306OrderItem, responsePromise: Promise<TrainStopTimeResponse>) {
  if (item.arrivalTime || !item.departureTime) {
    return item;
  }

  try {
    const response = await responsePromise;
    const resolved = resolveArrivalFromStopList(item, response.StopList ?? []);
    if (!resolved) {
      return item;
    }

    return {
      ...item,
      arrivalTime: resolved.arrivalTime,
      durationMinutes: resolved.durationMinutes,
    };
  } catch {
    return item;
  }
}

const MAX_TIMETABLE_CONCURRENCY = 4;

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) {
    return [];
  }

  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const runWorker = async () => {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await worker(items[currentIndex]);
    }
  };

  const workerCount = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

async function populateArrivalTimes(items: Import12306OrderItem[]) {
  const requestCache = new Map<string, Promise<TrainStopTimeResponse>>();

  return mapWithConcurrency(items, MAX_TIMETABLE_CONCURRENCY, async (item) => {
    if (item.arrivalTime || !item.departureTime) {
      return item;
    }

    const departDate = item.departureTime.slice(0, 10).replaceAll('-', '');
    const key = `${item.trainNumber.trim().toUpperCase()}::${departDate}`;
    if (!requestCache.has(key)) {
      requestCache.set(key, proxyTrainStopTime({
        TrainNumber: item.trainNumber.trim().toUpperCase(),
        DepartDate: departDate,
      }) as Promise<TrainStopTimeResponse>);
    }

    return enrichOrderItemArrivalTime(item, requestCache.get(key)!);
  });
}

async function initializeOrderCenter(sessionId: string) {
  await requestRail12306Json<unknown>(sessionId, '/otn/login/conf', {
    method: 'POST',
    headers: {
      Referer: 'https://kyfw.12306.cn/otn/view/index.html',
      Origin: 'https://kyfw.12306.cn',
    },
    body: formEncode({ _json_att: '' }),
  });

  await requestRail12306Json<unknown>(sessionId, '/otn/index/initMy12306Api', {
    method: 'POST',
    headers: {
      Referer: 'https://kyfw.12306.cn/otn/view/index.html',
      Origin: 'https://kyfw.12306.cn',
    },
    body: formEncode({ _json_att: '' }),
  });
}

function normalizeOrderTickets(response: QueryMyOrderResponse) {
  const orders = response.data?.OrderDTODataList ?? [];
  const items: Import12306OrderItem[] = [];

  for (const order of orders) {
    for (const ticket of order.tickets ?? []) {
      const status = ticket.ticket_status_name?.trim() ?? '';
      const departureTime = normalizeDate(ticket.start_train_date_page);
      const arrivalTime = extractDirectArrivalTime(order, ticket, departureTime);
      const ticketPriceText = resolveTicketPriceText(order, ticket);
      const passengerName =
        ticket.passengerDTO?.passenger_name?.trim()
        || ticket.passenger_name?.trim()
        || ticket.passenger_name_page?.trim()
        || ticket.passenger_name_all?.trim()
        || null;

      items.push({
        orderNumber: order.sequence_no,
        orderDate: normalizeDate(order.order_date),
        passengerName,
        trainNumber: ticket.stationTrainDTO?.station_train_code?.trim() || order.train_code_page?.trim() || '',
        departureStation: ticket.stationTrainDTO?.from_station_name?.trim() || '',
        arrivalStation: ticket.stationTrainDTO?.to_station_name?.trim() || '',
        departureTime,
        arrivalTime,
        durationMinutes: computeDurationMinutes(departureTime, arrivalTime),
        seatTypeName: ticket.seat_type_name?.trim() || '',
        coachNumber: ticket.coach_name?.trim() || null,
        seatNumber: ticket.seat_name?.trim() || ticket.seat_no?.trim() || null,
        ticketPriceText,
        ticketPrice: parsePriceFen(ticketPriceText, ticket.ticket_price ?? null),
        status,
      });
    }
  }

  return items.filter((item) =>
    item.orderNumber && item.trainNumber && item.departureStation && item.arrivalStation,
  );
}

async function queryOrderPage(
  sessionId: string,
  options: {
    startDate: string;
    endDate: string;
    pageIndex: number;
    pageSize: number;
  },
) {
  const data = await requestRail12306Json<QueryMyOrderResponse>(sessionId, '/otn/queryOrder/queryMyOrder', {
    method: 'POST',
    headers: {
      Referer: 'https://kyfw.12306.cn/otn/view/order_center.html',
      Origin: 'https://kyfw.12306.cn',
    },
    body: formEncode({
      come_from_flag: 'my_order',
      pageIndex: String(options.pageIndex),
      pageSize: String(options.pageSize),
      query_where: 'G',
      queryStartDate: options.startDate,
      queryEndDate: options.endDate,
      queryType: '1',
      sequeue_train_name: '',
    }),
  });

  if (!data.status || data.httpstatus !== 200) {
    throw new HttpError(502, data.messages?.join('，') || '12306 订单查询失败', {
      httpstatus: data.httpstatus,
      messages: data.messages,
    });
  }

  return data;
}

export async function import12306Orders(options: {
  sessionId: string;
  startDate: string;
  endDate: string;
  pageSize?: number;
  maxPages?: number;
}): Promise<Import12306OrdersResult> {
  if (!isRail12306SessionAuthenticated(options.sessionId)) {
    throw new HttpError(401, '12306 登录会话尚未完成短信验证，请重新发送验证码后再试');
  }

  await initializeOrderCenter(options.sessionId);

  const pageSize = Math.max(1, Math.min(options.pageSize ?? 15, 50));
  const maxPages = Math.max(1, Math.min(options.maxPages ?? 20, 50));

  const firstPage = await queryOrderPage(options.sessionId, {
    startDate: options.startDate,
    endDate: options.endDate,
    pageIndex: 0,
    pageSize,
  });

  const total = parseTotal(firstPage.data?.order_total_number);
  const totalPages = total > 0 ? Math.ceil(total / pageSize) : 1;
  const pageCount = Math.min(totalPages, maxPages);
  const items = normalizeOrderTickets(firstPage);

  for (let pageIndex = 1; pageIndex < pageCount; pageIndex += 1) {
    const nextPage = await queryOrderPage(options.sessionId, {
      startDate: options.startDate,
      endDate: options.endDate,
      pageIndex,
      pageSize,
    });
    items.push(...normalizeOrderTickets(nextPage));
  }

  return {
    total,
    pageCount,
    items: await populateArrivalTimes(items),
  };
}
