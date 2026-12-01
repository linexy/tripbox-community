import { useEffect, useRef, useState } from 'react';
import {
  fetch12306RecentOrders,
  type Import12306OrderItem,
  get12306SessionStatus,
  request12306SmsCode,
  sync12306OrdersWithSmsCode,
} from '../../services/import12306Service';

const RAIL_12306_SESSION_KEY = 'tripbox.community.rail12306.session';

interface StoredRail12306SessionPayload {
  sessionId: string;
  accountLabel: string;
  authenticated: boolean;
  createdAt: number;
}

function readStoredRail12306Session(): StoredRail12306SessionPayload | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const raw = window.localStorage.getItem(RAIL_12306_SESSION_KEY);
  if (!raw) {
    return null;
  }

  try {
    const payload = JSON.parse(raw) as Partial<StoredRail12306SessionPayload>;
    if (
      typeof payload.sessionId !== 'string' ||
      !payload.sessionId.trim() ||
      typeof payload.accountLabel !== 'string' ||
      typeof payload.authenticated !== 'boolean' ||
      typeof payload.createdAt !== 'number'
    ) {
      window.localStorage.removeItem(RAIL_12306_SESSION_KEY);
      return null;
    }

    return {
      sessionId: payload.sessionId,
      accountLabel: payload.accountLabel,
      authenticated: payload.authenticated,
      createdAt: payload.createdAt,
    };
  } catch {
    window.localStorage.removeItem(RAIL_12306_SESSION_KEY);
    return null;
  }
}

function writeStoredRail12306Session(sessionId: string, accountLabel: string, authenticated: boolean) {
  if (typeof window === 'undefined') {
    return;
  }

  const payload: StoredRail12306SessionPayload = {
    sessionId,
    accountLabel,
    authenticated,
    createdAt: Date.now(),
  };
  window.localStorage.setItem(RAIL_12306_SESSION_KEY, JSON.stringify(payload));
}

export function clearStoredRail12306Session() {
  if (typeof window === 'undefined') {
    return;
  }

  window.localStorage.removeItem(RAIL_12306_SESSION_KEY);
}

interface UseRail12306SessionOptions {
  setMessage: (message: string) => void;
  setError: (error: string) => void;
}

