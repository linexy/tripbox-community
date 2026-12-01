import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { encryptRail12306Password } from './rail12306Crypto.js';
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

const APP_ID = 'otn';

interface CheckLoginVerifyResponse {
  result_code: string;
  result_message: string;
}

interface SmsCodeInternalResponse {
  result_code: string;
  result_message: string;
}

interface LoginResponse {
  result_code?: number;
  result_message?: string;
  uamtk?: string;
}

interface AuthInternalResponse {
  result_code: number;
  result_message: string;
  newapptk?: string;
  apptk?: string;
  username?: string;
}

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

function maskAccount(username: string) {
  if (username.length <= 4) {
    return `${username.slice(0, 1)}***`;
  }

  return `${username.slice(0, 2)}***${username.slice(-2)}`;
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

async function finalizeRail12306Login(sessionId: string) {
  const uamtkPayload = await requestRail12306Json<AuthInternalResponse>(
    sessionId,
    '/passport/web/auth/uamtk-static',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Accept: 'application/json, text/javascript, */*; q=0.01',
        Referer: 'https://kyfw.12306.cn/otn/resources/login.html',
        Origin: 'https://kyfw.12306.cn',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: formEncode({ appid: APP_ID }),
    },
  );

  const token = uamtkPayload.newapptk || uamtkPayload.apptk;
  if (!token) {
    throw new HttpError(502, uamtkPayload.result_message || '12306 登录换票据失败');
  }

  const authPayload = await requestRail12306Json<AuthInternalResponse>(sessionId, '/otn/uamauthclient', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    },
    body: formEncode({ tk: token }),
  });

  if (String(authPayload.result_code) !== '0') {
    throw new HttpError(502, authPayload.result_message || '12306 登录确认失败');
  }

  return {
    username: authPayload.username ?? '未知用户',
    message: authPayload.result_message,
  };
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

    const verifyPayload = await requestRail12306Json<CheckLoginVerifyResponse>(
      sessionId,
      `/passport/web/checkLoginVerify?username=${encodeURIComponent(username)}&appid=${APP_ID}`,
      { method: 'POST' },
    );

    if (verifyPayload.result_code !== undefined && String(verifyPayload.result_code) !== '0') {
      throw new HttpError(
        502,
        `12306 登录预校验失败（result_code=${verifyPayload.result_code}）：${
          verifyPayload.result_message || '请稍后重试或检查账号状态'
        }`,
      );
    }

    const smsPayload = await requestRail12306Json<SmsCodeInternalResponse>(
      sessionId,
      `/passport/web/getMessageCode?appid=${APP_ID}&username=${encodeURIComponent(username)}&castNum=${encodeURIComponent(identity)}`,
      { method: 'POST' },
    );

    const message = smsPayload.result_message || '短信验证码已发送';
    const code = smsPayload.result_code === undefined || smsPayload.result_code === null
      ? ''
      : String(smsPayload.result_code);

    if (code !== '0' && code !== '3' && !message.includes('成功')) {
      throw new HttpError(502, message || '发送短信验证码失败');
    }

    return {
      sessionId,
      message,
      accountLabel: maskAccount(username),
    } satisfies Rail12306SmsCodeResult;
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
  const encryptedPassword = encryptRail12306Password(password);

  const loginPayload = await requestRail12306Json<LoginResponse>(
    sessionId,
    `/passport/web/login?sessionId=&sig=&if_check_slide_passcode_token=&scene=&checkMode=0&randCode=${encodeURIComponent(
      smsCode,
    )}&username=${encodeURIComponent(username)}&password=${encodeURIComponent(encryptedPassword)}&appid=${APP_ID}`,
    {
      method: 'POST',
    },
  );

  if (!loginPayload.uamtk) {
    throw new HttpError(502, loginPayload.result_message || '12306 短信验证登录失败');
  }

  const loginResult = await finalizeRail12306Login(sessionId);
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
