import {
  IonContent,
  IonHeader,
  IonPage,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { useState } from 'react';
import { useHistory } from 'react-router-dom';
import { getCurrentYearCN } from '@tripbox/shared';
import {
  BarChart3,
  Train,
  Blocks,
  Route,
  MapPin,
  CalendarDays,
  Clock,
  Plane,
  Map,
} from 'lucide-react';
import { ALL_STATS_KEY, type StatsYearValue } from './stats';
import { useAllTickets } from '../../hooks/useTickets';
import { useTicketStats } from '../../hooks/useTicketStats';
import StatsOverviewCards from './components/StatsOverviewCards';
import TrainTypeChart from './components/TrainTypeChart';
import TrainCategoryChart from './components/TrainCategoryChart';
import TopRoutesChart from './components/TopRoutesChart';
import TopStationsChart from './components/TopStationsChart';
import WeekdayChart from './components/WeekdayChart';
import HourlyChart from './components/HourlyChart';
import AirlineChart from './components/AirlineChart';
import TravelPatternChart from './components/TravelPatternChart';
import StatsRankModal from './components/StatsRankModal';
import './StatsPage.css';

function SectionCard({
  icon,
  title,
  note,
  action,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  note?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="stats-section">
      <div className="stats-section-head">
        <div className="stats-section-title-row">
          <span className="stats-section-icon">{icon}</span>
          <h2 className="stats-section-title">{title}</h2>
        </div>
        {action ?? (note ? <span className="stats-section-note">{note}</span> : null)}
      </div>
      {children}
    </section>
  );
}

const SECTION_ICON_SIZE = 18;
type StatsMoreModalType = 'routes' | 'locations' | null;

const StatsPage: React.FC = () => {
  const history = useHistory();
  const tickets = useAllTickets();
  const [selectedYear, setSelectedYear] = useState<StatsYearValue>(getCurrentYearCN());
  const [moreModalType, setMoreModalType] = useState<StatsMoreModalType>(null);
  const statsState = useTicketStats(tickets, selectedYear);
  const availableYears = statsState?.availableYears ?? [ALL_STATS_KEY, selectedYear];
  const effectiveYear = statsState?.selectedYear ?? selectedYear;
  const stats = statsState?.stats;
  const isAllStats = effectiveYear === ALL_STATS_KEY;
  const titleYearText = effectiveYear === ALL_STATS_KEY ? '全部' : `${effectiveYear} 年`;
  const emptyYearText = effectiveYear === ALL_STATS_KEY ? '全部年份' : `${effectiveYear} 年`;
  const modalTitle = moreModalType === 'routes' ? '全部高频线路' : '全部常去地点';

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonTitle>统计</IonTitle>
        </IonToolbar>
      </IonHeader>
      <IonContent fullscreen className="stats-page">
        <IonHeader collapse="condense">
          <IonToolbar>
            <IonTitle size="large">统计</IonTitle>
          </IonToolbar>
        </IonHeader>

        {tickets === undefined || !stats ? (
          <div className="stats-empty">
            <IonSpinner />
          </div>
        ) : (
          <div className="stats-shell">
            {/* Hero */}
            <section className="stats-hero">
              <p className="stats-eyebrow">Year In Review</p>
              <h1 className="stats-title">{titleYearText}出行统计</h1>
              <p className="stats-subtitle">
                {isAllStats
                  ? '多维度分析你的出行足迹，回顾这些年的旅途故事。'
                  : '多维度分析你的出行足迹，回顾这一年的旅途故事。'}
              </p>
            </section>

            {/* Year selector */}
            <div className="stats-year-strip">
              {availableYears.map((year) => (
                <button
                  key={String(year)}
                  type="button"
                  className={`stats-year-chip ${year === effectiveYear ? 'active' : ''}`}
                  onClick={() => setSelectedYear(year)}
                >
                  {year === ALL_STATS_KEY ? '全部' : `${year} 年`}
                </button>
              ))}
            </div>

            {/* Loading / Error */}
            {statsState.loading && (
              <div className="stats-loading-inline">
                <IonSpinner name="crescent" />
                <span>正在更新统计...</span>
              </div>
            )}

            {statsState.error && (
              <div className="stats-error-inline">
                统计计算失败：{statsState.error}
              </div>
            )}

            {stats.totalCount === 0 ? (
              <div className="stats-empty">
                <h2>{emptyYearText}暂无统计数据</h2>
                <p>
                  {isAllStats
                    ? '录入或同步车票后，这里会自动汇总各年的路线、频次和消费信息。'
                    : '录入或同步该年度车票后，这里会自动汇总路线、频次和消费信息。'}
                </p>
              </div>
            ) : (
              <>
                {/* Overview cards */}
                <StatsOverviewCards stats={stats} />

                {/* Travel pattern */}
                <SectionCard
                  icon={<BarChart3 size={SECTION_ICON_SIZE} />}
                  title={isAllStats ? '年度分布与消费趋势' : '月度分布与消费趋势'}
                  action={(
                    <button
                      type="button"
                      className="stats-section-action"
                      onClick={() => history.push('/map')}
                    >
                      <Map size={14} style={{ marginRight: 4, verticalAlign: -2 }} />
                      地图
                    </button>
                  )}
                >
                  <TravelPatternChart data={isAllStats ? stats.yearly : stats.monthly} mode={isAllStats ? 'year' : 'month'} />
                </SectionCard>

                {/* Train category (G/D/C/Z/T/K) */}
                {stats.trainCount > 0 && (
                  <SectionCard icon={<Train size={SECTION_ICON_SIZE} />} title="车次类型">
                    <TrainCategoryChart data={stats.trainCategoryDistribution} />
                  </SectionCard>
                )}

                {/* Train type (specific model) */}
                {stats.trainTypeDistribution.length > 0 && (
                  <SectionCard icon={<Blocks size={SECTION_ICON_SIZE} />} title="车型分布">
                    <TrainTypeChart data={stats.trainTypeDistribution} />
                  </SectionCard>
                )}

                {/* Top routes */}
                <SectionCard
                  icon={<Route size={SECTION_ICON_SIZE} />}
                  title="高频路线"
                  action={(
                    <button
                      type="button"
                      className="stats-section-action"
                      onClick={() => setMoreModalType('routes')}
                    >
                      更多
                    </button>
                  )}
                >
                  <TopRoutesChart data={stats.topRoutes} title="路线" />
                </SectionCard>

                {/* Top locations */}
                <SectionCard
                  icon={<MapPin size={SECTION_ICON_SIZE} />}
                  title="常去地点"
                  action={(
                    <button
                      type="button"
                      className="stats-section-action"
                      onClick={() => setMoreModalType('locations')}
                    >
                      更多
                    </button>
                  )}
                >
                  <TopStationsChart data={stats.topLocations} />
                </SectionCard>

                {/* Weekday */}
                <SectionCard icon={<CalendarDays size={SECTION_ICON_SIZE} />} title="星期分布">
                  <WeekdayChart data={stats.weekday} />
                </SectionCard>

                {/* Hourly */}
                <SectionCard icon={<Clock size={SECTION_ICON_SIZE} />} title="出发时段">
                  <HourlyChart data={stats.hourly} />
                </SectionCard>

                {/* Airline */}
                {stats.flightCount > 0 && (
                  <SectionCard icon={<Plane size={SECTION_ICON_SIZE} />} title="航司分布">
                    <AirlineChart data={stats.airlineDistribution} />
                  </SectionCard>
                )}
              </>
            )}
          </div>
        )}

        <StatsRankModal
          isOpen={moreModalType !== null}
          title={modalTitle}
          onClose={() => setMoreModalType(null)}
        >
          {stats && moreModalType === 'routes' ? (
            <TopRoutesChart data={stats.topRoutes} title="路线" limit={stats.topRoutes.length} />
          ) : null}
          {stats && moreModalType === 'locations' ? (
            <TopStationsChart data={stats.topLocations} limit={stats.topLocations.length} />
          ) : null}
        </StatsRankModal>
      </IonContent>
    </IonPage>
  );
};

export default StatsPage;
