import type { Ticket } from '@tripbox/shared';
import { isToday } from '@tripbox/shared';
import type { TrainLiveStatus } from '../../../hooks/useTrainLiveStatus';
import TodayTicketCard from './TodayTicketCard';
import './HomeComponents.css';

interface TodayTripsProps {
  tickets: Ticket[];
  statusMap: Record<string, TrainLiveStatus>;
}

const TodayTrips: React.FC<TodayTripsProps> = ({ tickets, statusMap }) => {
  const todayTickets = tickets.filter((t) => {
    if (!t.departureTime || !isToday(t.departureTime)) return false;
    // 已到达的不显示
    const status = statusMap[t.id];
    if (status?.status === '已到达') return false;
    return true;
  }).sort((a, b) => {
    const left = a.departureTime ? new Date(a.departureTime).getTime() : Number.POSITIVE_INFINITY;
    const right = b.departureTime ? new Date(b.departureTime).getTime() : Number.POSITIVE_INFINITY;
    return left - right;
  });

  if (todayTickets.length === 0) return null;

  return (
    <div className="today-section">
      <h3 className="section-title">今日行程</h3>
      {todayTickets.map((ticket) => (
        <TodayTicketCard
          key={ticket.id}
          ticket={ticket}
          liveStatus={statusMap[ticket.id]}
        />
      ))}
    </div>
  );
};

export default TodayTrips;
