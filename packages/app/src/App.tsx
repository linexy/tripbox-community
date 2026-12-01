import { IonApp, setupIonicReact } from '@ionic/react';
import { IonReactRouter } from '@ionic/react-router';
import { useEffect } from 'react';
import NativeBridgeHost from './components/native/NativeBridgeHost';
import AppRouter from './router/AppRouter';
import { useNotificationLifecycle } from './hooks/useNotificationLifecycle';
import { registerAppServiceWorker } from './services/pwaService';
import { startSyncLifecycle } from './services/syncService';

/* Ionic CSS */
import '@ionic/react/css/core.css';
import '@ionic/react/css/normalize.css';
import '@ionic/react/css/structure.css';
import '@ionic/react/css/typography.css';
import '@ionic/react/css/padding.css';
import '@ionic/react/css/float-elements.css';
import '@ionic/react/css/text-alignment.css';
import '@ionic/react/css/text-transformation.css';
import '@ionic/react/css/flex-utils.css';
import '@ionic/react/css/display.css';

/* Theme */
import './theme/variables.css';

setupIonicReact({
  mode: 'ios', // 统一使用 iOS 风格，更简洁
  swipeBackEnabled: false,
});

const App: React.FC = () => {
  useNotificationLifecycle();

  useEffect(() => {
    return startSyncLifecycle();
  }, []);

  useEffect(() => {
    void registerAppServiceWorker().catch((error) => {
      console.error('PWA Service Worker 注册失败:', error);
    });
  }, []);

  return (
    <IonApp>
      <IonReactRouter>
        <AppRouter />
        <NativeBridgeHost />
      </IonReactRouter>
    </IonApp>
  );
};

export default App;
