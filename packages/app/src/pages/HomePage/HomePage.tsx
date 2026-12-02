import {
  IonContent,
  IonHeader,
  IonPage,
  IonTitle,
  IonToolbar,
  IonSpinner,
} from '@ionic/react';
import { Plane } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isToday } from '@tripbox/shared';
import { isAndroidNative } from '../../utils/platform';
import { useHomeTickets } from '../../hooks/useHomeTickets';
import { useCheckingPortUpdater } from '../../hooks/useCheckingPortUpdater';
import { useTrainLiveStatus } from '../../hooks/useTrainLiveStatus';
import TripCountdown from './components/TripCountdown';
import TodayTrips from './components/TodayTrips';
import UpcomingTrips from './components/UpcomingTrips';
import './components/HomeComponents.css';

const HomePage: React.FC = () => {
  const appName = isAndroidNative() ? 'tripbox' : 'TripBox';
  const homeSnapshot = useHomeTickets();
  const allTickets = homeSnapshot?.allTickets;
  const upcoming = homeSnapshot?.upcomingTickets;
  const counts = homeSnapshot?.counts;
  const trainTickets = homeSnapshot?.trainTickets;
  const [enableLiveFeatures, setEnableLiveFeatures] = useState(false);
  const isLoading = homeSnapshot === undefined;
  const nextTicket = upcoming?.[0];

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setEnableLiveFeatures(true);
    }, 800);

    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const warmupPages = () => {
      void import('../TicketsPage/TicketsPage');
      void import('../SettingsPage/SettingsPage');
      void import('../StatsPage/StatsPage');
    };

    const requestIdle = (window as Window & {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    }).requestIdleCallback;

    if (requestIdle) {
      const idleId = requestIdle(() => {
        warmupPages();
      }, { timeout: 2000 });

      return () => {
        (window as Window & { cancelIdleCallback?: (handle: number) => void }).cancelIdleCallback?.(idleId);
      };
    }

    const warmup = window.setTimeout(warmupPages, 1500);
    return () => window.clearTimeout(warmup);
  }, []);

  // 自动更新今日出发火车票的检票口信息（延后启动，避免阻塞首屏）
  useCheckingPortUpdater(trainTickets, enableLiveFeatures);

  // 获取今日火车票实时状态（延后启动，避免阻塞首屏）
  const statusMap = useTrainLiveStatus(trainTickets, enableLiveFeatures);

  // 判断是否有今日行程（排除已到达的）
  const hasTodayTrips = allTickets?.some((t) => {
    if (!t.departureTime || !isToday(t.departureTime)) return false;
    const status = statusMap[t.id];
    return status?.status !== '已到达';
  }) ?? false;

  const hasUpcomingTrips = (upcoming?.length ?? 0) > 0;
  const hasVisibleTrips = hasTodayTrips || hasUpcomingTrips;

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonTitle>{appName}</IonTitle>
        </IonToolbar>
      </IonHeader>
      <IonContent fullscreen>
        <IonHeader collapse="condense">
          <IonToolbar>
            <IonTitle size="large">{appName}</IonTitle>
          </IonToolbar>
        </IonHeader>

        {isLoading && (
          <div style={{ textAlign: 'center', padding: '48px' }}>
            <IonSpinner />
          </div>
        )}

        {!isLoading && !hasVisibleTrips && (
          <div className="empty-state">
            <Plane className="empty-icon" size={48} />
            <h2>暂无待出行行程</h2>
            <p>前往车票页面添加您的第一张车票</p>
            {counts && (counts.train > 0 || counts.flight > 0) && (
              <p style={{ marginTop: 12, opacity: 0.5 }}>
                已收集 {counts.train} 张火车票、{counts.flight} 张飞机票
              </p>
            )}
          </div>
        )}

        {!isLoading && hasVisibleTrips && (
          <>
            {/* 有今日行程时不显示倒计时 */}
            {!hasTodayTrips && nextTicket && <TripCountdown ticket={nextTicket} />}
            <TodayTrips tickets={allTickets ?? []} statusMap={statusMap} />
            <UpcomingTrips tickets={upcoming ?? []} />
          </>
        )}
      </IonContent>
    </IonPage>
  );
};

export default HomePage;
