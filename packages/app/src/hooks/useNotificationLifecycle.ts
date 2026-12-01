import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { getUserSettings, readUserSettings } from '../db/repositories/settingsRepo';
import {
  checkNotificationPermissionState,
  getNotificationPermissionState,
  subscribeNotificationPermissionChange,
  type NotificationPermissionState,
} from '../services/notificationService';
import { ensurePushSubscription, unsubscribePush } from '../services/pushService';
import { isNativePlatform } from '../utils/platform';

export function useNotificationLifecycle() {
  // liveQuery 内只读：无写库副作用，无记录时返回默认对象
  const settings = useLiveQuery(() => readUserSettings(), []);
  // 原生端无法同步读取通知权限，初始置为 null，避免在 checkPermissions 完成前误触发退订
  const [permission, setPermission] = useState<NotificationPermissionState | null>(
    () => (isNativePlatform() ? null : getNotificationPermissionState()),
  );

  // 设置记录 / deviceId 初始化的写库副作用放到 effect 中完成（一次性）
  useEffect(() => {
    getUserSettings().catch((error) => {
      console.warn('初始化用户设置失败:', error);
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    const unsubscribePermission = subscribeNotificationPermissionChange((nextState) => {
      if (!cancelled) {
        setPermission(nextState);
      }
    });
    const updatePermission = () => {
      void checkNotificationPermissionState()
        .then((nextState) => {
          if (!cancelled) {
            setPermission(nextState);
          }
        })
        .catch(() => undefined);
    };

    updatePermission();
    document.addEventListener('visibilitychange', updatePermission);
    window.addEventListener('focus', updatePermission);

    return () => {
      cancelled = true;
      unsubscribePermission();
      document.removeEventListener('visibilitychange', updatePermission);
      window.removeEventListener('focus', updatePermission);
    };
  }, []);

  const notificationsEnabled = settings?.notificationsEnabled;

  useEffect(() => {
    if (notificationsEnabled === undefined || permission === null) {
      return;
    }

    if (notificationsEnabled && permission === 'granted') {
      void ensurePushSubscription().catch((error) => {
        const message = error instanceof Error ? error.message : '自动订阅推送失败';
        if (
          message.includes('请先配置同步服务器')
          || message.includes('服务器未返回推送公钥')
          || message.includes('服务器未完成 Web Push 配置')
          || message.includes('保存推送订阅失败')
          || message.includes('获取推送公钥失败')
        ) {
          return;
        }

        console.error('自动订阅推送失败:', error);
      });
      return;
    }

    void unsubscribePush().catch((error) => {
      const message = error instanceof Error ? error.message : '自动取消推送订阅失败';
      if (
        message.includes('请先配置同步服务器')
        || message.includes('当前浏览器不支持推送订阅')
      ) {
        return;
      }

      console.error('自动取消推送订阅失败:', error);
    });
  }, [permission, notificationsEnabled]);

  return {
    permission: permission ?? 'default',
  };
}
