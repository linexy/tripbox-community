import { z } from 'zod';
import { isoDateTimeSchema, nonEmptyStringSchema, nullableIsoDateTimeSchema } from './common';

export const syncTableValues = ['train_tickets', 'flight_tickets', 'trips'] as const;
export const syncTableSchema = z.enum(syncTableValues);

export const syncChangeSchema = z.object({
  table: syncTableSchema,
  id: nonEmptyStringSchema,
  data: z.record(z.unknown()),
  syncVersion: z.number().int().min(0),
  updatedAt: isoDateTimeSchema,
  deletedAt: nullableIsoDateTimeSchema,
});

export const syncPushPayloadSchema = z.object({
  deviceId: nonEmptyStringSchema,
  lastSyncVersion: z.number().int().min(0),
  changes: z.array(syncChangeSchema),
});

export const syncPullRequestSchema = z.object({
  deviceId: nonEmptyStringSchema,
  lastSyncVersion: z.number().int().min(0),
});

export const syncConflictSchema = z.object({
  id: nonEmptyStringSchema,
  table: syncTableSchema,
  clientVersion: syncChangeSchema,
  serverVersion: syncChangeSchema,
  resolution: z.enum(['server_wins', 'client_wins', 'merged']),
});

export const syncPullResponseSchema = z.object({
  changes: z.array(syncChangeSchema),
  currentSyncVersion: z.number().int().min(0),
  hasMore: z.boolean(),
});

export const syncPushResponseSchema = z.object({
  accepted: z.array(nonEmptyStringSchema),
  conflicts: z.array(syncConflictSchema),
  serverVersion: z.number().int().min(0),
});

export const syncMetaRecordSchema = z.object({
  id: nonEmptyStringSchema,
  lastSyncVersion: z.number().int().min(0),
  lastSyncTime: isoDateTimeSchema,
  serverUrl: nonEmptyStringSchema,
});

export function parseSyncPushPayload(input: unknown) {
  return syncPushPayloadSchema.parse(input);
}

export function parseSyncPullRequest(input: unknown) {
  return syncPullRequestSchema.parse(input);
}

export function parseSyncPullResponse(input: unknown) {
  return syncPullResponseSchema.parse(input);
}

export function parseSyncPushResponse(input: unknown) {
  return syncPushResponseSchema.parse(input);
}

export function parseSyncMetaRecord(input: unknown) {
  return syncMetaRecordSchema.parse(input);
}
