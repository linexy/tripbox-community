/** 同步推送请求体 */
export interface SyncPushPayload {
  deviceId: string;
  lastSyncVersion: number;
  changes: SyncChange[];
}

/** 单条同步变更 */
export interface SyncChange {
  table: 'train_tickets' | 'flight_tickets' | 'trips';
  id: string;
  data: Record<string, unknown>;
  syncVersion: number;
  updatedAt: string;
  deletedAt: string | null;
}

/** 同步拉取请求体 */
export interface SyncPullRequest {
  deviceId: string;
  lastSyncVersion: number;
}

/** 同步拉取响应 */
export interface SyncPullResponse {
  changes: SyncChange[];
  currentSyncVersion: number;
  hasMore: boolean;
}

/** 同步推送响应 */
export interface SyncPushResponse {
  accepted: string[];
  conflicts: SyncConflict[];
  serverVersion: number;
}

/** 同步冲突 */
export interface SyncConflict {
  id: string;
  table: 'train_tickets' | 'flight_tickets' | 'trips';
  clientVersion: SyncChange;
  serverVersion: SyncChange;
  resolution: 'server_wins' | 'client_wins' | 'merged';
}

/** 同步状态元数据 (客户端本地存储) */
export interface SyncMetaRecord {
  id: string;
  lastSyncVersion: number;
  lastSyncTime: string;
  serverUrl: string;
}
