import { PushNotifications, type PermissionStatus } from '@capacitor/push-notifications';
import { isNativePlatform } from '../utils/platform';

export type NotificationPermissionState = NotificationPermission | 'unsupported';

type NotificationPermissionListener = (state: NotificationPermissionState) => void;

const permissionListeners = new Set<NotificationPermissionListener>();

function emitNotificationPermissionChange(state: NotificationPermissionState) {
  permissionListeners.forEach((listener) => {
    try {
      listener(state);
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribeNotificationPermissionChange(
  listener: NotificationPermissionListener,
): () => void {
  permissionListeners.add(listener);
  return () => {
    permissionListeners.delete(listener);
  };
}

function mapCapacitorPermission(status: PermissionStatus): NotificationPermissionState {
  if (status.receive === 'granted') {
    return 'granted';
  }
  if (status.receive === 'denied') {
    return 'denied';
  }
  return 'default';
}

export function getNotificationPermissionState(): NotificationPermissionState {
  if (isNativePlatform()) {
    return 'default';
  }

  if (typeof Notification === 'undefined') {
    return 'unsupported';
  }

  return Notification.permission;
}

export async function checkNotificationPermissionState(): Promise<NotificationPermissionState> {
  if (isNativePlatform()) {
    const status = await PushNotifications.checkPermissions();
    const state = mapCapacitorPermission(status);
    emitNotificationPermissionChange(state);
    return state;
  }

  const state = getNotificationPermissionState();
  emitNotificationPermissionChange(state);
  return state;
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (isNativePlatform()) {
    const status = await PushNotifications.requestPermissions();
    const state = mapCapacitorPermission(status);
    emitNotificationPermissionChange(state);
    return state;
  }

  if (typeof Notification === 'undefined') {
    emitNotificationPermissionChange('unsupported');
    return 'unsupported';
  }

  const state = await Notification.requestPermission();
  emitNotificationPermissionChange(state);
  return state;
}
