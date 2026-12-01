import { useLiveQuery } from 'dexie-react-hooks';
import type { Ticket, TrainTicket } from '@tripbox/shared';
import db from '../db/database';

interface HomeTicketsSnapshot {
  allTickets: Ticket[];
  upcomingTickets: Ticket[];
  trainTickets: TrainTicket[];
  counts: {
    train: number;
    flight: number;
  };
}

function byDepartureDesc(left: Ticket, right: Ticket) {
  const leftTime = left.departureTime ? new Date(left.departureTime).getTime() : Number.NEGATIVE_INFINITY;
  const rightTime = right.departureTime ? new Date(right.departureTime).getTime() : Number.NEGATIVE_INFINITY;
  return rightTime - leftTime;
}

function byDepartureAsc(left: Ticket, right: Ticket) {
  const leftTime = left.departureTime ? new Date(left.departureTime).getTime() : Number.POSITIVE_INFINITY;
  const rightTime = right.departureTime ? new Date(right.departureTime).getTime() : Number.POSITIVE_INFINITY;
  return leftTime - rightTime;
}

export function useHomeTickets() {
  const snapshot = useLiveQuery<HomeTicketsSnapshot>(async () => {
    const [rawTrainTickets, rawFlightTickets] = await Promise.all([
      db.trainTickets.toArray(),
      db.flightTickets.toArray(),
    ]);

    const trainTickets = rawTrainTickets.filter((ticket) => ticket.deletedAt === null);
    const flightTickets = rawFlightTickets.filter((ticket) => ticket.deletedAt === null);
    const allTickets: Ticket[] = [...trainTickets, ...flightTickets].sort(byDepartureDesc);
    const now = Date.now();
    const upcomingTickets = allTickets
      .filter((ticket) => ticket.departureTime && new Date(ticket.departureTime).getTime() > now)
      .slice()
      .sort(byDepartureAsc);

    return {
      allTickets,
      upcomingTickets,
      trainTickets: trainTickets.sort(byDepartureDesc) as TrainTicket[],
      counts: {
        train: trainTickets.length,
        flight: flightTickets.length,
      },
    };
  }, []);

  return snapshot;
}
