import { createCachedRequest } from './requestCache';
import { isAndroidNative } from '../utils/platform';
import { getApiRequestBase, requireApiRequestBase } from './apiRequestBase';

/** 出发大屏中的车次信息 */
export interface StationTrainInfo {
  trainNo: string;
  checkingPort: string;
  waitingState: string;
}

/** 到达大屏中的车次信息 */
export interface ArrivalTrainInfo {
  trainNo: string;
  arrivalState: string;
}

const API_URL = import.meta.env.DEV
  ? '/ctrip-api/soa2/24635/getScreenStationData'
  : '/api/v1/proxy/stationScreen';

const CTRIP_HEADERS: Record<string, string> = {
  'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
  'cver': '1.0',
  'lang': '01',
  'sid': '8888',
  'syscode': '09',
};

/** 构造大屏请求的 URL 与请求头(生产走服务端代理,需带鉴权) */
async function buildScreenRequest(): Promise<{ url: string; headers: Record<string, string> }> {
  if (import.meta.env.DEV) {
    return { url: API_URL, headers: { ...CTRIP_HEADERS } };
  }

  const base = isAndroidNative() ? await requireApiRequestBase() : await getApiRequestBase();
  return {
    url: `${base.baseUrl}${API_URL}`,
    headers: { ...CTRIP_HEADERS, ...base.headers },
  };
}

/**
 * 获取出发大屏 (screenFlag=0)
 */
async function requestStationScreen(stationName: string): Promise<StationTrainInfo[]> {
  const body = new URLSearchParams();
  body.append('stationName', stationName);
  body.append('screenFlag', '0');

  const { url, headers } = await buildScreenRequest();
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: body.toString(),
  });

  if (!res.ok) throw new Error(`API error: ${res.status}`);

  const data = await res.json();
  const screens = data.stationWaitingScreens ?? [];

  return screens.map((item: Record<string, unknown>) => ({
    trainNo: (item.trainNo as string) || '',
    checkingPort: (item.checkingPort as string) || '',
    waitingState: (item.waitingState as string) || '准点',
  }));
}

/**
 * 获取到达大屏 (screenFlag=1)
 */
async function requestArrivalScreen(stationName: string): Promise<ArrivalTrainInfo[]> {
  const body = new URLSearchParams();
  body.append('stationName', stationName);
  body.append('screenFlag', '1');

  const { url, headers } = await buildScreenRequest();
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: body.toString(),
  });

  if (!res.ok) throw new Error(`API error: ${res.status}`);

  const data = await res.json();
  const screens = data.stationArrivalScreens ?? [];

  return screens.map((item: Record<string, unknown>) => ({
    trainNo: (item.trainNo as string) || '',
    arrivalState: (item.arrivalState as string) || '正点',
  }));
}

function buildStationNameCandidates(stationName: string) {
  const normalized = stationName.trim();
  if (!normalized) {
    return [];
  }

  const candidates = [normalized];
  if (!normalized.endsWith('站')) {
    candidates.push(`${normalized}站`);
  }

  if (normalized.endsWith('站')) {
    candidates.push(normalized.replace(/站$/u, ''));
  }

  return Array.from(new Set(candidates));
}

function getStationCacheKey(prefix: string, stationName: string): string {
  return `${prefix}:${stationName.trim().toLowerCase()}`;
}

const fetchStationScreenSingle = createCachedRequest({
  getKey: (stationName: string) => getStationCacheKey('dep', stationName),
  execute: requestStationScreen,
  ttlMs: 60 * 1000,
  failureTtlMs: 20 * 1000,
  maxConcurrency: 4,
});

const fetchArrivalScreenSingle = createCachedRequest({
  getKey: (stationName: string) => getStationCacheKey('arr', stationName),
  execute: requestArrivalScreen,
  ttlMs: 60 * 1000,
  failureTtlMs: 20 * 1000,
  maxConcurrency: 4,
});

export async function fetchStationScreen(stationName: string): Promise<StationTrainInfo[]> {
  const candidates = buildStationNameCandidates(stationName);
  let lastError: unknown = null;

  for (const candidate of candidates) {
    try {
      const result = await fetchStationScreenSingle(candidate);
      if (result.length > 0) {
        return result;
      }
    } catch (error) {
      lastError = error;
    }
  }

  if (lastError) {
    throw lastError;
  }

  return [];
}

export async function fetchArrivalScreen(stationName: string): Promise<ArrivalTrainInfo[]> {
  const candidates = buildStationNameCandidates(stationName);
  let lastError: unknown = null;

  for (const candidate of candidates) {
    try {
      const result = await fetchArrivalScreenSingle(candidate);
      if (result.length > 0) {
        return result;
      }
    } catch (error) {
      lastError = error;
    }
  }

  if (lastError) {
    throw lastError;
  }

  return [];
}
