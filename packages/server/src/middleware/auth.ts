import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import { config } from '../config.js';
import { HttpError } from '../errors.js';

function readToken(headerValue?: string) {
  if (!headerValue) return '';
  if (headerValue.startsWith('Bearer ')) {
    return headerValue.slice('Bearer '.length).trim();
  }
  return headerValue.trim();
}

/**
 * 计时安全的令牌比较：先做 sha256 等长化，再用 timingSafeEqual，避免时序侧信道。
 */
export function secureTokenEquals(candidate: string, expected: string): boolean {
  const candidateHash = createHash('sha256').update(candidate).digest();
  const expectedHash = createHash('sha256').update(expected).digest();
  return timingSafeEqual(candidateHash, expectedHash);
}

function extractRequestToken(req: Request): string {
  return readToken(req.header('authorization')) || readToken(req.header('x-auth-token'));
}

export function hasValidAuthToken(req: Request): boolean {
  const token = extractRequestToken(req);
  return Boolean(token) && secureTokenEquals(token, config.authToken);
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (hasValidAuthToken(req)) {
    next();
    return;
  }

  next(new HttpError(401, '未授权访问'));
};
