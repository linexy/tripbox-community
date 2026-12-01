const TIMEZONE = 'Asia/Shanghai';

const dateKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const dateTimeKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const weekdayFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TIMEZONE,
  weekday: 'short',
});

const dateCNFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: TIMEZONE,
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  weekday: 'short',
});

const shortDateCNFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: TIMEZONE,
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
});

const timeCNFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const dateTimeCNFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: TIMEZONE,
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function getDatePartsInTimezone(date: Date): { year: string; month: string; day: string } {
  const parts = dateKeyFormatter.formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;

  if (!year || !month || !day) {
    throw new Error('无法解析日期');
  }

  return { year, month, day };
}

function getDateTimePartsInTimezone(date: Date): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
} {
  const parts = dateTimeKeyFormatter.formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value;

  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  const hour = pick('hour');
  const minute = pick('minute');
  const second = pick('second');

  if (!year || !month || !day || !hour || !minute || !second) {
    throw new Error('无法解析日期');
  }

  return { year, month, day, hour, minute, second };
}

/**
 * 格式化日期为中文格式: 2026年3月15日 周日
 */
export function formatDateCN(dateStr: string): string {
  return dateCNFormatter.format(new Date(dateStr));
}

/**
 * 格式化日期为紧凑中文格式: 03-15 周日
 */
export function formatShortDateCN(dateStr: string): string {
  const parts = shortDateCNFormatter.formatToParts(new Date(dateStr));

  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  const day = parts.find((part) => part.type === 'day')?.value ?? '';
  const weekday = parts.find((part) => part.type === 'weekday')?.value ?? '';
  return `${month}-${day} ${weekday}`.trim();
}

/**
 * 格式化时间: 08:00
 */
export function formatTimeCN(dateStr: string): string {
  return timeCNFormatter.format(new Date(dateStr));
}

/**
 * 格式化日期时间: 2026年3月15日 08:00
 */
export function formatDateTimeCN(dateStr: string): string {
  return dateTimeCNFormatter.format(new Date(dateStr));
}

/**
 * 格式化时长: 2h30m (纯分钟显示为 45m,整小时显示为 2h)
 */
export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return '0m';
  }
  const totalMinutes = Math.round(minutes);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h${mins}m`;
}

/**
 * 格式化价格: ¥553 / ¥553.5 / ¥553.05 / ¥-12.5 (负数保留符号)
 * @param priceFen 价格 (分)
 */
export function formatPrice(priceFen: number): string {
  if (!Number.isFinite(priceFen)) {
    return '¥0';
  }
  const roundedFen = Math.round(priceFen);
  const sign = roundedFen < 0 ? '-' : '';
  const absFen = Math.abs(roundedFen);
  const yuan = Math.trunc(absFen / 100);
  const fraction = absFen % 100;

  if (fraction === 0) {
    return `¥${sign}${yuan}`;
  }

  if (fraction % 10 === 0) {
    return `¥${sign}${yuan}.${fraction / 10}`;
  }

  return `¥${sign}${yuan}.${String(fraction).padStart(2, '0')}`;
}

/**
 * 获取当前中国标准时间 ISO 字符串 (带 +08:00 偏移)
 */
export function nowCST(): string {
  const { year, month, day, hour, minute, second } = getDateTimePartsInTimezone(new Date());
  return `${year}-${month}-${day}T${hour}:${minute}:${second}+08:00`;
}

/**
 * 获取日期在中国时区下的日期键: 2026-03-18
 */
export function getDateKeyCN(dateStr: string): string {
  const { year, month, day } = getDatePartsInTimezone(new Date(dateStr));
  return `${year}-${month}-${day}`;
}

/**
 * 获取当前中国时区下的日期键: 2026-03-18
 */
export function getCurrentDateKeyCN(): string {
  const { year, month, day } = getDatePartsInTimezone(new Date());
  return `${year}-${month}-${day}`;
}

/**
 * 获取日期在中国时区下的年份
 */
export function getYearCN(dateStr: string): number {
  return Number(getDatePartsInTimezone(new Date(dateStr)).year);
}

/**
 * 获取当前中国时区下的年份
 */
export function getCurrentYearCN(): number {
  return Number(getDatePartsInTimezone(new Date()).year);
}

/**
 * 获取日期在中国时区下的月份 (1-12)
 */
export function getMonthCN(dateStr: string): number {
  return Number(getDatePartsInTimezone(new Date(dateStr)).month);
}

/**
 * 获取日期在中国时区下的小时 (0-23)
 */
export function getHourCN(dateStr: string): number {
  return Number(getDateTimePartsInTimezone(new Date(dateStr)).hour);
}

/**
 * 获取日期在中国时区下的星期 (0=周日, 1=周一, ..., 6=周六)
 */
export function getWeekdayCN(dateStr: string): number {
  const weekday = weekdayFormatter
    .formatToParts(new Date(dateStr))
    .find((part) => part.type === 'weekday')?.value;
  const index = weekday != null ? WEEKDAY_INDEX[weekday] : undefined;

  if (index === undefined) {
    throw new Error('无法解析日期');
  }

  return index;
}

/**
 * 判断日期是否为今天 (中国时区)
 */
export function isToday(dateStr: string): boolean {
  return getDateKeyCN(dateStr) === getCurrentDateKeyCN();
}

/**
 * 判断日期是否在未来 (中国时区)
 */
export function isFuture(dateStr: string): boolean {
  return new Date(dateStr).getTime() > Date.now();
}
