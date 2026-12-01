import { App as CapacitorApp } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useHistory } from 'react-router-dom';
import AddTicketModal from '../ticket/AddTicketModal';
import { subscribeSharedImage } from '../../services/nativeShareService';
import { initNativePushListeners } from '../../services/pushService';
import { isNativePlatform } from '../../utils/platform';

const ROOT_TAB_PATHS = new Set(['/', '/home', '/tickets', '/stats', '/settings']);

const NativeBridgeHost: React.FC = () => {
  const history = useHistory();
  const [sharedModalOpen, setSharedModalOpen] = useState(false);
  const [sharedImageFile, setSharedImageFile] = useState<File | null>(null);
  const sharedModalOpenRef = useRef(false);

  useEffect(() => {
    sharedModalOpenRef.current = sharedModalOpen;
  }, [sharedModalOpen]);

  const handleCloseSharedModal = useCallback(() => {
    setSharedModalOpen(false);
    setSharedImageFile(null);
  }, []);

  const handleSharedImageConsumed = useCallback(() => {
    setSharedImageFile(null);
  }, []);

  useEffect(() => {
    if (!isNativePlatform()) {
      return;
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const syncStatusBarStyle = () => {
      const style = mediaQuery.matches ? Style.Dark : Style.Light;
      void StatusBar.setStyle({ style }).catch(() => undefined);
    };

    syncStatusBarStyle();
    mediaQuery.addEventListener('change', syncStatusBarStyle);
    return () => {
      mediaQuery.removeEventListener('change', syncStatusBarStyle);
    };
  }, []);

  useEffect(() => {
    if (!isNativePlatform()) {
      return;
    }

    let disposed = false;
    let backHandle: PluginListenerHandle | null = null;

    void CapacitorApp.addListener('backButton', () => {
      if (sharedModalOpenRef.current) {
        setSharedModalOpen(false);
        setSharedImageFile(null);
        return;
      }

      const openModal = document.querySelector('ion-modal.show-modal') as
        | (HTMLElement & { dismiss?: () => Promise<boolean> })
        | null;
      if (openModal?.dismiss) {
        void openModal.dismiss();
        return;
      }

      const pathname = window.location.pathname;
      if (!ROOT_TAB_PATHS.has(pathname)) {
        history.goBack();
        return;
      }

      void CapacitorApp.exitApp();
    })
      .then((handle) => {
        if (disposed) {
          void handle.remove().catch(() => undefined);
          return;
        }
        backHandle = handle;
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      if (backHandle) {
        void backHandle.remove().catch(() => undefined);
      }
    };
  }, [history]);

  useEffect(() => {
    return initNativePushListeners((url) => {
      const target = url.startsWith('/') ? url : `/${url}`;
      history.push(target);
    });
  }, [history]);

  useEffect(() => {
    return subscribeSharedImage((file) => {
      setSharedImageFile(file);
      setSharedModalOpen(true);
    });
  }, []);

  if (!isNativePlatform()) {
    return null;
  }

  return (
    <AddTicketModal
      isOpen={sharedModalOpen}
      onClose={handleCloseSharedModal}
      sharedImageFile={sharedImageFile}
      onSharedImageConsumed={handleSharedImageConsumed}
    />
  );
};

export default NativeBridgeHost;
