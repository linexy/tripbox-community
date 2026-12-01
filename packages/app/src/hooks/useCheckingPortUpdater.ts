import { useEffect, useMemo, useRef } from 'react';
import type { TrainTicket } from '@tripbox/shared';
import { isToday } from '@tripbox/shared';
import { fetchStationScreen } from '../services/checkingPortService';
import db from '../db/database';

const INITIAL_DELAY_MS = 1500;

function normalizeTrainNo(value: string) {
  return value.replace(/\s+/g, '').replace(/次$/u, '').trim().toLowerCase();
}

/**
 * 自动更新今日出发火车票的检票口信息
 * 每 10 分钟轮询一次 Ctrip 车站大屏接口
 * 仅针对今天出发且出发时间在未来的车票
 */
export function useCheckingPortUpdater(tickets: TrainTicket[] | undefined, enabled = true) {
  const timerRef = useRef<ReturnType<typeof setInterval>>();
  const startTimerRef = useRef<ReturnType<typeof setTimeout>>();

  const todayFutureTickets = useMemo(() => tickets?.filter(
    (t) =>
      t.departureTime &&
      isToday(t.departureTime) &&
      new Date(t.departureTime).getTime() > Date.now(),
  ) ?? [], [tickets]);

  // 切换车次或出发站后立即重新匹配站屏；写回检票口本身不重启轮询。
  const ticketKey = useMemo(
    () => JSON.stringify(todayFutureTickets.map(t => [t.id, t.departureStation, t.trainNumber])),
    [todayFutureTickets],
  );

  const ticketsRef = useRef(todayFutureTickets);
  ticketsRef.current = todayFutureTickets;

  useEffect(() => {
    if (!enabled) return;
    if (!ticketKey) return;

    let cancelled = false;

    const update = async () => {
      const stationMap = new Map<string, TrainTicket[]>();

      for (const ticket of ticketsRef.current) {
        const timeUntil = new Date(ticket.departureTime!).getTime() - Date.now();
        if (timeUntil < 0) continue;

        const stationTickets = stationMap.get(ticket.departureStation) ?? [];
        stationTickets.push(ticket);
        stationMap.set(ticket.departureStation, stationTickets);
      }

      const results = await Promise.allSettled(
        [...stationMap.entries()].map(async ([station, stationTickets]) => {
          const screens = await fetchStationScreen(station);
          return { stationTickets, screens };
        }),
      );

      if (cancelled) return;

      for (const result of results) {
        if (result.status !== 'fulfilled') continue;

        const screenMap = new Map(
          result.value.screens.map((screen) => [normalizeTrainNo(screen.trainNo), screen]),
        );

        for (const ticket of result.value.stationTickets) {
          if (cancelled) return;
          const match = screenMap.get(normalizeTrainNo(ticket.trainNumber));
          const checkingPort = match?.checkingPort?.split('/').slice(1).join('/') || match?.checkingPort || '';

          if (
            checkingPort &&
            checkingPort !== ticket.checkingPort
          ) {
            // 轻量更新：只写 checkingPort，避免走全量 updateTrainTicket（校验 + 距离/车型推断）
            await db.trainTickets.update(ticket.id, { checkingPort });
          }
        }
      }
    };

    // Delay non-critical background work to improve first paint
    startTimerRef.current = setTimeout(() => {
      if (cancelled) return;
      void update();
      timerRef.current = setInterval(update, 10 * 60 * 1000);
    }, INITIAL_DELAY_MS);

    return () => {
      cancelled = true;
      if (startTimerRef.current) clearTimeout(startTimerRef.current);
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [enabled, ticketKey]);
}
