import { config } from '../config.js';
import { HttpError } from '../errors.js';

const CTRIP_STATION_HEADERS: Record<string, string> = {
  'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
  cver: '1.0',
  lang: '01',
  sid: '8888',
  syscode: '09',
};

async function requestJson<T>(url: string, init: RequestInit): Promise<T> {
  let response: Response;

  try {
    response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(config.requestTimeoutMs),
    });
  } catch (error) {
    throw new HttpError(502, '上游服务请求失败', {
      url,
      reason: error instanceof Error ? error.message : String(error),
    });
  }

  if (!response.ok) {
    throw new HttpError(502, `上游服务请求失败: ${response.status}`, {
      url,
      status: response.status,
    });
  }

  try {
    return await response.json() as T;
  } catch (error) {
    throw new HttpError(502, '上游服务返回了无效的 JSON 响应', {
      url,
      reason: error instanceof Error ? error.message : String(error),
    });
  }
}

function readScreenString(value: unknown) {
  return typeof value === 'string' ? value : '';
}

/**
 * 大屏响应白名单透传：仅保留前端 checkingPortService 与列车提醒调度实际使用的字段。
 */
function sanitizeStationScreenPayload(payload: {
  stationWaitingScreens?: unknown;
  stationArrivalScreens?: unknown;
}) {
  const result: {
    stationWaitingScreens?: Array<{ trainNo: string; checkingPort: string; waitingState: string }>;
    stationArrivalScreens?: Array<{ trainNo: string; arrivalState: string }>;
  } = {};

  if (Array.isArray(payload.stationWaitingScreens)) {
    result.stationWaitingScreens = payload.stationWaitingScreens
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .map((item) => ({
        trainNo: readScreenString(item.trainNo),
        checkingPort: readScreenString(item.checkingPort),
        waitingState: readScreenString(item.waitingState),
      }));
  }

  if (Array.isArray(payload.stationArrivalScreens)) {
    result.stationArrivalScreens = payload.stationArrivalScreens
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .map((item) => ({
        trainNo: readScreenString(item.trainNo),
        arrivalState: readScreenString(item.arrivalState),
      }));
  }

  return result;
}

export async function proxyStationScreen(body: string) {
  if (!body.trim()) {
    throw new HttpError(400, 'stationScreen 请求体不能为空');
  }

  const payload = await requestJson<{
    stationWaitingScreens?: unknown;
    stationArrivalScreens?: unknown;
  }>(`${config.ctripBaseUrl}/soa2/24635/getScreenStationData`, {
    method: 'POST',
    headers: CTRIP_STATION_HEADERS,
    body,
  });

  return sanitizeStationScreenPayload(payload);
}

export async function proxyTrainStopTime(payload: { TrainNumber: string; DepartDate: string }) {
  if (!payload.TrainNumber?.trim() || !payload.DepartDate?.trim()) {
    throw new HttpError(400, 'TrainNumber 和 DepartDate 为必填项');
  }

  return requestJson(`${config.ctripBaseUrl}/soa2/14674/json/getTrainStopTimeInfo`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      TrainNumber: payload.TrainNumber,
      DepartDate: payload.DepartDate,
    }),
  });
}
