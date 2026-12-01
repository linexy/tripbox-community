import { useState, useEffect } from 'react';
import { fetchTrainTimetable, type TrainStop } from '../services/timetableService';

export type StationType = '始' | '过' | '终';

export interface StationTypeResult {
  dep: StationType | null;
  arr: StationType | null;
}

function resolve(
  stops: TrainStop[],
  depStation: string,
  arrStation: string,
): StationTypeResult {
  let dep: StationType | null = null;
  let arr: StationType | null = null;
  for (const s of stops) {
    if (s.stationName === depStation) dep = s.isStart ? '始' : '过';
    if (s.stationName === arrStation) arr = s.isEnd ? '终' : '过';
  }
  return { dep, arr };
}

export function useStationTypes(
  trainNumber: string,
  departDate: string | null,
  departureStation: string,
  arrivalStation: string,
): StationTypeResult {
  const [result, setResult] = useState<StationTypeResult>({ dep: null, arr: null });

  useEffect(() => {
    if (!departDate || !trainNumber.trim()) {
      setResult({ dep: null, arr: null });
      return;
    }

    let cancelled = false;

    fetchTrainTimetable(trainNumber, departDate)
      .then((r) => {
        if (!cancelled) {
          setResult(resolve(r.stops, departureStation, arrivalStation));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setResult({ dep: null, arr: null });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [trainNumber, departDate, departureStation, arrivalStation]);

  return result;
}
