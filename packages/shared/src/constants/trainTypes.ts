import type { TrainCategory } from '../types/ticket';

const VALID_CATEGORIES = new Set<TrainCategory>(['G', 'D', 'C', 'Z', 'T', 'K', 'L', 'S', 'Y']);

/**
 * 从车次号推导车次类型
 * G1234 -> G, D5678 -> D, 1234 -> other
 */
export function getTrainCategory(trainNumber: string): TrainCategory {
  const prefix = trainNumber.trim().charAt(0).toUpperCase();
  if (VALID_CATEGORIES.has(prefix as TrainCategory)) {
    return prefix as TrainCategory;
  }
  return 'other';
}
