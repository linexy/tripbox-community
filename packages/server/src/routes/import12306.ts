import { Router, type Router as ExpressRouter } from 'express';
import { HttpError } from '../errors.js';
import { requireAuth } from '../middleware/auth.js';
import { import12306Orders } from '../services/import12306Service.js';
import {
  ensureRail12306AuthenticatedSession,
  loginRail12306WithSmsCode,
  requestRail12306SmsCode,
} from '../services/rail12306AuthService.js';
import {
  getRail12306SessionSnapshot,
  markRail12306SessionUserActivity,
} from '../services/rail12306SessionService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireNonEmptyString, requirePlainObject } from '../utils/validation.js';

const MAX_PAGE_SIZE = 50;
const MAX_PAGES = 50;
const ORDER_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function parseOptionalPositiveNumber(value: unknown, fallback: number, max: number) {
  if (value == null || value === '') {
    return fallback;
  }

  const numeric = Number(value);
  if (!Number.isInteger(numeric) || numeric <= 0) {
    throw new HttpError(400, '分页参数无效');
  }

  if (numeric > max) {
    throw new HttpError(400, `分页参数不能超过 ${max}`);
  }

  return numeric;
}

function parseOptionalOrderDate(value: unknown, field: string, fallback: string) {
  if (typeof value !== 'string' || !value.trim()) {
    return fallback;
  }

  const trimmed = value.trim();
  if (!ORDER_DATE_PATTERN.test(trimmed)) {
    throw new HttpError(400, `${field} 格式无效，应为 YYYY-MM-DD`);
  }

  return trimmed;
}

const shanghaiDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function getDefaultOrderDateRange() {
  const now = Date.now();
  const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;

  return {
    startDate: shanghaiDateFormatter.format(new Date(thirtyDaysAgo)),
    endDate: shanghaiDateFormatter.format(new Date(now)),
  };
}

export const import12306Router: ExpressRouter = Router();

import12306Router.use(requireAuth);

import12306Router.post(
  '/sms-code',
  asyncHandler(async (_req, res) => {
    const result = await requestRail12306SmsCode();
    res.status(201).json(result);
  }),
);

import12306Router.get(
  '/session/:sessionId',
  asyncHandler(async (req, res) => {
    const sessionId = requireNonEmptyString(req.params.sessionId, 'sessionId');
    markRail12306SessionUserActivity(sessionId);
    res.json(getRail12306SessionSnapshot(sessionId));
  }),
);

import12306Router.get(
  '/orders',
  asyncHandler(async (req, res) => {
    const sessionId = requireNonEmptyString(req.query.sessionId, 'sessionId');
    markRail12306SessionUserActivity(sessionId);
    await ensureRail12306AuthenticatedSession(sessionId);

    const range = getDefaultOrderDateRange();
    const result = await import12306Orders({
      sessionId,
      startDate: range.startDate,
      endDate: range.endDate,
      pageSize: parseOptionalPositiveNumber(req.query.pageSize, 15, MAX_PAGE_SIZE),
      maxPages: parseOptionalPositiveNumber(req.query.maxPages, 20, MAX_PAGES),
    });

    res.json({
      ...result,
      session: getRail12306SessionSnapshot(sessionId),
    });
  }),
);

import12306Router.post(
  '/orders',
  asyncHandler(async (req, res) => {
    const payload = requirePlainObject(req.body) as {
      sessionId?: unknown;
      smsCode?: unknown;
      startDate?: unknown;
      endDate?: unknown;
      pageSize?: unknown;
      maxPages?: unknown;
    };

    const sessionId = requireNonEmptyString(payload.sessionId, 'sessionId');
    markRail12306SessionUserActivity(sessionId);
    const smsCode = typeof payload.smsCode === 'string' ? payload.smsCode.trim() : '';
    const loginResult = smsCode
      ? await loginRail12306WithSmsCode(sessionId, smsCode)
      : null;

    await ensureRail12306AuthenticatedSession(sessionId);

    const range = getDefaultOrderDateRange();
    const result = await import12306Orders({
      sessionId,
      startDate: parseOptionalOrderDate(payload.startDate, 'startDate', range.startDate),
      endDate: parseOptionalOrderDate(payload.endDate, 'endDate', range.endDate),
      pageSize: parseOptionalPositiveNumber(payload.pageSize, 15, MAX_PAGE_SIZE),
      maxPages: parseOptionalPositiveNumber(payload.maxPages, 20, MAX_PAGES),
    });

    res.json({
      ...result,
      login: loginResult,
      session: getRail12306SessionSnapshot(sessionId),
    });
  }),
);
