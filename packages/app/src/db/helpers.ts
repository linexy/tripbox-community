/**
 * 生成 UUID v7 (时间可排序)
 * 基于 RFC 9562 规范，前 48 位为毫秒时间戳
 */
export function generateId(): string {
  const now = Date.now();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);

  // 前 6 字节: 毫秒时间戳 (48 位)
  bytes[0] = (now / 2 ** 40) & 0xff;
  bytes[1] = (now / 2 ** 32) & 0xff;
  bytes[2] = (now / 2 ** 24) & 0xff;
  bytes[3] = (now / 2 ** 16) & 0xff;
  bytes[4] = (now / 2 ** 8) & 0xff;
  bytes[5] = now & 0xff;

  // version = 7
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  // variant = 10
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');
}

/** 获取当前设备 ID (首次生成后缓存到 localStorage) */
export function getDeviceId(): string {
  const key = 'tripbox_community_device_id';
  let id = localStorage.getItem(key);
  if (!id) {
    id = generateId();
    localStorage.setItem(key, id);
  }
  return id;
}

/** 当前 ISO 时间字符串 */
export function nowISO(): string {
  return new Date().toISOString();
}
