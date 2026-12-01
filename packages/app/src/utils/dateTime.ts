import { getCurrentDateKeyCN, getDateKeyCN } from '@tripbox/shared';

// 与 shared 重复的时区工具统一 re-export,保持既有 import 路径不变
export {
  getDateKeyCN,
  getCurrentDateKeyCN,
  getYearCN,
  getCurrentYearCN,
} from '@tripbox/shared';

/** 计算目标日期距今天的天数 (按中国时区日期边界) */
export function getDaysUntilCN(dateStr: string | null): number | null {
  if (!dateStr) return null;

  const targetKey = getDateKeyCN(dateStr);
  const currentKey = getCurrentDateKeyCN();

  const [targetYear, targetMonth, targetDay] = targetKey.split('-').map(Number);
  const [currentYear, currentMonth, currentDay] = currentKey.split('-').map(Number);

  const targetUtc = Date.UTC(targetYear, targetMonth - 1, targetDay);
  const currentUtc = Date.UTC(currentYear, currentMonth - 1, currentDay);

  return Math.round((targetUtc - currentUtc) / (1000 * 60 * 60 * 24));
}
