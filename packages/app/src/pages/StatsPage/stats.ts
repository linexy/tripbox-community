import {
  TRAIN_CATEGORY_LABELS,
  getCurrentYearCN,
  getHourCN,
  getMonthCN,
  getWeekdayCN,
  getYearCN,
  type Ticket,
} from '@tripbox/shared';

// --------------- Types ---------------

export interface StatsRankItem {
  label: string;
  count: number;
  share: number;
  color?: string;
}

export interface MonthlyStatsItem {
  month: number;
  trainCount: number;
  flightCount: number;
  totalCount: number;
  trainPrice: number;
  flightPrice: number;
}

export interface YearlyStatsItem {
  year: number;
  trainCount: number;
  flightCount: number;
  totalCount: number;
  trainPrice: number;
  flightPrice: number;
}

export interface WeekdayStatsItem {
  day: number; // 0=Sun, 1=Mon, ..., 6=Sat
  label: string;
  count: number;
}

export interface HourlyStatsItem {
  hour: number;
  count: number;
}

export const ALL_STATS_KEY = 'all';

export type StatsYearValue = number | typeof ALL_STATS_KEY;

export interface TicketStatsSnapshot {
  // Overview
  totalCount: number;
  trainCount: number;
  flightCount: number;
  totalPrice: number;
  totalDistance: number;
  totalDuration: number;
  activeMonths: number;

  // Charts data
  monthly: MonthlyStatsItem[];
  yearly: YearlyStatsItem[];
  trainTypeDistribution: StatsRankItem[];
  topRoutes: StatsRankItem[];
  topLocations: StatsRankItem[];
  weekday: WeekdayStatsItem[];
  hourly: HourlyStatsItem[];
  airlineDistribution: StatsRankItem[];
  trainCategoryDistribution: StatsRankItem[];
}

export interface TicketStatsWorkerPayload {
  availableYears: StatsYearValue[];
  selectedYear: StatsYearValue;
  stats: TicketStatsSnapshot;
}

// --------------- Helpers ---------------

const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function getTicketYear(ticket: Ticket) {
  if (!ticket.departureTime) return null;
  try {
    return getYearCN(ticket.departureTime);
  } catch {
    return null;
  }
}

function addCount(map: Map<string, number>, label: string) {
  if (!label.trim()) {
    return;
  }
  map.set(label, (map.get(label) ?? 0) + 1);
}

