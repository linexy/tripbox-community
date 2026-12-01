import { CapacitorHttp } from '@capacitor/core';
import { HttpError } from '@tripbox/shared';

export async function postNativeJson<T>(
  url: string,
  headers: Record<string, string>,
  body: object | string,
  timeout = 15000,
): Promise<T> {
  const response = await CapacitorHttp.post({
    url, headers, data: body, responseType: 'text', disableRedirects: true,
    connectTimeout: 15000, readTimeout: timeout,
  });
  if (response.status < 200 || response.status >= 300) {
    throw new HttpError(response.status, `服务返回 HTTP ${response.status}`);
  }
  // Capacitor may already decode the response when the server declares application/json.
  const payload: unknown = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
  if (!payload || typeof payload !== 'object') throw new Error('服务返回了无效的 JSON 数据');
  return payload as T;
}
