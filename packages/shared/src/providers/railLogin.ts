import { HttpError } from './httpError';
import { encryptRail12306Password } from './railPassword';

export type RailRequest = <T>(path: string, init: {
  method: 'POST';
  headers?: Record<string, string>;
  body?: string;
}) => Promise<T>;

export function formEncode(payload: Record<string, string>) {
  return new URLSearchParams(payload).toString();
}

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

function maskAccount(username: string) {
  if (username.length <= 4) {
    return `${username.slice(0, 1)}***`;
  }

  return `${username.slice(0, 2)}***${username.slice(-2)}`;
}

async function finalizeRail12306Login(request: RailRequest) {
  const uamtkPayload = await request<AuthInternalResponse>('/passport/web/auth/uamtk-static',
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

  const authPayload = await request<AuthInternalResponse>('/otn/uamauthclient', {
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

export async function sendRailSms(request: RailRequest, username: string, identity: string) {
  const verifyPayload = await request<CheckLoginVerifyResponse>(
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

  const smsPayload = await request<SmsCodeInternalResponse>(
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
    message,
    accountLabel: maskAccount(username),
  };
}

export async function verifyRailSms(request: RailRequest, username: string, password: string, smsCode: string) {
  const encryptedPassword = encryptRail12306Password(password);

  const query = formEncode({
    sessionId: '', sig: '', if_check_slide_passcode_token: '', scene: '', checkMode: '0',
    randCode: smsCode, username, password: encryptedPassword, appid: APP_ID,
  });
  const loginPayload = await request<LoginResponse>(`/passport/web/login?${query}`, { method: 'POST' });

  if (!loginPayload.uamtk) {
    throw new HttpError(502, loginPayload.result_message || '12306 短信验证登录失败');
  }

  return finalizeRail12306Login(request);
}
