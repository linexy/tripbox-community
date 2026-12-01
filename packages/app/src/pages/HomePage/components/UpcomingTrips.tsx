import type { Ticket } from '@tripbox/shared';
import { isToday } from '@tripbox/shared';
import UpcomingTicketCard from './UpcomingTicketCard';
import './HomeComponents.css';

interface UpcomingTripsProps {
  tickets: Ticket[];
  limit?: number;
}

const UpcomingTrips: React.FC<UpcomingTripsProps> = ({ tickets, limit = 10 }) => {
  // Exclude today's tickets (shown separately)
  const upcoming = tickets.filter((t) => !(t.departureTime && isToday(t.departureTime))).slice(0, limit);
  if (upcoming.length === 0) return null;

  return (
    <div className="upcoming-section">
      <h3 className="section-title">近期行程</h3>
      {upcoming.map((ticket) => (
        <UpcomingTicketCard key={ticket.id} ticket={ticket} />
      ))}
    </div>
  );
};

export default UpcomingTrips;
