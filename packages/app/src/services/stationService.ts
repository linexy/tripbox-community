import stationsUrl from '../../../server/src/data/stations.json?url';
import airportsUrl from '../../../server/src/data/airports.json?url';
import { isAndroidNative } from '../utils/platform';
import { getApiRequestBase } from './apiRequestBase';

export interface TrainStation {
  id: number;
  station_name: string;
  telegraph_code: string;
  spell_code: string;
  city: string;
  province: string;
  longitude: number | null;
  latitude: number | null;
}

export interface Airport {
  id: number;
  airport_name: string;
  airport_code: string;
  city: string;
  province: string;
  longitude: number | null;
  latitude: number | null;
}

let trainStationsCache: TrainStation[] | null = null;
let airportsCache: Airport[] | null = null;
let trainStationsPromise: Promise<TrainStation[]> | null = null;
let airportsPromise: Promise<Airport[]> | null = null;

export interface ResolvedAirportInfo {
  airport_name: string;
  airport_code: string;
  city: string;
}

function normalizeAirportLookupText(value: string | null | undefined) {
  if (!value) {
    return '';
  }

  return value
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/国际机场|机场/gu, '')
    .replace(/TERMINAL/gu, 'T')
    .replace(/T\d+$/gu, '')
    .replace(/[()（）\-]/gu, '');
}

export function extractAirportCode(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  const normalized = value.trim().toUpperCase();
  const exact = normalized.match(/\b([A-Z]{3})\b/u);
  if (exact) {
    return exact[1];
  }

  const compact = normalized.replace(/[^A-Z]/gu, '');
  return compact.length === 3 ? compact : null;
}

function toResolvedAirportInfo(airport: Airport): ResolvedAirportInfo {
  return {
    airport_name: airport.airport_name,
    airport_code: airport.airport_code,
    city: airport.city,
  };
}

function matchAirport(
  airports: Airport[],
  input: {
    airport?: string | null;
    city?: string | null;
    iata?: string | null;
  },
) {
  const normalizedCode = extractAirportCode(input.iata)
    ?? extractAirportCode(input.airport)
    ?? extractAirportCode(input.city);

  if (normalizedCode) {
    const airport = airports.find((item) => item.airport_code.toUpperCase() === normalizedCode);
    if (airport) {
      return toResolvedAirportInfo(airport);
    }
  }

  const normalizedAirport = normalizeAirportLookupText(input.airport);
  const normalizedCity = normalizeAirportLookupText(input.city);

  if (!normalizedAirport && !normalizedCity) {
    return null;
  }

  if (!normalizedAirport && normalizedCity) {
    const sameCity = airports.filter((item) => normalizeAirportLookupText(item.city) === normalizedCity);
    return sameCity.length === 1 ? toResolvedAirportInfo(sameCity[0]) : null;
  }

  const scored = airports
    .map((airport) => {
      const airportName = normalizeAirportLookupText(airport.airport_name);
      const cityName = normalizeAirportLookupText(airport.city);
      let score = 0;

      if (normalizedAirport) {
        if (airportName === normalizedAirport) {
          score += 400;
        } else if (airportName.includes(normalizedAirport)) {
          score += 240;
        } else if (normalizedAirport.includes(airportName)) {
          score += 220;
        }
      }

      if (normalizedCity) {
        if (cityName === normalizedCity) {
          score += 120;
        } else if (cityName.includes(normalizedCity) || normalizedCity.includes(cityName)) {
          score += 60;
        }
      }

      return { airport, score };
    })
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score);

  if (scored.length === 0) {
    return null;
  }

  const [best, second] = scored;
  if (!best || best.score < 120) {
    return null;
  }

  if (second && best.score === second.score) {
    return null;
  }

  return toResolvedAirportInfo(best.airport);
}

async function loadDirectory<T>(endpoint: string, bundledUrl: string): Promise<T[]> {
  let url = bundledUrl;
  let headers: Record<string, string> | undefined;
  if (!isAndroidNative()) {
    const base = await getApiRequestBase();
    url = `${base.baseUrl}/api/v1/stations/${endpoint}`;
    headers = base.headers;
  }
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`加载站点数据失败: ${response.status}`);
  return response.json();
}

export async function fetchTrainStations(): Promise<TrainStation[]> {
  if (trainStationsCache) return trainStationsCache;
  if (trainStationsPromise) return trainStationsPromise;

  trainStationsPromise = (async () => {
    const data = await loadDirectory<TrainStation>('train', stationsUrl);
    trainStationsCache = data;
    return data;
  })().finally(() => {
    trainStationsPromise = null;
  });

  return trainStationsPromise;
}

export async function fetchAirports(): Promise<Airport[]> {
  if (airportsCache) return airportsCache;
  if (airportsPromise) return airportsPromise;

  airportsPromise = (async () => {
    const data = await loadDirectory<Airport>('airports', airportsUrl);
    airportsCache = data;
    return data;
  })().finally(() => {
    airportsPromise = null;
  });

  return airportsPromise;
}

export async function resolveAirportInfo(input: {
  airport?: string | null;
  city?: string | null;
  iata?: string | null;
}) {
  const airports = await fetchAirports();
  return matchAirport(airports, input);
}
