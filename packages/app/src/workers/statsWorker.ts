import {
  buildTicketStats,
  getAvailableStatsYears,
  type StatsYearValue,
  type TicketStatsWorkerPayload,
} from '../pages/StatsPage/stats';
import type { Ticket } from '@tripbox/shared';

interface StatsWorkerRequest {
  id: number;
  tickets: Ticket[];
  selectedYear: StatsYearValue;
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

declare const self: Worker;

self.onmessage = (event: MessageEvent<StatsWorkerRequest>) => {
  const { id, tickets, selectedYear } = event.data;

  try {
    const availableYears = getAvailableStatsYears(tickets);
    const normalizedYear = availableYears.includes(selectedYear)
      ? selectedYear
      : (availableYears[0] ?? selectedYear);

    const response: StatsWorkerSuccessResponse = {
      id,
      ok: true,
      payload: {
        availableYears,
        selectedYear: normalizedYear,
        stats: buildTicketStats(tickets, normalizedYear),
      },
    };
    self.postMessage(response satisfies StatsWorkerResponse);
  } catch (error) {
    const response: StatsWorkerErrorResponse = {
      id,
      ok: false,
      message: error instanceof Error ? error.message : '统计计算失败',
    };
    self.postMessage(response satisfies StatsWorkerResponse);
  }
};
