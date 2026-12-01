import { createCachedRequest } from './requestCache';
import { requestCtrip } from './ctripService';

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

/**
 * 获取出发大屏 (screenFlag=0)
 */
async function requestStationScreen(stationName: string): Promise<StationTrainInfo[]> {
  const data = await requestCtrip<{ stationWaitingScreens?: Partial<StationTrainInfo>[] }>('stationScreen', {
    stationName, screenFlag: '0',
  });
  const screens = data.stationWaitingScreens ?? [];

  return screens.map((item) => ({
    trainNo: item.trainNo || '',
    checkingPort: item.checkingPort || '',
    waitingState: item.waitingState || '准点',
  }));
}

/**
 * 获取到达大屏 (screenFlag=1)
 */
async function requestArrivalScreen(stationName: string): Promise<ArrivalTrainInfo[]> {
  const data = await requestCtrip<{ stationArrivalScreens?: Partial<ArrivalTrainInfo>[] }>('stationScreen', {
    stationName, screenFlag: '1',
  });
  const screens = data.stationArrivalScreens ?? [];

  return screens.map((item) => ({
    trainNo: item.trainNo || '',
    arrivalState: item.arrivalState || '正点',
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
