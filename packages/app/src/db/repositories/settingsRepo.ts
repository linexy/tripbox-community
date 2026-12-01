import { DEFAULT_USER_SETTINGS } from '@tripbox/shared';
import db, { type AppUserSettings } from '../database';
import { getDeviceId } from '../helpers';

function createDefaultSettings(): AppUserSettings {
  return {
    ...DEFAULT_USER_SETTINGS,
    deviceId: getDeviceId(),
  };
}

/**
 * 只读读取用户设置：无任何写库副作用，适合在 liveQuery 中使用。
 * 无记录时返回默认对象（deviceId 由 getUserSettings/saveUserSettings 等写路径负责初始化）。
 */
export async function readUserSettings(): Promise<AppUserSettings> {
  const existing = await db.settings.get('singleton');
  return existing ?? createDefaultSettings();
}

export async function getUserSettings(): Promise<AppUserSettings> {
  const existing = await db.settings.get('singleton');
  if (existing) {
    if (existing.deviceId) {
      return existing;
    }

    const nextSettings = {
      ...existing,
      deviceId: getDeviceId(),
    };
    await db.settings.put(nextSettings);
    return nextSettings;
  }

  const defaults = createDefaultSettings();
  await db.settings.put(defaults);
  return defaults;
}

export async function saveUserSettings(updates: Partial<AppUserSettings>): Promise<AppUserSettings> {
  const current = await getUserSettings();
  const nextSettings: AppUserSettings = {
    ...current,
    ...updates,
    id: 'singleton',
    deviceId: updates.deviceId || current.deviceId || getDeviceId(),
  };

  await db.settings.put(nextSettings);
  return nextSettings;
}
