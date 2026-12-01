import { isNativePlatform } from '../utils/platform';

const SERVICE_WORKER_URL = '/push-sw.js';

export async function registerAppServiceWorker() {
  if (isNativePlatform()) {
    return null;
  }

  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }

  return navigator.serviceWorker.register(SERVICE_WORKER_URL);
}
