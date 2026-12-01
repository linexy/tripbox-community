import { useEffect, useMemo, useRef, useState } from 'react';
import { getCurrentYearCN, type Ticket } from '@tripbox/shared';
import {
  buildTicketStats,
  getAvailableStatsYears,
  type StatsYearValue,
  type TicketStatsSnapshot,
  type TicketStatsWorkerPayload,
} from '../pages/StatsPage/stats';

interface TicketStatsState {
  availableYears: StatsYearValue[];
  selectedYear: StatsYearValue;
  stats: TicketStatsSnapshot;
  loading: boolean;
  error: string | null;
}

interface StatsWorkerSuccessResponse {
  id: number;
  ok: true;
  payload: TicketStatsWorkerPayload;
}

interface StatsWorkerErrorResponse {
  id: number;
  ok: false;
  message: string;
}

type StatsWorkerResponse = StatsWorkerSuccessResponse | StatsWorkerErrorResponse;

function buildSyncState(tickets: Ticket[], selectedYear: StatsYearValue): TicketStatsState {
  const availableYears = getAvailableStatsYears(tickets);
  const normalizedYear = availableYears.includes(selectedYear)
    ? selectedYear
    : (availableYears[0] ?? getCurrentYearCN());

  return {
    availableYears,
    selectedYear: normalizedYear,
    stats: buildTicketStats(tickets, normalizedYear),
    loading: false,
    error: null,
  };
}

export function useTicketStats(tickets: Ticket[] | undefined, selectedYear: StatsYearValue) {
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const ticketsKey = useMemo(() => {
    if (!tickets) {
      return '__loading__';
    }

    if (tickets.length === 0) {
      return '__empty__';
    }

    return tickets
      .map((ticket) => `${ticket.id}:${ticket.updatedAt}:${ticket.departureTime ?? ''}`)
      .join('|');
  }, [tickets]);

  const [state, setState] = useState<TicketStatsState | null>(() => (
    tickets && typeof Worker === 'undefined' ? buildSyncState(tickets, selectedYear) : null
  ));

  useEffect(() => {
    if (!tickets) {
      setState(null);
      return;
    }

    if (typeof Worker === 'undefined') {
      setState(buildSyncState(tickets, selectedYear));
      return;
    }

    if (!workerRef.current) {
      workerRef.current = new Worker(new URL('../workers/statsWorker.ts', import.meta.url), {
        type: 'module',
      });
    }

    const worker = workerRef.current;
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;

    setState((current) => (current ? { ...current, loading: true, error: null } : current));

    const handleMessage = (event: MessageEvent<StatsWorkerResponse>) => {
      const payload = event.data;
      if (payload.id !== requestId) {
        return;
      }

      if (payload.ok) {
        setState({
          ...payload.payload,
          loading: false,
          error: null,
        });
        return;
      }

      setState((current) => ({
        ...(current ?? buildSyncState(tickets, selectedYear)),
        loading: false,
        error: payload.message,
      }));
    };

    const handleError = (event: ErrorEvent) => {
      if (requestIdRef.current !== requestId) {
        return;
      }
      setState((current) => ({
        ...(current ?? buildSyncState(tickets, selectedYear)),
        loading: false,
        error: event.message || '统计计算失败',
      }));
    };

    worker.addEventListener('message', handleMessage);
    worker.addEventListener('error', handleError);
    worker.postMessage({
      id: requestId,
      tickets,
      selectedYear,
    });

    return () => {
      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);
    };
  }, [ticketsKey, selectedYear]);

  useEffect(() => () => {
    workerRef.current?.terminate();
    workerRef.current = null;
  }, []);

  return state;
}
