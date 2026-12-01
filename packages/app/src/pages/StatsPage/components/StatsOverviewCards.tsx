import { PlaneTakeoff, Wallet, Milestone, Clock3 } from 'lucide-react';
import { formatPrice } from '@tripbox/shared';
import { formatStatDuration, type TicketStatsSnapshot } from '../stats';

interface Props {
  stats: TicketStatsSnapshot;
}

interface CardConfig {
  label: string;
  value: string;
  icon: React.ReactNode;
}

export default function StatsOverviewCards({ stats }: Props) {
  const iconSize = 20;

  const cards: CardConfig[] = [
    {
      label: '总出行',
      value: `${stats.totalCount}次`,
      icon: <PlaneTakeoff size={iconSize} strokeWidth={2} />,
    },
    {
      label: '总花费',
      value: formatPrice(stats.totalPrice),
      icon: <Wallet size={iconSize} strokeWidth={2} />,
    },
    {
      label: '总里程',
      value: `${Math.round(stats.totalDistance).toLocaleString()} km`,
      icon: <Milestone size={iconSize} strokeWidth={2} />,
    },
    {
      label: '总时长',
      value: formatStatDuration(stats.totalDuration),
      icon: <Clock3 size={iconSize} strokeWidth={2} />,
    },
  ];

  return (
    <section className="stats-overview-grid">
      {cards.map((card) => (
        <article key={card.label} className="stats-overview-card">
          <div className="stats-overview-icon">
            {card.icon}
          </div>
          <div className="stats-overview-body">
            <p className="stats-overview-label">{card.label}</p>
            <p className="stats-overview-value">{card.value}</p>
          </div>
        </article>
      ))}
    </section>
  );
}
