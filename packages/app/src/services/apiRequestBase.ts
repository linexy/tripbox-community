import type { AppUserSettings } from '../db/database';
import { readUserSettings } from '../db/repositories/settingsRepo';

export interface ApiRequestBase {
  /** 已配置的服务器地址(去尾部斜杠),未配置时为空串表示同源相对路径 */
  baseUrl: string;
  /** 含 Authorization 的请求头,未配置令牌时为空对象 */
  headers: Record<string, string>;
}

export interface RequiredApiContext {
  serverUrl: string;
  baseUrl: string;
  authToken: string;
  deviceId: string;
  headers: Record<string, string>;
  settings: AppUserSettings;
}

interface RequireApiRequestBaseOptions {
  missingConfigMessage?: string;
  missingServerMessage?: string;
  missingTokenMessage?: string;
  requireDeviceId?: boolean;
  missingDeviceIdMessage?: string;
  extraHeaders?: Record<string, string>;
}

/**
 * 读取服务器地址与鉴权令牌,供调用需要鉴权的服务端 API(如 /api/v1/proxy/*)使用。
 */
export async function getApiRequestBase(): Promise<ApiRequestBase> {
  const settings = await readUserSettings();
  const baseUrl = settings.serverUrl?.trim().replace(/\/+$/, '') ?? '';
  const authToken = settings.authToken?.trim() ?? '';

  const headers: Record<string, string> = {};
  if (authToken) {
    headers.authorization = `Bearer ${authToken}`;
  }

  return { baseUrl, headers };
}

/**
 * 读取并强制校验同步服务器与认证令牌，构造带前缀的 API 基础路径与请求头。
 */
export async function requireApiRequestBase(
  pathPrefix = '',
  options: RequireApiRequestBaseOptions = {},
): Promise<RequiredApiContext> {
  const settings = await readUserSettings();
  const serverUrl = settings.serverUrl?.trim().replace(/\/+$/, '') ?? '';
  const authToken = settings.authToken?.trim() ?? '';
  const deviceId = settings.deviceId?.trim() ?? '';

  if (!serverUrl && options.missingServerMessage) {
    throw new Error(options.missingServerMessage);
  }
  if (!authToken && options.missingTokenMessage) {
    throw new Error(options.missingTokenMessage);
  }
  if (!serverUrl || !authToken) {
    throw new Error(options.missingConfigMessage ?? '请先在设置中配置同步服务器和认证 Token');
  }
  if (options.requireDeviceId && !deviceId) {
    throw new Error(options.missingDeviceIdMessage ?? '当前设备标识缺失，请重新打开应用后重试');
  }

  return {
    serverUrl,
    baseUrl: `${serverUrl}${pathPrefix}`,
    authToken,
    deviceId,
    headers: {
      authorization: `Bearer ${authToken}`,
      'content-type': 'application/json',
      ...options.extraHeaders,
    },
    settings,
  };
}

export async function readApiErrorPayload<T = { message?: string }>(response: Response): Promise<T | null> {
  try {
    return await response.json() as T;
  } catch {
    return null;
  }
}

export async function readApiErrorMessage(response: Response, fallbackMessage: string): Promise<string> {
  const payload = await readApiErrorPayload<{ message?: string }>(response);
  return payload?.message || fallbackMessage;
}
