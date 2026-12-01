import {
  IonLabel,
  IonRouterOutlet,
  IonSpinner,
  IonTabBar,
  IonTabButton,
  IonTabs,
} from '@ionic/react';
import { lazy, Suspense } from 'react';
import { Redirect, Route } from 'react-router-dom';
import { Home, Ticket, BarChart3, Settings } from 'lucide-react';
import HomePage from '../pages/HomePage/HomePage';

const TicketsPage = lazy(() => import('../pages/TicketsPage/TicketsPage'));
const TicketDetailPage = lazy(() => import('../pages/TicketDetailPage/TicketDetailPage'));
const StatsPage = lazy(() => import('../pages/StatsPage/StatsPage'));
const MapPage = lazy(() => import('../pages/MapPage/MapPage'));
const SettingsPage = lazy(() => import('../pages/SettingsPage/SettingsPage'));

function PageFallback() {
  return (
    <div style={{ textAlign: 'center', padding: '48px' }}>
      <IonSpinner />
    </div>
  );
}

function LazyPage({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<PageFallback />}>
      {children}
    </Suspense>
  );
}

function TabRoutes() {
  return (
    <IonTabs>
      <IonRouterOutlet animated={false}>
        <Route exact path="/home" component={HomePage} />
        <Route exact path="/tickets" render={() => <LazyPage><TicketsPage /></LazyPage>} />
        <Route exact path="/tickets/:type/:id/edit" render={() => <LazyPage><TicketDetailPage /></LazyPage>} />
        <Route exact path="/stats" render={() => <LazyPage><StatsPage /></LazyPage>} />
        <Route exact path="/settings/:section" render={() => <LazyPage><SettingsPage /></LazyPage>} />
        <Route exact path="/settings" render={() => <LazyPage><SettingsPage /></LazyPage>} />
        <Route exact path="/">
          <Redirect to="/home" />
        </Route>
      </IonRouterOutlet>

      <IonTabBar slot="bottom">
        <IonTabButton tab="home" href="/home">
          <Home size={20} />
          <IonLabel>首页</IonLabel>
        </IonTabButton>
        <IonTabButton tab="tickets" href="/tickets">
          <Ticket size={20} />
          <IonLabel>车票</IonLabel>
        </IonTabButton>
        <IonTabButton tab="stats" href="/stats">
          <BarChart3 size={20} />
          <IonLabel>统计</IonLabel>
        </IonTabButton>
        <IonTabButton tab="settings" href="/settings">
          <Settings size={20} />
          <IonLabel>设置</IonLabel>
        </IonTabButton>
      </IonTabBar>
    </IonTabs>
  );
}

const AppRouter: React.FC = () => (
  <IonRouterOutlet animated={false}>
    <Route exact path="/map" render={() => <LazyPage><MapPage /></LazyPage>} />
    <Route render={() => <TabRoutes />} />
  </IonRouterOutlet>
);

export default AppRouter;
