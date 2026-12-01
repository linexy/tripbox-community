/** 同步元数据 - 所有可同步记录继承 */
export interface SyncMeta {
  /** UUID v7 (时间可排序) */
  id: string;
  createdAt: string;
  updatedAt: string;
  /** 软删除时间戳，null 表示未删除 */
  deletedAt: string | null;
  /** 单调递增版本号，用于增量同步 */
  syncVersion: number;
  /** 来源设备标识 */
  deviceId: string;
}

/** 车票类型 */
export type TicketType = 'train' | 'flight';

/** 车次类型 - 根据车次号首字母判断 */
export type TrainCategory =
  | 'G'
  | 'D'
  | 'C'
  | 'Z'
  | 'T'
  | 'K'
  | 'L'
  | 'S'
  | 'Y'
  | 'other';

/** 火车座位类型，保留原始文本 */
export type TrainSeatType = string;

/** 飞机舱位类型，保留原始文本 */
export type FlightCabinClass = string;

/** 车票数据来源 */
export type TicketSource = 'manual' | 'ocr' | '12306_sync' | 'import';

/** 火车票 */
export interface TrainTicket extends SyncMeta {
  type: 'train';
  trainNumber: string;
  trainCategory: TrainCategory;
  trainType: string | null;
  departureStation: string;
  arrivalStation: string;
  departureStationCode: string | null;
  arrivalStationCode: string | null;
  departureTime: string | null;
  arrivalTime: string | null;
  durationMinutes: number | null;
  distance: number | null;
  seatType: TrainSeatType;
  coachNumber: string | null;
  seatNumber: string | null;
  ticketPrice: number | null;
  orderNumber: string | null;
  checkingPort: string | null;
  source: TicketSource;
  notes: string | null;
  tags: string[];
}

/** 飞机票 */
export interface FlightTicket extends SyncMeta {
  type: 'flight';
  flightNumber: string;
  airline: string;
  airlineIata: string | null;
  departureAirport: string;
  arrivalAirport: string;
  departureAirportIata: string | null;
  arrivalAirportIata: string | null;
  departureCity: string;
  arrivalCity: string;
  departureTime: string;
  arrivalTime: string;
  durationMinutes: number;
  distance: number | null;
  cabinClass: FlightCabinClass;
  seatNumber: string | null;
  flightType: string | null;
  tailNumber: string | null;
  flightAge: number | null;
  departureTerminal: string | null;
  arrivalTerminal: string | null;
  ticketPrice: number | null;
  bookingReference: string | null;
  source: TicketSource;
  notes: string | null;
  tags: string[];
}

/** 车票联合类型 */
export type Ticket = TrainTicket | FlightTicket;
