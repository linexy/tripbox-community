import { useMemo, useState, useEffect, useRef } from 'react';
import type { TrainTicket } from '@tripbox/shared';
import { isToday } from '@tripbox/shared';
import {
  fetchStationScreen,
  fetchArrivalScreen,
} from '../services/checkingPortService';

const INITIAL_FETCH_DELAY_MS = 1200;

function normalizeTrainNo(value: string) {
  return value.replace(/\s+/g, '').replace(/次$/u, '').trim().toLowerCase();
}

export type TrainStatus = '正常' | '晚点' | '检票中' | '运行中' | '已到达';

export interface TrainLiveStatus {
  status: TrainStatus;
  delayMinutes: number;
  /** 运行中时的进度 0~1 */
  progress: number;
}

interface ApiRecord {
  waitingState: string;
  departureDelayMinutes: number;
  arrivalDelayMinutes: number | null;
  /** 是否从到达大屏获取 */
  fromArrival: boolean;
}

function parseDelayMinutes(stateText: string) {
  const match = stateText.match(/(\d+)/);
  return stateText.includes('晚点') && match ? parseInt(match[1], 10) : 0;
}

function getDepartureDelayMinutes(api: ApiRecord | undefined) {
  if (!api) {
    return 0;
  }

  if (api.departureDelayMinutes > 0) {
    return api.departureDelayMinutes;
  }

  return api.fromArrival ? (api.arrivalDelayMinutes ?? 0) : 0;
}

function getArrivalDelayMinutes(api: ApiRecord | undefined) {
  if (!api) {
    return 0;
  }

  if (api.arrivalDelayMinutes != null) {
    return api.arrivalDelayMinutes;
  }

  return getDepartureDelayMinutes(api);
}

function getActualDepartureAt(ticket: TrainTicket, api: ApiRecord | undefined) {
  const dep = ticket.departureTime ? new Date(ticket.departureTime).getTime() : 0;
  if (dep <= 0) {
    return 0;
  }

  return dep + getDepartureDelayMinutes(api) * 60 * 1000;
}

function getActualArrivalAt(ticket: TrainTicket, api: ApiRecord | undefined) {
  const arr = ticket.arrivalTime ? new Date(ticket.arrivalTime).getTime() : 0;
  if (arr <= 0) {
    return 0;
  }

  return arr + getArrivalDelayMinutes(api) * 60 * 1000;
}

/**
 * 计算单张火车票的实时状态
 */
function calcStatus(
  ticket: TrainTicket,
  api: ApiRecord | undefined,
): TrainLiveStatus {
  const now = Date.now();
  const dep = ticket.departureTime ? new Date(ticket.departureTime).getTime() : 0;
  const arr = ticket.arrivalTime ? new Date(ticket.arrivalTime).getTime() : 0;
  const departureDelayMinutes = getDepartureDelayMinutes(api);
  const arrivalDelayMinutes = getArrivalDelayMinutes(api);
  const realDep = getActualDepartureAt(ticket, api);
  const realArr = getActualArrivalAt(ticket, api);

  // 已到达：当前时间 >= 预计到达时间（含晚点）
  if (arr > 0 && now >= realArr) {
    return { status: '已到达', delayMinutes: arrivalDelayMinutes, progress: 1 };
  }

  // 运行中：当前时间 >= 实际出发时间
  if (dep > 0 && now >= realDep) {
    const total = Math.max(realArr - realDep, arr - dep, 1);
    const elapsed = now - realDep;
    const progress = total > 0 ? Math.min(elapsed / total, 1) : 0;
    return { status: '运行中', delayMinutes: arrivalDelayMinutes, progress };
  }

  // 出发前但已知晚点：当前时间还没到实际出发时间
  if (dep > 0 && departureDelayMinutes > 0 && now < realDep) {
    return { status: '晚点', delayMinutes: departureDelayMinutes, progress: 0 };
  }

  // 出发前：使用出发大屏 API 状态
  if (api && !api.fromArrival) {
    if (api.waitingState.includes('检票')) {
      return { status: '检票中', delayMinutes: departureDelayMinutes, progress: 0 };
    }
    if (api.waitingState.includes('晚点')) {
      return { status: '晚点', delayMinutes: departureDelayMinutes, progress: 0 };
    }
  }

  return { status: '正常', delayMinutes: 0, progress: 0 };
}

/**
 * 获取今日火车票的实时状态
 * - 出发前：查出发站出发大屏 (screenFlag=0)
 * - 出发后：查到达站到达大屏 (screenFlag=1)
 * 每 5 分钟拉 API，每 30 秒重算状态
 */
