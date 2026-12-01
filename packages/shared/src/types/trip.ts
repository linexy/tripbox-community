import type { SyncMeta } from './ticket';

/**
 * 行程分组 - 将多张车票归为一次行程
 * 例：北京→上海→北京 往返为一个 Trip，包含两张车票
 */
export interface Trip extends SyncMeta {
  /** 行程名称 (用户可编辑) */
  name: string;
  /** 有序的车票 ID 列表 */
  ticketIds: string[];
  /** 最早出发时间 (计算得出) */
  startTime: string;
  /** 最晚到达时间 (计算得出) */
  endTime: string;
  /** 是否往返 */
  isRoundTrip: boolean;
}
