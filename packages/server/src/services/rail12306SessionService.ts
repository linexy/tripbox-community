import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { HttpError } from '../errors.js';

interface Rail12306Session {
  id: string;
  cookies: Map<string, string>;
  username: string | null;
  authenticated: boolean;
  createdAt: string;
  updatedAt: string;
  lastAuthenticatedAt: string | null;
  lastUserActivityAt: string | null;
  expiresAt: string;
}

interface PersistedRail12306Session {
  id: string;
  cookies: Record<string, string>;
  username: string | null;
  authenticated: boolean;
  createdAt: string;
  updatedAt: string;
  lastAuthenticatedAt: string | null;
  lastUserActivityAt: string | null;
  expiresAt?: string;
}

export interface Rail12306SessionSnapshot {
  id: string;
  username: string | null;
  authenticated: boolean;
  createdAt: string;
  updatedAt: string;
  lastAuthenticatedAt: string | null;
  lastUserActivityAt: string | null;
  expiresAt: string;
}

const sessions = new Map<string, Rail12306Session>();
const sessionStorePath = path.resolve(process.cwd(), config.rail12306SessionStorePath);
const sessionTtlMs = config.rail12306SessionTtlHours * 60 * 60 * 1000;

const PERSIST_DEBOUNCE_MS = 500;
let persistTimer: NodeJS.Timeout | null = null;
let persistDirty = false;

function nowIso() {
  return new Date().toISOString();
}

// 会话过期基于创建时确定的绝对 expiresAt，读取访问不再刷新过期时间。
function isExpired(session: Pick<Rail12306Session, 'expiresAt'>) {
  return Date.now() > new Date(session.expiresAt).getTime();
}

function buildPersistPayload(): PersistedRail12306Session[] {
  return Array.from(sessions.values()).map((session) => ({
    id: session.id,
    cookies: Object.fromEntries(session.cookies.entries()),
    username: session.username,
    authenticated: session.authenticated,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    lastAuthenticatedAt: session.lastAuthenticatedAt,
    lastUserActivityAt: session.lastUserActivityAt,
    expiresAt: session.expiresAt,
  }));
}

