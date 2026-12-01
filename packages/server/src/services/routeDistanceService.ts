import { randomUUID } from 'node:crypto';
import type { TrainTicket } from '@tripbox/shared';
import { getDatabase, runInTransaction } from '../db/sqlite.js';

export interface RouteDistanceRecord {
  id: string;
  transportType: 'train';
  stationA: string;
  stationB: string;
  distanceKey: string;
  distanceKm: number;
  source: 'manual' | 'historical_ticket';
  confidence: 'high' | 'medium' | 'low';
  sampleCount: number;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
}

function nowIso() {
  return new Date().toISOString();
}

function normalizeStationName(value: string) {
  return value.replace(/\s+/g, '').replace(/站$/u, '').trim();
}

function buildDistanceKey(from: string, to: string) {
  const normalized = [normalizeStationName(from), normalizeStationName(to)]
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right, 'zh-CN'));

  return normalized.length === 2 ? `${normalized[0]}|${normalized[1]}` : null;
}

function splitDistanceKey(distanceKey: string) {
  const [stationA, stationB] = distanceKey.split('|');
  return { stationA, stationB };
}

function mapRow(row: {
  id: string;
  transport_type: 'train';
  station_a: string;
  station_b: string;
  distance_key: string;
  distance_km: number;
  source: 'manual' | 'historical_ticket';
  confidence: 'high' | 'medium' | 'low';
  sample_count: number;
  last_seen_at: string;
  created_at: string;
  updated_at: string;
}) {
  return {
    id: row.id,
    transportType: row.transport_type,
    stationA: row.station_a,
    stationB: row.station_b,
    distanceKey: row.distance_key,
    distanceKm: row.distance_km,
    source: row.source,
    confidence: row.confidence,
    sampleCount: row.sample_count,
    lastSeenAt: row.last_seen_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  } satisfies RouteDistanceRecord;
}

function findTrainDistance(from: string, to: string) {
  const distanceKey = buildDistanceKey(from, to);
  if (!distanceKey) {
    return null;
  }

  const db = getDatabase();
  const row = db.prepare(`
    SELECT id, transport_type, station_a, station_b, distance_key, distance_km, source, confidence, sample_count, last_seen_at, created_at, updated_at
    FROM route_distances
    WHERE transport_type = 'train'
      AND distance_key = ?
    LIMIT 1
  `).get(distanceKey) as {
    id: string;
    transport_type: 'train';
    station_a: string;
    station_b: string;
    distance_key: string;
    distance_km: number;
    source: 'manual' | 'historical_ticket';
    confidence: 'high' | 'medium' | 'low';
    sample_count: number;
    last_seen_at: string;
    created_at: string;
    updated_at: string;
  } | undefined;

  return row ? mapRow(row) : null;
}

interface UpsertTrainDistanceInput {
  from: string;
  to: string;
  distanceKm: number;
  source: 'manual' | 'historical_ticket';
  confidence: 'high' | 'medium' | 'low';
  sampleCount?: number;
  lastSeenAt?: string;
  mode?: 'increment' | 'bootstrap';
}

