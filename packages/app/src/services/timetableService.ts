import { getDateKeyCN } from '@tripbox/shared';
import { createCachedRequest } from './requestCache';
import { isAndroidNative } from '../utils/platform';
import { getApiRequestBase, requireApiRequestBase } from './apiRequestBase';

/** Ctrip API 返回的经停站数据 */
export interface TrainStop {
  stationNo: number;
  stationName: string;
  arriveTime: string;
  departTime: string;
  stopMinutes: number;
  delayMinutes: number;
  isStart: boolean;
  isEnd: boolean;
}

export interface TrainTimetableResult {
  trainNumber: string;
  stops: TrainStop[];
}

const API_URL = import.meta.env.DEV
  ? '/ctrip-api/soa2/14674/json/getTrainStopTimeInfo'
  : '/api/v1/proxy/trainStopTime';

function getDepartDateInfo(departDate: string | Date) {
  // 使用 Asia/Shanghai 时区取日期键，避免设备本地时区导致日期偏移
  const iso = typeof departDate === 'string' ? departDate : departDate.toISOString();
  const key = getDateKeyCN(iso);
  const requestDate = key.replaceAll('-', '');

  return { key, requestDate };
}

/**
 * 从 Ctrip 获取列车时刻表
 * @param trainNumber 车次号，如 "G6130"
 * @param departDate 出发日期，ISO 字符串或 Date
 */
async function requestTrainTimetable(
  trainNumber: string,
  departDate: string | Date,
): Promise<TrainTimetableResult> {
  const { requestDate } = getDepartDateInfo(departDate);

  let url = API_URL;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (!import.meta.env.DEV) {
    const base = isAndroidNative() ? await requireApiRequestBase() : await getApiRequestBase();
    url = `${base.baseUrl}${API_URL}`;
    Object.assign(headers, base.headers);
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      TrainNumber: trainNumber,
      DepartDate: requestDate,
    }),
  });

  if (!res.ok) throw new Error(`API error: ${res.status}`);

  const data = await res.json();

  if (!data.StopList || data.StopList.length === 0) {
    throw new Error('未找到时刻表数据');
  }

  const stops: TrainStop[] = data.StopList.map(
    (s: Record<string, unknown>, i: number, arr: Record<string, unknown>[]) => ({
      stationNo: parseInt(s.StationNo as string, 10),
      stationName: s.StationName as string,
      arriveTime: s.ArriveTime as string,
      departTime: s.DepartTime as string,
      stopMinutes: parseInt(s.StayWayStationTime as string, 10) || 0,
      delayMinutes: (s.DelayMinutes as number) || 0,
      isStart: i === 0,
      isEnd: i === arr.length - 1,
    }),
  );

  return {
    trainNumber: data.TrainNumber || trainNumber,
    stops,
  };
}

export const fetchTrainTimetable = createCachedRequest({
  getKey: (trainNumber: string, departDate: string | Date) => {
    const { key } = getDepartDateInfo(departDate);
    return `${trainNumber.trim().toUpperCase()}_${key}`;
  },
  execute: requestTrainTimetable,
  ttlMs: 6 * 60 * 60 * 1000,
  failureTtlMs: 2 * 60 * 1000,
  maxConcurrency: 2,
});
