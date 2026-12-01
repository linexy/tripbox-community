import { useLiveQuery } from 'dexie-react-hooks';
import db from '../db/database';
import type { Ticket } from '@tripbox/shared';

/** 获取所有车票 (火车+飞机，按出发时间倒序) */
export function useAllTickets(): Ticket[] | undefined {
  return useLiveQuery(async () => {
    const [trains, flights] = await Promise.all([
      db.trainTickets.filter((t) => t.deletedAt === null).toArray(),
      db.flightTickets.filter((t) => t.deletedAt === null).toArray(),
    ]);
    const all: Ticket[] = [...trains, ...flights];
    all.sort((a, b) => {
      const ta = a.departureTime ? new Date(a.departureTime).getTime() : Number.NEGATIVE_INFINITY;
      const tb = b.departureTime ? new Date(b.departureTime).getTime() : Number.NEGATIVE_INFINITY;
      if (ta === tb) return 0;
      return tb - ta; // 倒序
    });
    return all;
  });
}