export function useRail12306Session({ setMessage, setError }: UseRail12306SessionOptions) {
  const [smsCode, setSmsCode] = useState('');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionAuthenticated, setSessionAuthenticated] = useState(false);
  const [checkingSession, setCheckingSession] = useState(false);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [orders, setOrders] = useState<Import12306OrderItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [sendingSms, setSendingSms] = useState(false);
  const accountLabelRef = useRef('');
  const skipNextStatusCheckRef = useRef<string | null>(null);

  const hasPendingSession = Boolean(sessionId && !sessionAuthenticated);

  const clearSessionState = () => {
    setSessionId(null);
    accountLabelRef.current = '';
    setSessionAuthenticated(false);
    setSmsCode('');
    setOrders([]);
    clearStoredRail12306Session();
  };

  useEffect(() => {
    const storedSession = readStoredRail12306Session();
    if (!storedSession) {
      return;
    }

    setSessionId(storedSession.sessionId);
    accountLabelRef.current = storedSession.accountLabel;
    setSessionAuthenticated(storedSession.authenticated);
  }, []);

  useEffect(() => {
    if (!sessionId) {
      return;
    }

    if (skipNextStatusCheckRef.current === sessionId) {
      skipNextStatusCheckRef.current = null;
      return;
    }

    let cancelled = false;

    const loadSessionStatus = async () => {
      try {
        setCheckingSession(true);
        const status = await get12306SessionStatus(sessionId);
        if (cancelled) {
          return;
        }

        setSessionAuthenticated(status.authenticated);
        const nextAccountLabel = status.username ?? accountLabelRef.current;
        if (nextAccountLabel) {
          accountLabelRef.current = nextAccountLabel;
        }
        writeStoredRail12306Session(sessionId, nextAccountLabel, status.authenticated);
      } catch (sessionError) {
        if (cancelled) {
          return;
        }

        const messageText = sessionError instanceof Error ? sessionError.message : '获取 12306 会话状态失败';
        const shouldClear =
          messageText.includes('会话不存在') ||
          messageText.includes('已过期') ||
          messageText.includes('请重新发送短信验证码');

        if (shouldClear) {
          clearSessionState();
        }
      } finally {
        if (!cancelled) {
          setCheckingSession(false);
        }
      }
    };

    void loadSessionStatus();

    return () => {
      cancelled = true;
    };
    // 仅依赖 sessionId：accountLabel 通过 ref 读取，避免 label 更新触发重复请求
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId || !sessionAuthenticated) {
      setOrders([]);
      setLoadingOrders(false);
      return;
    }

    let cancelled = false;

    const loadRecentOrders = async () => {
      try {
        setLoadingOrders(true);
        const payload = await fetch12306RecentOrders(sessionId);
        if (cancelled) {
          return;
        }

        setOrders(payload.items);
      } catch (orderError) {
        if (cancelled) {
          return;
        }

        const messageText = orderError instanceof Error ? orderError.message : '获取 12306 订单失败';
        const shouldClearSession =
          messageText.includes('会话不存在') ||
          messageText.includes('已过期') ||
          messageText.includes('请重新发送短信验证码') ||
          messageText.includes('登录状态已失效');

        if (shouldClearSession) {
          clearSessionState();
        } else {
          setError(messageText);
        }
      } finally {
        if (!cancelled) {
          setLoadingOrders(false);
        }
      }
    };

    void loadRecentOrders();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionAuthenticated, sessionId]);

  const requestSmsCode = async () => {
    try {
      setSendingSms(true);
      setError('');
      setMessage('');
      const result = await request12306SmsCode();
      skipNextStatusCheckRef.current = result.sessionId;
      setSessionId(result.sessionId);
      accountLabelRef.current = result.accountLabel;
      setSessionAuthenticated(false);
      setOrders([]);
      writeStoredRail12306Session(result.sessionId, result.accountLabel, false);
      setSmsCode('');
      setMessage(`${result.accountLabel}：${result.message}`);
    } catch (syncError) {
      clearSessionState();
      setError(syncError instanceof Error ? syncError.message : '发送 12306 短信验证码失败');
    } finally {
      setSendingSms(false);
    }
  };

  const syncOrders = async () => {
    try {
      setSyncing(true);
      setError('');
      setMessage('');
      if (!sessionId) {
        throw new Error('请先发送短信验证码');
      }
      if (!sessionAuthenticated && !smsCode.trim()) {
        throw new Error('请输入短信验证码');
      }
      const result = await sync12306OrdersWithSmsCode(
        sessionId,
        sessionAuthenticated ? undefined : smsCode.trim(),
      );
      const nextAccountLabel = result.session?.username ?? result.username ?? accountLabelRef.current;
      accountLabelRef.current = nextAccountLabel;
      setSessionAuthenticated(result.session?.authenticated ?? true);
      setSmsCode('');
      setOrders(result.items ?? orders);
      writeStoredRail12306Session(sessionId, nextAccountLabel, result.session?.authenticated ?? true);
      setMessage(`12306 同步完成：共拉取 ${result.fetched} 条订单票据，新建 ${result.created} 张，更新 ${result.updated} 张，跳过 ${result.skipped} 张${result.username ? `，账号 ${result.username}` : ''}`);
    } catch (syncError) {
      const messageText = syncError instanceof Error ? syncError.message : '12306 同步失败';
      const shouldClearSession =
        messageText.includes('会话不存在') ||
        messageText.includes('已过期') ||
        messageText.includes('请重新发送短信验证码') ||
        messageText.includes('登录状态已失效');

      if (shouldClearSession) {
        clearSessionState();
      }

      setError(messageText);
    } finally {
      setSyncing(false);
    }
  };

  return {
    smsCode,
    setSmsCode,
    sessionAuthenticated,
    hasPendingSession,
    checkingSession,
    loadingOrders,
    orders,
    syncing,
    sendingSms,
    requestSmsCode,
    syncOrders,
  };
}
