import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { sendRailSms, verifyRailSms } from '@tripbox/shared';
import {
  createRail12306LoginSession,
  ensureRail12306Device,
  formEncode,
  requestRail12306Json,
} from './rail12306ClientService.js';
import {
  clearRail12306Session,
  invalidateRail12306SessionAuthentication,
  isRail12306SessionAuthenticated,
  markRail12306SessionAuthenticated,
  setRail12306SessionUsername,
} from './rail12306SessionService.js';

interface CheckUserResponse {
  status?: boolean;
  httpstatus?: number;
  data?: {
    flag?: boolean;
  };
  messages?: string[];
}

export interface Rail12306SmsCodeResult {
  sessionId: string;
  message: string;
  accountLabel: string;
}

export interface Rail12306LoginResult {
  username: string;
  message: string;
}

// 单账号登录流程互斥：并发调用排队串行执行，避免同一账号的短信/登录请求互相干扰。
let loginFlowLock: Promise<unknown> = Promise.resolve();

function withLoginFlowLock<T>(task: () => Promise<T>): Promise<T> {
  const result = loginFlowLock.then(task, task);
  loginFlowLock = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function requireRail12306Credentials() {
  const username = config.rail12306Username;
  const password = config.rail12306Password;
  const identity = config.rail12306Identity;

  if (!username || !password || !identity) {
    throw new HttpError(503, '服务器未完成 12306 短信登录配置，请先在 .env 中填写账号、密码和证件尾号');
  }

  return { username, password, identity };
}

export function requestRail12306SmsCode() {
  return withLoginFlowLock(() => requestRail12306SmsCodeInternal());
}

async function requestRail12306SmsCodeInternal() {
  const { username, identity } = requireRail12306Credentials();
  const sessionId = createRail12306LoginSession();

  try {
    setRail12306SessionUsername(sessionId, username);
    await ensureRail12306Device(sessionId);

    const result = await sendRailSms((path, init) => requestRail12306Json(sessionId, path, init), username, identity);
    return { ...result, sessionId } satisfies Rail12306SmsCodeResult;
  } catch (error) {
    clearRail12306Session(sessionId);
    throw error;
  }
}

export function loginRail12306WithSmsCode(sessionId: string, smsCode: string) {
  return withLoginFlowLock(() => loginRail12306WithSmsCodeInternal(sessionId, smsCode));
}

async function loginRail12306WithSmsCodeInternal(sessionId: string, smsCode: string) {
  const { username, password } = requireRail12306Credentials();
  const loginResult = await verifyRailSms((path, init) => requestRail12306Json(sessionId, path, init), username, password, smsCode);
  setRail12306SessionUsername(sessionId, loginResult.username);
  markRail12306SessionAuthenticated(sessionId, true);
  return loginResult satisfies Rail12306LoginResult;
}

export async function ensureRail12306AuthenticatedSession(sessionId: string) {
  if (!isRail12306SessionAuthenticated(sessionId)) {
    throw new HttpError(401, '12306 登录会话尚未完成短信验证，请重新发送短信验证码');
  }

  try {
    const payload = await requestRail12306Json<CheckUserResponse>(sessionId, '/otn/login/checkUser', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Referer: 'https://kyfw.12306.cn/otn/view/index.html',
        Origin: 'https://kyfw.12306.cn',
      },
      body: formEncode({ _json_att: '' }),
    });

    const isValid = payload.status !== false && payload.httpstatus === 200 && payload.data?.flag !== false;
    if (!isValid) {
      invalidateRail12306SessionAuthentication(sessionId);
      throw new HttpError(401, payload.messages?.join('，') || '12306 登录状态已失效，请重新发送短信验证码');
    }
  } catch (error) {
    if (error instanceof HttpError && error.statusCode === 401) {
      throw error;
    }

    if (error instanceof HttpError && error.statusCode === 502) {
      return;
    }

    throw error;
  }
}