// 立即写盘：先写临时文件再 rename 原子替换，避免中途崩溃留下半截文件。
function persistSessionsNow() {
  if (!persistDirty) {
    return;
  }

  persistDirty = false;

  try {
    const directory = path.dirname(sessionStorePath);
    fs.mkdirSync(directory, { recursive: true });

    const tmpPath = `${sessionStorePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(buildPersistPayload(), null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.renameSync(tmpPath, sessionStorePath);
  } catch (error) {
    persistDirty = true;
    console.warn('[rail12306] 会话持久化失败', error);
  }
}

// 防抖异步写盘：短时间内的多次变更合并为一次磁盘写入。
function persistSessions() {
  persistDirty = true;

  if (persistTimer) {
    return;
  }

  persistTimer = setTimeout(() => {
    persistTimer = null;
    persistSessionsNow();
  }, PERSIST_DEBOUNCE_MS);
  persistTimer.unref?.();
}

// 供优雅关闭调用：取消挂起的防抖计时器并同步落盘。
export function flushRail12306Sessions() {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }

  persistSessionsNow();
}

function pruneExpiredSessions() {
  let changed = false;

  for (const [sessionId, session] of sessions.entries()) {
    if (!isExpired(session)) {
      continue;
    }

    sessions.delete(sessionId);
    changed = true;
  }

  if (changed) {
    persistSessions();
  }
}

function loadSessions() {
  if (!fs.existsSync(sessionStorePath)) {
    return;
  }

  try {
    const raw = fs.readFileSync(sessionStorePath, 'utf8');
    if (!raw.trim()) {
      return;
    }

    const payload = JSON.parse(raw) as PersistedRail12306Session[];
    if (!Array.isArray(payload)) {
      return;
    }

    for (const item of payload) {
      try {
        if (!item?.id || !item.createdAt || !item.updatedAt) {
          continue;
        }

        // 兼容旧持久化数据：无 expiresAt 时按 updatedAt + TTL 折算。
        let expiresAt = item.expiresAt;
        if (!expiresAt) {
          const updatedMs = Date.parse(item.updatedAt);
          if (!Number.isFinite(updatedMs)) {
            continue;
          }
          expiresAt = new Date(updatedMs + sessionTtlMs).toISOString();
        }

        const expiresMs = Date.parse(expiresAt);
        if (!Number.isFinite(expiresMs) || Date.now() > expiresMs) {
          continue;
        }

        sessions.set(item.id, {
          id: item.id,
          cookies: new Map(Object.entries(item.cookies ?? {})),
          username: item.username ?? null,
          authenticated: item.authenticated ?? false,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          lastAuthenticatedAt: item.lastAuthenticatedAt ?? null,
          lastUserActivityAt: item.lastUserActivityAt ?? item.updatedAt,
          expiresAt,
        });
      } catch {
        // 忽略单条损坏的会话记录，继续加载其余有效会话
      }
    }
  } catch {
    // 会话文件损坏时忽略旧状态，避免影响服务启动
  }
}

// updatedAt 仅作展示（最近变更时间），不再参与过期判断。
function updateSessionTimestamp(session: Rail12306Session) {
  session.updatedAt = nowIso();
}

function snapshotSession(session: Rail12306Session): Rail12306SessionSnapshot {
  return {
    id: session.id,
    username: session.username,
    authenticated: session.authenticated,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    lastAuthenticatedAt: session.lastAuthenticatedAt,
    lastUserActivityAt: session.lastUserActivityAt,
    expiresAt: session.expiresAt,
  };
}

loadSessions();
pruneExpiredSessions();

export function createRail12306Session() {
  pruneExpiredSessions();

  const timestamp = nowIso();
  const session: Rail12306Session = {
    id: randomUUID(),
    cookies: new Map<string, string>(),
    username: null,
    authenticated: false,
    createdAt: timestamp,
    updatedAt: timestamp,
    lastAuthenticatedAt: null,
    lastUserActivityAt: timestamp,
    expiresAt: new Date(Date.now() + sessionTtlMs).toISOString(),
  };
  sessions.set(session.id, session);
  persistSessions();
  return session;
}

export function getRail12306Session(sessionId: string) {
  pruneExpiredSessions();

  const session = sessions.get(sessionId);
  if (!session) {
    throw new HttpError(404, '12306 登录会话不存在或已过期，请重新发送短信验证码');
  }

  return session;
}

export function getRail12306SessionSnapshot(sessionId: string) {
  return snapshotSession(getRail12306Session(sessionId));
}

export function clearRail12306Session(sessionId: string) {
  if (!sessions.delete(sessionId)) {
    return;
  }

  persistSessions();
}

export function setRail12306SessionUsername(sessionId: string, username: string | null) {
  const session = getRail12306Session(sessionId);
  session.username = username;
  updateSessionTimestamp(session);
  persistSessions();
}

export function markRail12306SessionAuthenticated(sessionId: string, authenticated: boolean) {
  const session = getRail12306Session(sessionId);
  session.authenticated = authenticated;
  session.lastAuthenticatedAt = authenticated ? nowIso() : null;
  updateSessionTimestamp(session);
  persistSessions();
}

export function markRail12306SessionUserActivity(sessionId: string) {
  const session = getRail12306Session(sessionId);
  session.lastUserActivityAt = nowIso();
  persistSessions();
}

export function readRail12306CookieHeader(sessionId: string) {
  const session = getRail12306Session(sessionId);
  return Array.from(session.cookies.entries())
    .map(([key, value]) => `${key}=${value}`)
    .join('; ');
}

export function writeRail12306Cookie(sessionId: string, key: string, value: string | null) {
  const session = getRail12306Session(sessionId);
  if (value === null) {
    session.cookies.delete(key);
  } else {
    session.cookies.set(key, value);
  }
  updateSessionTimestamp(session);
  persistSessions();
}

export function isRail12306SessionAuthenticated(sessionId: string) {
  return getRail12306Session(sessionId).authenticated;
}

export function invalidateRail12306SessionAuthentication(sessionId: string) {
  const session = getRail12306Session(sessionId);
  session.authenticated = false;
  session.lastAuthenticatedAt = null;
  updateSessionTimestamp(session);
  persistSessions();
}

export function listRail12306SessionSnapshots() {
  pruneExpiredSessions();
  return Array.from(sessions.values()).map((session) => snapshotSession(session));
}