// 仅供已开启事务的调用方使用（runInTransaction 不支持嵌套）。
function upsertTrainDistanceInTransaction(input: UpsertTrainDistanceInput): RouteDistanceRecord | null {
  const distanceKey = buildDistanceKey(input.from, input.to);
  if (!distanceKey || !Number.isFinite(input.distanceKm) || input.distanceKm <= 0) {
    return null;
  }

  const db = getDatabase();
  const existing = db.prepare(`
    SELECT id, source, sample_count, created_at
    FROM route_distances
    WHERE transport_type = 'train'
      AND distance_key = ?
    LIMIT 1
  `).get(distanceKey) as { id: string; source: string; sample_count: number; created_at: string } | undefined;

  if (input.mode === 'bootstrap' && existing?.source === 'manual') {
    return null;
  }

  const timestamp = nowIso();
  const { stationA, stationB } = splitDistanceKey(distanceKey);
  const nextSampleCount = input.mode === 'bootstrap'
    ? (input.sampleCount ?? 1)
    : (existing?.sample_count ?? 0) + (input.sampleCount ?? 1);
  const id = existing?.id ?? randomUUID();
  const createdAt = existing?.created_at ?? timestamp;
  const lastSeenAt = input.lastSeenAt ?? timestamp;

  db.prepare(`
    INSERT INTO route_distances (
      id, transport_type, station_a, station_b, distance_key, distance_km, source, confidence, sample_count, last_seen_at, created_at, updated_at
    ) VALUES (?, 'train', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(transport_type, distance_key) DO UPDATE SET
      station_a = excluded.station_a,
      station_b = excluded.station_b,
      distance_km = excluded.distance_km,
      source = excluded.source,
      confidence = excluded.confidence,
      sample_count = excluded.sample_count,
      last_seen_at = excluded.last_seen_at,
      updated_at = excluded.updated_at
  `).run(
    id,
    stationA,
    stationB,
    distanceKey,
    input.distanceKm,
    input.source,
    input.confidence,
    nextSampleCount,
    lastSeenAt,
    createdAt,
    timestamp,
  );

  return {
    id,
    transportType: 'train',
    stationA,
    stationB,
    distanceKey,
    distanceKm: input.distanceKm,
    source: input.source,
    confidence: input.confidence,
    sampleCount: nextSampleCount,
    lastSeenAt,
    createdAt,
    updatedAt: timestamp,
  } satisfies RouteDistanceRecord;
}

function upsertTrainDistance(input: UpsertTrainDistanceInput) {
  return runInTransaction(() => upsertTrainDistanceInTransaction(input));
}

function bootstrapTrainDistancesFromHistoricalTickets() {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT data_json, updated_at
    FROM train_tickets
    WHERE deleted_at IS NULL
  `).all() as Array<{ data_json: string; updated_at: string }>;

  const grouped = new Map<string, Array<{ distanceKm: number; updatedAt: string }>>();
  for (const row of rows) {
    let ticket: TrainTicket;
    try {
      ticket = JSON.parse(row.data_json) as TrainTicket;
    } catch (error) {
      console.warn('跳过无法解析的历史火车票数据:', error);
      continue;
    }
    if (!ticket.departureStation || !ticket.arrivalStation || ticket.distance == null || ticket.distance <= 0) {
      continue;
    }

    const distanceKey = buildDistanceKey(ticket.departureStation, ticket.arrivalStation);
    if (!distanceKey) {
      continue;
    }

    const bucket = grouped.get(distanceKey) ?? [];
    bucket.push({ distanceKm: ticket.distance, updatedAt: row.updated_at });
    grouped.set(distanceKey, bucket);
  }

  runInTransaction(() => {
    for (const [distanceKey, items] of grouped.entries()) {
      const counts = new Map<number, { count: number; latestUpdatedAt: string }>();
      for (const item of items) {
        const existing = counts.get(item.distanceKm) ?? { count: 0, latestUpdatedAt: item.updatedAt };
        existing.count += 1;
        if (Date.parse(item.updatedAt) > Date.parse(existing.latestUpdatedAt)) {
          existing.latestUpdatedAt = item.updatedAt;
        }
        counts.set(item.distanceKm, existing);
      }

      const selected = [...counts.entries()].sort((left, right) => {
        const countDiff = right[1].count - left[1].count;
        if (countDiff !== 0) {
          return countDiff;
        }
        return Date.parse(right[1].latestUpdatedAt) - Date.parse(left[1].latestUpdatedAt);
      })[0];

      if (!selected) {
        continue;
      }

      const { stationA, stationB } = splitDistanceKey(distanceKey);
      upsertTrainDistanceInTransaction({
        from: stationA,
        to: stationB,
        distanceKm: selected[0],
        source: 'historical_ticket',
        confidence: selected[1].count > 1 ? 'high' : 'medium',
        sampleCount: selected[1].count,
        lastSeenAt: selected[1].latestUpdatedAt,
        mode: 'bootstrap',
      });
    }
  });
}

export const routeDistanceService = {
  findTrainDistance,
  upsertTrainDistance,
  bootstrapTrainDistancesFromHistoricalTickets,
};
