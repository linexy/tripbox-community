import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from './errors.js';

const PLACEHOLDER_SECRET = 'change-me-to-a-random-string';

function findFirstEnvPath(filename: string) {
  const candidates = [
    path.resolve(process.cwd(), filename),
    path.resolve(process.cwd(), '..', filename),
    path.resolve(process.cwd(), '..', '..', filename),
  ];

  return [...new Set(candidates)].find((candidate) => fs.existsSync(candidate)) ?? null;
}

function applyEnvFile(envPath: string, lockedKeys: Set<string>) {
  const content = fs.readFileSync(envPath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const separatorIndex = trimmed.indexOf('=');
    if (separatorIndex <= 0) {
      continue;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    const rawValue = trimmed.slice(separatorIndex + 1).trim();
    const unquoted = rawValue.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');

    if (lockedKeys.has(key)) {
      continue;
    }

    process.env[key] = unquoted;
  }
}

function loadEnvFiles() {
  const lockedKeys = new Set(Object.keys(process.env));

  const envPath = findFirstEnvPath('.env');
  if (envPath) {
    applyEnvFile(envPath, lockedKeys);
  }

  if (process.env.NODE_ENV?.trim() === 'production') {
    const productionEnvPath = findFirstEnvPath('.env.production');
    if (productionEnvPath) {
      applyEnvFile(productionEnvPath, lockedKeys);
    }
  }
}

loadEnvFiles();

const isProduction = process.env.NODE_ENV?.trim() === 'production';

function readString(name: string, fallback: string) {
  const value = process.env[name]?.trim();
  return value || fallback;
}

function readAuthToken() {
  const value = process.env.AUTH_TOKEN?.trim();

  if (isProduction) {
    if (!value) {
      throw new Error('生产环境必须通过环境变量 AUTH_TOKEN 设置访问令牌，服务拒绝启动');
    }

    if (value === PLACEHOLDER_SECRET) {
      throw new Error(`生产环境 AUTH_TOKEN 不能使用占位符 "${PLACEHOLDER_SECRET}"，请改为随机字符串后重启`);
    }

    return value;
  }

  if (!value || value === PLACEHOLDER_SECRET) {
    return 'dev-token';
  }

  return value;
}

function readIcalToken(authToken: string): string | null {
  const value = process.env.ICAL_TOKEN?.trim();

  if (value && value !== PLACEHOLDER_SECRET) {
    return value;
  }

  if (isProduction) {
    // 生产环境未配置（或使用占位符）时禁用 iCal 订阅，路由层返回 404
    return null;
  }

  // 开发环境回退到 authToken，便于调试
  return authToken;
}

function readOptionalString(name: string) {
  const value = process.env[name]?.trim();
  return value || null;
}

function readStringList(name: string): string[] | null {
  const raw = process.env[name]?.trim();
  if (!raw) {
    return null;
  }

  const items = raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  return items.length > 0 ? items : null;
}

function readNumber(name: string, fallback: number) {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;

  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new HttpError(500, `环境变量 ${name} 配置无效`);
  }

  return value;
}

function readBoolean(name: string, fallback: boolean) {
  const raw = process.env[name]?.trim().toLowerCase();
  if (!raw) {
    return fallback;
  }

  if (['1', 'true', 'yes', 'on'].includes(raw)) {
    return true;
  }

  if (['0', 'false', 'no', 'off'].includes(raw)) {
    return false;
  }

  throw new HttpError(500, `环境变量 ${name} 配置无效`);
}

const authToken = readAuthToken();

export const config = {
  nodeEnv: readString('NODE_ENV', 'development'),
  port: readNumber('SERVER_PORT', isProduction ? 3000 : 3100),
  host: readString('SERVER_HOST', '0.0.0.0'),
  staticDir: readString('STATIC_DIR', './public'),
  authToken,
  icalToken: readIcalToken(authToken),
  corsAllowedOrigins: readStringList('CORS_ALLOWED_ORIGINS'),
  vapidPublicKey: readOptionalString('VAPID_PUBLIC_KEY'),
  vapidPrivateKey: readOptionalString('VAPID_PRIVATE_KEY'),
  vapidEmail: readOptionalString('VAPID_EMAIL'),
  fcmServiceAccountPath: readOptionalString('FCM_SERVICE_ACCOUNT_PATH'),
  fcmServiceAccountJson: readOptionalString('FCM_SERVICE_ACCOUNT_JSON'),
  fcmProxyUrl: readOptionalString('FCM_PROXY_URL')
    ?? readOptionalString('HTTPS_PROXY')
    ?? readOptionalString('https_proxy'),
  dbPath: readString('DB_PATH', './data/tripbox.db'),
  sqliteWalCheckpointIntervalMs: readNumber('SQLITE_WAL_CHECKPOINT_INTERVAL_MS', 60_000),
  requestTimeoutMs: readNumber('REQUEST_TIMEOUT_MS', 8000),
  rail12306SessionTtlHours: readNumber('RAIL_12306_SESSION_TTL_HOURS', 24 * 7),
  rail12306SessionStorePath: readString('RAIL_12306_SESSION_STORE_PATH', './data/rail12306-sessions.json'),
  rail12306KeepaliveEnabled: readBoolean('RAIL_12306_KEEPALIVE_ENABLED', true),
  rail12306KeepaliveIntervalMinutes: readNumber('RAIL_12306_KEEPALIVE_INTERVAL_MINUTES', 30),
  rail12306KeepaliveActiveWindowHours: readNumber('RAIL_12306_KEEPALIVE_ACTIVE_WINDOW_HOURS', 24),
  ctripBaseUrl: readString('CTRIP_BASE_URL', 'https://m.ctrip.com/restapi'),
  rail12306Username: readOptionalString('RAIL_12306_USERNAME'),
  rail12306Password: readOptionalString('RAIL_12306_PASSWORD'),
  rail12306Identity: readOptionalString('RAIL_12306_IDENTITY'),
  ocrApiUrl: readOptionalString('OCR_API_URL'),
  ocrApiKey: readOptionalString('OCR_API_KEY'),
  ocrModel: readString('OCR_MODEL', 'gpt-4.1-mini'),
};
