import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { ensureRail12306AuthenticatedSession } from './rail12306AuthService.js';
import {
  clearRail12306Session,
  listRail12306SessionSnapshots,
  type Rail12306SessionSnapshot,
} from './rail12306SessionService.js';

const keepaliveIntervalMs = config.rail12306KeepaliveIntervalMinutes * 60 * 1000;
const keepaliveActiveWindowMs = config.rail12306KeepaliveActiveWindowHours * 60 * 60 * 1000;

let keepaliveTimer: NodeJS.Timeout | null = null;
let keepaliveRunning = false;

function shouldKeepaliveSession(snapshot: {
  authenticated: boolean;
  lastUserActivityAt: string | null;
}) {
  if (!snapshot.authenticated || !snapshot.lastUserActivityAt) {
    return false;
  }

  const lastUserActivityAt = new Date(snapshot.lastUserActivityAt).getTime();
  if (!Number.isFinite(lastUserActivityAt)) {
    return false;
  }

  return Date.now() - lastUserActivityAt <= keepaliveActiveWindowMs;
}

function readActivityTime(snapshot: Rail12306SessionSnapshot) {
  const lastUserActivityAt = snapshot.lastUserActivityAt ? Date.parse(snapshot.lastUserActivityAt) : Number.NaN;
  const updatedAt = Date.parse(snapshot.updatedAt);
  return Math.max(
    Number.isFinite(lastUserActivityAt) ? lastUserActivityAt : Number.NEGATIVE_INFINITY,
    Number.isFinite(updatedAt) ? updatedAt : Number.NEGATIVE_INFINITY,
  );
}

async function runRail12306KeepaliveCycle() {
  if (!config.rail12306KeepaliveEnabled || keepaliveRunning) {
    return;
  }

  keepaliveRunning = true;
  try {
    const candidates = listRail12306SessionSnapshots().filter(shouldKeepaliveSession);
    if (candidates.length === 0) {
      return;
    }

    // 只保活最近活跃的一个已认证会话，其余跳过，避免无谓请求 12306。
    const session = candidates.reduce((latest, current) =>
      readActivityTime(current) > readActivityTime(latest) ? current : latest,
    );

    try {
      await ensureRail12306AuthenticatedSession(session.id);
    } catch (error) {
      if (error instanceof HttpError && error.statusCode === 401) {
        console.warn(`[rail12306] 会话认证已失效，删除会话: ${session.id}`);
        clearRail12306Session(session.id);
        return;
      }

      console.warn(`[rail12306] 会话保活失败: ${session.id}`, error);
    }
  } finally {
    keepaliveRunning = false;
  }
}

export function startRail12306KeepaliveScheduler() {
  if (!config.rail12306KeepaliveEnabled || keepaliveTimer) {
    return;
  }

  keepaliveTimer = setInterval(() => {
    void runRail12306KeepaliveCycle();
  }, keepaliveIntervalMs);
  keepaliveTimer.unref();

  void runRail12306KeepaliveCycle();
}

export function stopRail12306KeepaliveScheduler() {
  if (!keepaliveTimer) {
    return;
  }

  clearInterval(keepaliveTimer);
  keepaliveTimer = null;
}
