import type { ErrorRequestHandler, RequestHandler } from 'express';
import { config } from '../config.js';
import { HttpError, isValidationError } from '../errors.js';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new HttpError(404, `未找到接口: ${req.method} ${req.originalUrl}`));
};

function isAbortedRequestError(error: unknown): error is {
  code?: string;
  type?: string;
  expected?: number;
  received?: number;
  message?: string;
} {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const candidate = error as {
    code?: string;
    type?: string;
  };

  return candidate.code === 'ECONNABORTED' || candidate.type === 'request.aborted';
}

export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  if (isValidationError(error)) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: '请求参数校验失败',
      issues: error.issues,
    });
    return;
  }

  if (isAbortedRequestError(error)) {
    console.warn('[HTTP] request aborted:', {
      method: req.method,
      url: req.originalUrl,
      expected: error.expected ?? null,
      received: error.received ?? null,
      code: error.code ?? null,
      type: error.type ?? null,
    });

    if (!res.headersSent && !res.writableEnded) {
      res.status(499).json({
        error: 'CLIENT_CLOSED_REQUEST',
        message: '客户端在请求完成前中断了连接',
      });
    }
    return;
  }

  if (error instanceof HttpError) {
    if (error.statusCode >= 500) {
      console.error('[HTTP] request failed:', {
        method: req.method,
        url: req.originalUrl,
        statusCode: error.statusCode,
        message: error.message,
        details: error.details ?? null,
      });

      // 5xx 的 details 只写日志，不放进响应，避免泄露内部信息
      res.status(error.statusCode).json({
        error: 'REQUEST_FAILED',
        message: error.message,
      });
      return;
    }

    res.status(error.statusCode).json({
      error: 'REQUEST_FAILED',
      message: error.message,
      details: error.details,
    });
    return;
  }

  console.error(error);
  res.status(500).json({
    error: 'INTERNAL_SERVER_ERROR',
    message: config.nodeEnv === 'development' && error instanceof Error
      ? error.message
      : '服务器内部错误',
  });
};