export function useTrainLiveStatus(tickets: TrainTicket[] | undefined, enabled = true) {
  const [statusMap, setStatusMap] = useState<Record<string, TrainLiveStatus>>({});
  const [apiData, setApiData] = useState<Record<string, ApiRecord>>({});
  const apiDataRef = useRef<Record<string, ApiRecord>>({});

  const todayTickets = useMemo(() => tickets?.filter(
    (t) => t.departureTime && isToday(t.departureTime),
  ) ?? [], [tickets]);

  // 纳入 updatedAt：票据编辑后 key 变化，轮询会使用新数据重建
  const ticketKey = todayTickets.map((t) => `${t.id}:${t.updatedAt}`).join(',');

  useEffect(() => {
    apiDataRef.current = apiData;
  }, [apiData]);

  // 定期拉取 API
  useEffect(() => {
    if (!enabled || todayTickets.length === 0) return;

    let cancelled = false;
    let startTimer: ReturnType<typeof setTimeout> | null = null;

    const fetchAll = async () => {
      const now = Date.now();
      const previousApiData = apiDataRef.current;
      const newApiData: Record<string, ApiRecord> = {};

      // 分组：
      // - 实际出发前：查出发站
      // - 计划出发后但状态未稳定：同时查出发站和到达站，兼容晚点后仍未开车
      // - 已确认进入到达阶段：查到达站
      const departureQueries = new Map<string, TrainTicket[]>(); // 出发站 → tickets
      const arrivalQueries = new Map<string, TrainTicket[]>();   // 到达站 → tickets

      for (const t of todayTickets) {
        const previous = previousApiData[t.id];
        const dep = new Date(t.departureTime!).getTime();
        const actualDep = getActualDepartureAt(t, previous);
        const actualArr = getActualArrivalAt(t, previous);
        // 已到达的不查
        if (actualArr > 0 && now >= actualArr + 60 * 60 * 1000) continue; // 到达后1小时停止查询

        if (previous) {
          newApiData[t.id] = previous;
        }

        const shouldQueryDeparture = now < actualDep || (!previous?.fromArrival && now >= dep);
        const shouldQueryArrival = now >= dep;

        if (shouldQueryDeparture) {
          const list = departureQueries.get(t.departureStation) ?? [];
          list.push(t);
          departureQueries.set(t.departureStation, list);
        }

        if (shouldQueryArrival) {
          const list = arrivalQueries.get(t.arrivalStation) ?? [];
          list.push(t);
          arrivalQueries.set(t.arrivalStation, list);
        }
      }

      const [departureResults, arrivalResults] = await Promise.all([
        Promise.allSettled(
          [...departureQueries.entries()].map(async ([station, stationTickets]) => ({
            stationTickets,
            screens: await fetchStationScreen(station),
          })),
        ),
        Promise.allSettled(
          [...arrivalQueries.entries()].map(async ([station, stationTickets]) => ({
            stationTickets,
            screens: await fetchArrivalScreen(station),
          })),
        ),
      ]);

      for (const result of departureResults) {
        if (result.status !== 'fulfilled') continue;

        const screenMap = new Map(
          result.value.screens.map((screen) => [normalizeTrainNo(screen.trainNo), screen]),
        );

        for (const ticket of result.value.stationTickets) {
          const match = screenMap.get(normalizeTrainNo(ticket.trainNumber));
          if (!match) continue;

          const previous = previousApiData[ticket.id];
          newApiData[ticket.id] = {
            waitingState: match.waitingState,
            departureDelayMinutes: parseDelayMinutes(match.waitingState),
            arrivalDelayMinutes: previous?.arrivalDelayMinutes ?? null,
            fromArrival: false,
          };
        }
      }

      for (const result of arrivalResults) {
        if (result.status !== 'fulfilled') continue;

        const screenMap = new Map(
          result.value.screens.map((screen) => [normalizeTrainNo(screen.trainNo), screen]),
        );

        for (const ticket of result.value.stationTickets) {
          const match = screenMap.get(normalizeTrainNo(ticket.trainNumber));
          if (!match) continue;

          const previous = newApiData[ticket.id] ?? previousApiData[ticket.id];
          const arrivalDelayMinutes = parseDelayMinutes(match.arrivalState);
          newApiData[ticket.id] = {
            waitingState: match.arrivalState,
            departureDelayMinutes: previous?.departureDelayMinutes ?? arrivalDelayMinutes,
            arrivalDelayMinutes,
            fromArrival: true,
          };
        }
      }

      if (!cancelled) {
        setApiData(newApiData);
      }
    };

    startTimer = setTimeout(() => {
      void fetchAll();
    }, INITIAL_FETCH_DELAY_MS);
    const timer = setInterval(() => {
      void fetchAll();
    }, 5 * 60 * 1000);

    return () => {
      cancelled = true;
      if (startTimer) clearTimeout(startTimer);
      clearInterval(timer);
    };
  }, [enabled, ticketKey]);

  // 每 30 秒重算状态
  useEffect(() => {
    if (!enabled || todayTickets.length === 0) {
      setStatusMap({});
      return;
    }

    const compute = () => {
      const map: Record<string, TrainLiveStatus> = {};
      for (const ticket of todayTickets) {
        map[ticket.id] = calcStatus(ticket, apiData[ticket.id]);
      }
      setStatusMap(map);
    };

    compute();
    const timer = setInterval(compute, 30 * 1000);
    return () => clearInterval(timer);
  }, [enabled, ticketKey, apiData]);

  return statusMap;
}
