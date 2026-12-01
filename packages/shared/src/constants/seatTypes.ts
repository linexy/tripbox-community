import type { TrainCategory } from '../types/ticket';

/** 火车座位类型中文标签 */
export const TRAIN_SEAT_LABELS: Record<string, string> = {
  business_class: '商务座',
  first_class: '一等座',
  second_class: '二等座',
  premium_soft_sleeper: '高级软卧',
  soft_sleeper: '软卧',
  hard_sleeper: '硬卧',
  dong_sleeper: '动卧',
  soft_seat: '软座',
  hard_seat: '硬座',
  no_seat: '无座',
  other: '其他',
};

/** 飞机舱位类型中文标签 */
export const FLIGHT_CABIN_LABELS: Record<string, string> = {
  economy: '经济舱',
  premium_economy: '超级经济舱',
  business: '公务舱',
  first: '头等舱',
};

export function formatTrainSeatType(value: string) {
  return Object.hasOwn(TRAIN_SEAT_LABELS, value) ? TRAIN_SEAT_LABELS[value] : value;
}

export function formatFlightCabinClass(value: string) {
  return Object.hasOwn(FLIGHT_CABIN_LABELS, value) ? FLIGHT_CABIN_LABELS[value] : value;
}

/** 车次类型中文标签 */
export const TRAIN_CATEGORY_LABELS: Record<TrainCategory, string> = {
  G: '高铁',
  D: '动车',
  C: '城际',
  Z: '直达',
  T: '特快',
  K: '快速',
  L: '临客',
  S: '市域',
  Y: '旅游',
  other: '普通',
};

/** 车次类型主题色 */
export const TRAIN_CATEGORY_COLORS: Record<TrainCategory, string> = {
  G: '#e53935',
  D: '#1e88e5',
  C: '#43a047',
  Z: '#8e24aa',
  T: '#f4511e',
  K: '#00897b',
  L: '#6d4c41',
  S: '#546e7a',
  Y: '#fdd835',
  other: '#757575',
};
