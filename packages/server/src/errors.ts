export class HttpError extends Error {
  statusCode: number;
  details?: unknown;

  constructor(statusCode: number, message: string, details?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function isValidationError(error: unknown): error is Error & { issues: unknown[] } {
  // 说明：zod 不是 @tripbox/server 的直接依赖（仅 @tripbox/shared 依赖它，pnpm 严格隔离下无法
  // 直接 `import { ZodError } from 'zod'`），因此这里用 name === 'ZodError' + issues 数组做等价判定，
  // 相比旧实现（任意含 issues 数组的对象）已显著收紧。
  return (
    error instanceof Error &&
    error.name === 'ZodError' &&
    Array.isArray((error as unknown as { issues?: unknown[] }).issues)
  );
}
