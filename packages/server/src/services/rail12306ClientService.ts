import { config } from '../config.js';
import { HttpError } from '../errors.js';
import {
  createRail12306Session,
  getRail12306Session,
  readRail12306CookieHeader,
  writeRail12306Cookie,
} from './rail12306SessionService.js';

const BASE_URL = 'https://kyfw.12306.cn';
const DEFAULT_ALG_ID = 'LViaqcvRbo';
const REQUEST_TIMEOUT_MS = Math.max(config.requestTimeoutMs, 15000);

const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36',
  Accept: 'application/json, text/javascript, */*; q=0.01',
  'Accept-Language': 'zh-CN,zh;q=0.9',
  'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
  'X-Requested-With': 'XMLHttpRequest',
} as const;

// 供 12306 相关服务共用的 x-www-form-urlencoded 编码工具。
export function formEncode(payload: Record<string, string>) {
  return new URLSearchParams(payload).toString();
}

function readSetCookieHeaders(headers: Headers) {
  const customHeaders = headers as Headers & {
    getSetCookie?: () => string[];
    raw?: () => Record<string, string[]>;
  };

  if (typeof customHeaders.getSetCookie === 'function') {
    return customHeaders.getSetCookie();
  }

  if (typeof customHeaders.raw === 'function') {
    return customHeaders.raw()['set-cookie'] ?? [];
  }

  // 无 getSetCookie 也无 raw 时放弃解析：合并后的 set-cookie 字符串无法可靠拆分
  // （cookie 值与 expires 中都可能出现逗号），手写解析过于脆弱。
  console.warn('[rail12306] 当前运行时不支持读取多条 set-cookie 头，已跳过 cookie 合并');
  return [];
}

function mergeResponseCookies(sessionId: string, headers: Headers) {
  const setCookieHeaders = readSetCookieHeaders(headers);

  for (const cookieLine of setCookieHeaders) {
    const [cookiePair] = cookieLine.split(';');
    const separatorIndex = cookiePair.indexOf('=');
    if (separatorIndex <= 0) {
      continue;
    }

    const key = cookiePair.slice(0, separatorIndex).trim();
    const value = cookiePair.slice(separatorIndex + 1).trim();
    writeRail12306Cookie(sessionId, key, value || null);
  }
}

function createHeaders(sessionId: string, headers?: RequestInit['headers']) {
  const nextHeaders = new Headers(DEFAULT_HEADERS);
  const cookie = readRail12306CookieHeader(sessionId);
  if (cookie) {
    nextHeaders.set('Cookie', cookie);
  }

  if (headers) {
    new Headers(headers).forEach((value, key) => {
      nextHeaders.set(key, value);
    });
  }

  return nextHeaders;
}

export function createRail12306LoginSession() {
  return createRail12306Session().id;
}

export async function requestRail12306Text(
  sessionId: string,
  path: string,
  init: RequestInit = {},
) {
  getRail12306Session(sessionId);

  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: createHeaders(sessionId, init.headers),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  mergeResponseCookies(sessionId, response.headers);
  const text = await response.text();

  return { response, text };
}

export async function requestRail12306Json<T>(
  sessionId: string,
  path: string,
  init: RequestInit = {},
) {
  const { response, text } = await requestRail12306Text(sessionId, path, init);

  if (!response.ok) {
    // details 仅用于服务端日志排查；errorHandler 已不再向客户端透传 5xx 的 details
    //（由并行改动负责），因此这里保留 body 截断内容是安全的。
    throw new HttpError(502, `12306 请求失败: ${response.status}`, {
      path,
      status: response.status,
      body: text.slice(0, 300),
    });
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(502, '12306 返回了非 JSON 响应，请稍后重试', {
      path,
      body: text.slice(0, 300),
    });
  }
}

function extractAlgId(payload: string) {
  const direct = payload.match(/algID=([A-Za-z0-9]+)/);
  if (direct) {
    return direct[1];
  }

  const escaped = payload.match(/algID\\x3d([A-Za-z0-9]+)/);
  return escaped ? escaped[1] : null;
}

async function hasRailDeviceCookie(sessionId: string) {
  return readRail12306CookieHeader(sessionId).includes('RAIL_DEVICEID=');
}

async function fetchRailDeviceId(sessionId: string) {
  const getJsResult = await requestRail12306Text(sessionId, '/otn/HttpZF/GetJS', {
    method: 'GET',
    headers: {
      Accept: '*/*',
      Referer: 'https://kyfw.12306.cn/otn/leftTicket/init',
    },
  });

  const algId = extractAlgId(getJsResult.text) ?? DEFAULT_ALG_ID;
  const params = new URLSearchParams({
    algID: algId,
    hashCode: 'lcDbed2Mzz_ujxMm4wqJJGdtpwewNfaD9ls9fevDi7s',
    FMQw: '1',
    q4f3: 'zh-CN',
    VySQ: 'FGHsTPLNUtnxKqG7cFTyIU0TP2MHNCET',
    VPIf: '1',
    custID: '133',
    VEek: 'unknown',
    dzuS: '0',
    yD16: '0',
    EOQP: '4902a61a235fbb59700072139347967d',
    lEnu: '3232235777',
    jp76: '22c403d29cd09c89fdb5ff4f63770421',
    hAqN: 'Win32',
    platform: 'WEB',
    ks0Q: 'd22ca0b81584fbea62237b14bd04c866',
    TeRS: '1080x1920',
    tOHY: '24xx1080x1920',
    Fvje: 'i1l1o1s1',
    q5aJ: '-8',
    wNLf: '99115dfb07133750ba677d055874de87',
    '0aew':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36',
    E3gR: '193e1e48dda80e6170a08ad4ab99686d',
    timestamp: Date.now().toString(),
  });

  const logDeviceResult = await requestRail12306Text(sessionId, `/otn/HttpZF/logdevice?${params.toString()}`, {
    method: 'GET',
    headers: {
      Accept: '*/*',
      Referer: 'https://kyfw.12306.cn/otn/leftTicket/init',
      Origin: 'https://kyfw.12306.cn',
    },
  });

  try {
    const payload = JSON.parse(logDeviceResult.text) as { dfp?: string };
    return payload.dfp ?? null;
  } catch {
    const match = logDeviceResult.text.match(/"dfp":"(.*?)"/);
    return match ? match[1] : null;
  }
}

export async function ensureRail12306Device(sessionId: string) {
  if (await hasRailDeviceCookie(sessionId)) {
    return;
  }

  const dfp = await fetchRailDeviceId(sessionId);
  if (!dfp) {
    return;
  }

  const expirationTs = Date.now() + 1000 * 60 * 60 * 24 * 365;
  writeRail12306Cookie(sessionId, 'RAIL_DEVICEID', dfp);
  writeRail12306Cookie(sessionId, 'RAIL_EXPIRATION', String(Math.floor(expirationTs / 1000)));
}
