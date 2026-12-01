import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { isNativePlatform } from '../utils/platform';

export interface SharedImagePayload {
  base64?: string;
  mimeType?: string;
  fileName?: string;
}

interface ShareIntentPlugin {
  getPendingSharedImage(): Promise<SharedImagePayload | null>;
  addListener(
    eventName: 'sharedImageReceived',
    listenerFunc: (payload: SharedImagePayload) => void,
  ): Promise<PluginListenerHandle>;
}

const ShareIntent = registerPlugin<ShareIntentPlugin>('ShareIntent');

export function sharedPayloadToFile(payload: SharedImagePayload): File | null {
  const rawBase64 = payload.base64?.trim();
  if (!rawBase64) {
    return null;
  }

  const base64 = rawBase64.includes(',') ? (rawBase64.split(',')[1] ?? '') : rawBase64;
  if (!base64) {
    return null;
  }

  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  const mimeType = payload.mimeType?.trim() || 'image/jpeg';
  const fileName = payload.fileName?.trim() || 'shared-ticket.jpg';
  return new File([bytes], fileName, { type: mimeType });
}

export function subscribeSharedImage(onImageFile: (file: File) => void): () => void {
  if (!isNativePlatform()) {
    return () => {};
  }

  let disposed = false;
  let listenerHandle: PluginListenerHandle | null = null;

  const deliverPayload = (payload: SharedImagePayload | null | undefined) => {
    if (disposed || !payload) {
      return;
    }

    const file = sharedPayloadToFile(payload);
    if (file) {
      onImageFile(file);
    }
  };

  void ShareIntent.addListener('sharedImageReceived', deliverPayload)
    .then((handle) => {
      if (disposed) {
        void handle.remove().catch(() => undefined);
        return;
      }
      listenerHandle = handle;
      return ShareIntent.getPendingSharedImage();
    })
    .then((pending) => {
      deliverPayload(pending);
    })
    .catch((error) => {
      console.warn('初始化截图分享监听失败:', error);
    });

  return () => {
    disposed = true;
    if (listenerHandle) {
      void listenerHandle.remove().catch(() => undefined);
      listenerHandle = null;
    }
  };
}
