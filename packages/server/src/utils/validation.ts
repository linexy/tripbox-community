import { HttpError } from '../errors.js';

/**
 * 读取非空字符串：是字符串且 trim 后非空则返回 trim 结果，否则返回 null。
 */
export function readNonEmptyString(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed) {
      return trimmed;
    }
  }

  return null;
}

/**
 * 必填非空字符串：不满足时抛出 400。
 */
export function requireNonEmptyString(value: unknown, field: string): string {
  const result = readNonEmptyString(value);
  if (result === null) {
    throw new HttpError(400, `${field} 不能为空`);
  }

  return result;
}

/**
 * 校验请求体或输入为非数组 JSON 对象。
 */
export function requirePlainObject(value: unknown, label = '请求体'): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, `${label}必须为 JSON 对象`);
  }

  return value as Record<string, unknown>;
}
