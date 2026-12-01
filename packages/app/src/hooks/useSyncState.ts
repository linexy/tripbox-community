import { useSyncExternalStore } from 'react';
import { getSyncState, subscribeSyncState } from '../services/syncService';

export function useSyncState() {
  return useSyncExternalStore(subscribeSyncState, getSyncState, getSyncState);
}