function buildRankedItems(
  source: Map<string, number>,
  total: number,
  limit?: number,
  colorFn?: (label: string, index: number) => string,
): StatsRankItem[] {
  const sortedItems = [...source.entries()]
    .map(([label, count]) => ({ label, count, share: total > 0 ? count / total : 0 }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh-CN'))
  const limitedItems = typeof limit === 'number' ? sortedItems.slice(0, limit) : sortedItems;

  return limitedItems
    .map((item, index) => ({
      ...item,
      color: colorFn?.(item.label, index),
    }));
}

function getRouteLabel(ticket: Ticket) {
  if (ticket.type === 'train') {
    return `${ticket.departureStation} → ${ticket.arrivalStation}`;
  }
  return `${ticket.departureCity || ticket.departureAirport} → ${ticket.arrivalCity || ticket.arrivalAirport}`;
}

const DIRECT_CONTROLLED_CITY_PREFIXES = ['北京', '上海', '天津', '重庆', '香港', '澳门'];

function normalizeTrainStationToCity(stationName: string) {
  const normalized = stationName.trim().replace(/\s+/g, '').replace(/站$/u, '');
  if (!normalized) {
    return stationName.trim();
  }

  const directControlledCity = DIRECT_CONTROLLED_CITY_PREFIXES.find((city) => normalized.startsWith(city));
  if (directControlledCity) {
    return directControlledCity;
  }

  const cityIndex = normalized.indexOf('市');
  if (cityIndex >= 1 && cityIndex <= 3) {
    return normalized.slice(0, cityIndex);
  }

  const directionMatch = /^(.*?)(东|西|南|北)$/u.exec(normalized);
  if (directionMatch && directionMatch[1].length >= 2) {
    return directionMatch[1];
  }

  return normalized;
}

function getLocationLabel(ticket: Ticket, kind: 'departure' | 'arrival') {
  if (ticket.type === 'train') {
    const stationName = kind === 'departure' ? ticket.departureStation : ticket.arrivalStation;
    return normalizeTrainStationToCity(stationName);
  }

  if (kind === 'departure') {
    return ticket.departureCity || ticket.departureAirport;
  }

  return ticket.arrivalCity || ticket.arrivalAirport;
}

// Predefined palette for charts
const CHART_PALETTE = [
  '#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6',
  '#ec4899', '#06b6d4', '#f97316', '#6366f1', '#14b8a6',
  '#e11d48', '#84cc16', '#a855f7', '#0ea5e9', '#d946ef',
];

// --------------- Main ---------------

export function getAvailableStatsYears(tickets: Ticket[]) {
  const years = new Set<number>([getCurrentYearCN()]);
  for (const ticket of tickets) {
    const year = getTicketYear(ticket);
    if (year !== null) years.add(year);
  }
  return [ALL_STATS_KEY, ...[...years].sort((a, b) => b - a)] satisfies StatsYearValue[];
}

export function buildTicketStats(tickets: Ticket[], year: StatsYearValue): TicketStatsSnapshot {
  // Monthly init
  const monthly: MonthlyStatsItem[] = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    trainCount: 0,
    flightCount: 0,
    totalCount: 0,
    trainPrice: 0,
    flightPrice: 0,
  }));
  const yearlyMap = new Map<number, YearlyStatsItem>();

  // Weekday init
  const weekday: WeekdayStatsItem[] = Array.from({ length: 7 }, (_, i) => ({
    day: i,
    label: WEEKDAY_LABELS[i],
    count: 0,
  }));

  // Hourly init
  const hourly: HourlyStatsItem[] = Array.from({ length: 24 }, (_, i) => ({
    hour: i,
    count: 0,
  }));

  const routeMap = new Map<string, number>();
  const locationMap = new Map<string, number>();
  const trainTypeMap = new Map<string, number>();
  const airlineMap = new Map<string, number>();
  const trainCategoryMap = new Map<string, number>();

  let totalCount = 0;
  let trainCount = 0;
  let flightCount = 0;
  let totalPrice = 0;
  let totalDistance = 0;
  let totalDuration = 0;

  for (const ticket of tickets) {
    if (!ticket.departureTime) continue;

    const ticketYear = getTicketYear(ticket);
    if (year !== ALL_STATS_KEY && ticketYear !== year) continue;

    const departureDate = new Date(ticket.departureTime);
    if (Number.isNaN(departureDate.getTime())) continue;

    totalCount += 1;
    totalPrice += ticket.ticketPrice ?? 0;
    totalDistance += ticket.distance ?? 0;
    totalDuration += ticket.durationMinutes ?? 0;

    const monthIndex = getMonthCN(ticket.departureTime) - 1;
    monthly[monthIndex].totalCount += 1;
    const statsYear = ticketYear ?? getYearCN(ticket.departureTime);
    const yearlyItem = yearlyMap.get(statsYear) ?? {
      year: statsYear,
      trainCount: 0,
      flightCount: 0,
      totalCount: 0,
      trainPrice: 0,
      flightPrice: 0,
    };
    yearlyItem.totalCount += 1;
    yearlyMap.set(statsYear, yearlyItem);

    // Weekday & hourly (Asia/Shanghai)
    weekday[getWeekdayCN(ticket.departureTime)].count += 1;
    hourly[getHourCN(ticket.departureTime)].count += 1;

    // Route & station
    addCount(routeMap, getRouteLabel(ticket));
    addCount(locationMap, getLocationLabel(ticket, 'departure'));
    addCount(locationMap, getLocationLabel(ticket, 'arrival'));

    if (ticket.type === 'train') {
      trainCount += 1;
      monthly[monthIndex].trainCount += 1;
      monthly[monthIndex].trainPrice += ticket.ticketPrice ?? 0;
      yearlyItem.trainCount += 1;
      yearlyItem.trainPrice += ticket.ticketPrice ?? 0;

      // Train type (specific model)
      if (ticket.trainType) {
        addCount(trainTypeMap, ticket.trainType);
      }

      // Train category (G/D/C/Z/T/K)
      const catLabel = TRAIN_CATEGORY_LABELS[ticket.trainCategory] ?? ticket.trainCategory;
      addCount(trainCategoryMap, catLabel);
    } else {
      flightCount += 1;
      monthly[monthIndex].flightCount += 1;
      monthly[monthIndex].flightPrice += ticket.ticketPrice ?? 0;
      yearlyItem.flightCount += 1;
      yearlyItem.flightPrice += ticket.ticketPrice ?? 0;

      // Airline
      if (ticket.airline) {
        addCount(airlineMap, ticket.airline);
      }
    }
  }

  const yearly = [...yearlyMap.values()].sort((a, b) => a.year - b.year);

  return {
    totalCount,
    trainCount,
    flightCount,
    totalPrice,
    totalDistance,
    totalDuration,
    activeMonths: monthly.filter((m) => m.totalCount > 0).length,
    monthly,
    yearly,
    trainTypeDistribution: buildRankedItems(trainTypeMap, trainCount, 10, (_, i) => CHART_PALETTE[i % CHART_PALETTE.length]),
    topRoutes: buildRankedItems(routeMap, totalCount),
    topLocations: buildRankedItems(locationMap, totalCount * 2),
    weekday,
    hourly,
    airlineDistribution: buildRankedItems(airlineMap, flightCount, 10, (_, i) => CHART_PALETTE[i % CHART_PALETTE.length]),
    trainCategoryDistribution: buildRankedItems(trainCategoryMap, trainCount, 10, (_, i) => CHART_PALETTE[i % CHART_PALETTE.length]),
  };
}

export function formatStatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;

  if (hours === 0) {
    return `${mins} min`;
  }

  if (mins === 0) {
    return `${hours} hr`;
  }

  return `${hours} hr ${mins} min`;
}
