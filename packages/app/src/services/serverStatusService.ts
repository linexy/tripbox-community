import { readUserSettings } from '../db/repositories/settingsRepo';

export interface ServerStatusPayload {
  /** 未携带 token 时服务端可能返回精简信息，以下字段均可能缺失 */
  version?: string;
  name?: string;
  timestamp?: string;
  modules?: string[];
  features?: {
    sync?: boolean;
    ical?: boolean;
    push?: boolean;
    localFirst?: boolean;
  };
  environment?: {
    nodeEnv?: string;
    requestTimeoutMs?: number;
  };
  pushHints?: {
    webPushRequiresOutboundNetwork?: boolean;
    chromiumGatewayHost?: string;
  };
}

export async function fetchServerStatus(serverUrl: string, authToken?: string): Promise<ServerStatusPayload> {
  const normalizedUrl = serverUrl.trim().replace(/\/+$/, '');
  if (!normalizedUrl) {
    throw new Error('请先填写同步服务器地址');
  }

  // 已配置 authToken 时携带 Authorization 头，服务端返回完整信息；否则仅返回精简信息
  let token = authToken?.trim();
  if (!token) {
    try {
      const settings = await readUserSettings();
      token = settings.authToken?.trim() ?? undefined;
    } catch {
      // 设置读取失败时按无 token 处理
    }
  }

  const headers: Record<string, string> = {};
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${normalizedUrl}/api/v1/status`, { headers });
  } catch {
    throw new Error('无法连接到同步服务器，请检查地址、端口或本地服务是否已启动');
  }

  if (!response.ok) {
    throw new Error(`服务器状态检查失败: ${response.status}`);
  }

  const payload = await response.json().catch(() => null) as ServerStatusPayload | null;
  // 字段缺失（精简响应）不视为错误，返回空对象兜底
  return payload ?? {};
}
