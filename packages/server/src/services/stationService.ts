import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDatabase, runInTransaction } from '../db/sqlite.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dataDir = path.resolve(__dirname, '..', 'data');

export interface TrainStationRow {
  id: number;
  station_name: string;
  telegraph_code: string;
  spell_code: string;
  city: string;
  province: string;
  longitude: number | null;
  latitude: number | null;
}

export interface AirportRow {
  id: number;
  airport_name: string;
  airport_code: string;
  city: string;
  province: string;
  longitude: number | null;
  latitude: number | null;
}

let cachedTrainStations: TrainStationRow[] | null = null;
let cachedAirports: AirportRow[] | null = null;

export function seedStations(): void {
  cachedTrainStations = null;
  cachedAirports = null;
  const db = getDatabase();

  const trainCount = (db.prepare('SELECT COUNT(*) AS cnt FROM train_stations').get() as { cnt: number }).cnt;
  if (trainCount === 0) {
    const stationsPath = path.resolve(dataDir, 'stations.json');
    if (fs.existsSync(stationsPath)) {
      const stations: TrainStationRow[] = JSON.parse(fs.readFileSync(stationsPath, 'utf8'));
      const stmt = db.prepare(
        'INSERT INTO train_stations (id, station_name, telegraph_code, spell_code, city, province, longitude, latitude) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      );
      runInTransaction(() => {
        for (const s of stations) {
          stmt.run(s.id, s.station_name, s.telegraph_code, s.spell_code, s.city, s.province ?? '', s.longitude, s.latitude);
        }
      });
      console.log(`Seeded ${stations.length} train stations`);
    }
  }

  const airportCount = (db.prepare('SELECT COUNT(*) AS cnt FROM airports').get() as { cnt: number }).cnt;
  if (airportCount === 0) {
    const airportsPath = path.resolve(dataDir, 'airports.json');
    if (fs.existsSync(airportsPath)) {
      const airports: AirportRow[] = JSON.parse(fs.readFileSync(airportsPath, 'utf8'));
      const stmt = db.prepare(
        'INSERT INTO airports (id, airport_name, airport_code, city, province, longitude, latitude) VALUES (?, ?, ?, ?, ?, ?, ?)',
      );
      runInTransaction(() => {
        for (const a of airports) {
          stmt.run(a.id, a.airport_name, a.airport_code, a.city, a.province ?? '', a.longitude, a.latitude);
        }
      });
      console.log(`Seeded ${airports.length} airports`);
    }
  }
}

export function getAllTrainStations(): TrainStationRow[] {
  if (!cachedTrainStations) {
    const db = getDatabase();
    cachedTrainStations = db.prepare('SELECT * FROM train_stations').all() as unknown as TrainStationRow[];
  }
  return cachedTrainStations;
}

export function getAllAirports(): AirportRow[] {
  if (!cachedAirports) {
    const db = getDatabase();
    cachedAirports = db.prepare('SELECT * FROM airports').all() as unknown as AirportRow[];
  }
  return cachedAirports;
}
