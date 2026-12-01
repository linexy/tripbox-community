import { registerPlugin } from '@capacitor/core';
import { getDateKeyCN, readRailOrders, type RailRequest } from '@tripbox/shared';
import { isAndroidNative } from '../utils/platform';
import { requestCtrip } from './ctripService';

export interface RailConfig { username: string; password: string; identity: string }
export interface OcrConfig { endpoint: string; apiKey: string; model: string }
type LocalConfig = { rail: RailConfig; ocr: OcrConfig };
interface RailSession { id: string; username: string; authenticated: boolean }

export const localServices = registerPlugin<{
  getConfig<K extends keyof LocalConfig>(options: { name: K }): Promise<Partial<LocalConfig[K]>>;
  saveConfig<K extends keyof LocalConfig>(options: { name: K; value: LocalConfig[K] | null }): Promise<void>;
  startRailSession(): Promise<RailSession>;
  railStatus(options: { id: string }): Promise<RailSession>;
  railRequest<T>(options: { id: string; path: string; referer?: string; body?: string }): Promise<T>;
}>('LocalServices');

export async function getLocalRailConfig() {
  if (!isAndroidNative()) return null;
  const { username, password, identity } = await localServices.getConfig({ name: 'rail' });
  return username && password && identity ? { username, password, identity } : null;
}

export function railRequestFor(id: string): RailRequest {
  return (target, init) => {
    // Keep login fields in the POST body on Android, including during network errors.
    const [path, query] = target.split('?');
    return localServices.railRequest({ id, path, referer: init.headers?.Referer, body: init.body ?? query });
  };
}

export async function readLocalOrders(id: string) {
  const request = railRequestFor(id);
  const status = await request<{ httpstatus?: number; data?: { flag?: boolean } }>('/otn/login/checkUser', {
    method: 'POST', body: '_json_att=',
  });
  if (status.httpstatus !== 200 || !status.data?.flag) {
    throw new Error('12306 登录状态已失效，请重新发送短信验证码');
  }
  return readRailOrders(request, query => requestCtrip('trainStopTime', query), {
    startDate: getDateKeyCN(new Date(Date.now() - 30 * 86400000).toISOString()),
    endDate: getDateKeyCN(new Date().toISOString()),
  });
}
