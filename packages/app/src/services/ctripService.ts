import { getApiRequestBase } from './apiRequestBase';
import { isAndroidNative } from '../utils/platform';
import { postNativeJson } from './directHttp';

const paths = {
  stationScreen: '/soa2/24635/getScreenStationData',
  trainStopTime: '/soa2/14674/json/getTrainStopTimeInfo',
};

export async function requestCtrip<T>(api: keyof typeof paths, payload: Record<string, string>): Promise<T> {
  const screen = api === 'stationScreen';
  const headers: Record<string, string> = screen
    ? { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8', cver: '1.0', lang: '01', sid: '8888', syscode: '09' }
    : { 'Content-Type': 'application/json' };
  const body = screen ? new URLSearchParams(payload).toString() : JSON.stringify(payload);
  if (isAndroidNative()) {
    return postNativeJson<T>('https://m.ctrip.com/restapi' + paths[api], headers, screen ? body : payload);
  }
  let url = '/ctrip-api' + paths[api];
  if (!import.meta.env.DEV) {
    const base = await getApiRequestBase();
    url = `${base.baseUrl}/api/v1/proxy/${api}`;
    Object.assign(headers, base.headers);
  }
  const response = await fetch(url, { method: 'POST', headers, body });
  if (!response.ok) throw new Error(`列车信息查询失败：HTTP ${response.status}`);
  return response.json();
}
