import { getApiRequestBase } from './apiRequestBase';
import { createCachedRequest } from './requestCache';

const ROUTE_DISTANCE_CACHE_TTL_MS = 5 * 60_000;

interface RouteDistanceApiContext {
  baseUrl: string;
  headers: Record<string, string>;
}

async function getApiContext(): Promise<RouteDistanceApiContext | null> {
  const { baseUrl, headers } = await getApiRequestBase();
  if (!baseUrl || !headers.authorization) {
    return null;
  }

  return {
    baseUrl: `${baseUrl}/api/v1/route-distances`,
    headers: {
      ...headers,
      'content-type': 'application/json',
    },
  };
}

const fetchTrainRouteDistanceCached = createCachedRequest({
  getKey: (context: RouteDistanceApiContext, from: string, to: string) => {
    const pair = [from.trim(), to.trim()].sort((left, right) => left.localeCompare(right, 'zh-CN'));
    return `${context.baseUrl}:${pair[0]}|${pair[1]}`;
  },
  execute: async (context: RouteDistanceApiContext, from: string, to: string) => {
    const url = `${context.baseUrl}/train?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
    const response = await fetch(url, { headers: context.headers });
    if (!response.ok) {
      return null;
    }

    const payload = await response.json() as { item?: { distanceKm?: number | null } | null };
    return payload.item?.distanceKm ?? null;
  },
  ttlMs: ROUTE_DISTANCE_CACHE_TTL_MS,
});

export async function fetchTrainRouteDistance(from: string, to: string) {
  const context = await getApiContext();
  if (!context) {
    return null;
  }

  return fetchTrainRouteDistanceCached(context, from, to);
}

export async function saveTrainRouteDistance(from: string, to: string, distanceKm: number) {
  const context = await getApiContext();
  if (!context) {
    return null;
  }

  const response = await fetch(`${context.baseUrl}/train`, {
    method: 'POST',
    headers: context.headers,
    body: JSON.stringify({ from, to, distanceKm }),
  });

  if (!response.ok) {
    return null;
  }

  return response.json();
}
