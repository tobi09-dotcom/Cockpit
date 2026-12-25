/** [elapsedSec, watts, hr, rpm, targetWatts] */
export type RideSample = [number, number, number, number, number];

export interface Ride {
  id: string;
  name: string;
  dateIso: string;
  durationSec: number;
  samples: RideSample[];
}

export interface RideStats {
  dur: number;
  avgW: number;
  maxW: number;
  avgHr: number;
  maxHr: number;
  avgRpm: number;
  kj: number;
}

export interface MinuteBucket {
  min: number;
  avgW: number;
  maxW: number;
  avgHr: number;
  avgRpm: number;
  avgTarget: number;
}

export type SensorStatus = "disconnected" | "connecting" | "connected";

export type ChartResolution = "minute" | "second";

export interface ChartSeriesVisibility {
  w: boolean;
  hr: boolean;
  rpm: boolean;
  target: boolean;
}
