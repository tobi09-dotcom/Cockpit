import type { MinuteBucket, Ride, RideSample, RideStats } from "./types";

export const STORAGE_KEY = "d100_cockpit_rides_v1";

export function createSeedRide(): Ride {
  const samples: RideSample[] = [];
  let hr = 104;
  const totalSec = 25 * 60;
  for (let s = 1; s <= totalSec; s++) {
    const m = (s - 1) / 60;
    let targetW = 135;
    if (m < 4) targetW = 120 + Math.round((m / 4) * 35);
    else if (m < 10) targetW = 215;
    else if (m < 13) targetW = 130;
    else if (m < 19) targetW = 225;
    else if (m < 22) targetW = 130;
    else targetW = 115;

    const wave = Math.sin(s * 0.13) * 3 + Math.cos(s * 0.41) * 2.5;
    const w = Math.max(0, Math.round(targetW + wave));
    const targetHr = 96 + targetW * 0.34 + (m > 12 ? 5 : 0);
    hr += (targetHr - hr) * 0.035;
    const rpm = Math.round((targetW > 180 ? 90 : 84) + Math.sin(s * 0.09) * 3);
    samples.push([s, w, Math.round(hr), rpm, targetW]);
  }
  return {
    id: "seed_sweetspot_25m",
    name: "[Beispiel] Sweetspot Intervalle",
    dateIso: new Date(Date.now() - 86400000).toISOString(),
    durationSec: totalSec,
    samples,
  };
}

export function loadRides(): Ride[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed as Ride[];
      }
    }
  } catch {
    // Fallback to seed ride below
  }
  const seed = [createSeedRide()];
  saveRides(seed);
  return seed;
}

export function saveRides(rides: Ride[]): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rides));
    return true;
  } catch {
    return false;
  }
}

export function computeRideStats(ride: Ride): RideStats {
  const smp = ride.samples || [];
  let sumW = 0;
  let maxW = 0;
  let sumHr = 0;
  let cntHr = 0;
  let maxHr = 0;
  let sumRpm = 0;
  let cntRpm = 0;

  for (let i = 0; i < smp.length; i++) {
    const w = smp[i][1] || 0;
    const hr = smp[i][2] || 0;
    const rpm = smp[i][3] || 0;
    sumW += w;
    if (w > maxW) maxW = w;
    if (hr > 0) {
      sumHr += hr;
      cntHr++;
      if (hr > maxHr) maxHr = hr;
    }
    if (rpm > 0) {
      sumRpm += rpm;
      cntRpm++;
    }
  }

  const n = smp.length || 1;
  return {
    dur: ride.durationSec || smp.length,
    avgW: Math.round(sumW / n),
    maxW,
    avgHr: cntHr ? Math.round(sumHr / cntHr) : 0,
    maxHr,
    avgRpm: cntRpm ? Math.round(sumRpm / cntRpm) : 0,
    kj: Math.round(sumW / 1000),
  };
}

export function computeMinuteBuckets(ride: Ride): MinuteBucket[] {
  const smp = ride.samples || [];
  const map = new Map<
    number,
    {
      min: number;
      sumW: number;
      maxW: number;
      cntW: number;
      sumHr: number;
      cntHr: number;
      sumRpm: number;
      cntRpm: number;
      sumTw: number;
      cntTw: number;
    }
  >();

  for (let i = 0; i < smp.length; i++) {
    const [sec, w, hr, rpm, tw] = smp[i];
    const minIdx = Math.floor(Math.max(0, sec - 1) / 60);
    let b = map.get(minIdx);
    if (!b) {
      b = {
        min: minIdx + 1,
        sumW: 0,
        maxW: 0,
        cntW: 0,
        sumHr: 0,
        cntHr: 0,
        sumRpm: 0,
        cntRpm: 0,
        sumTw: 0,
        cntTw: 0,
      };
      map.set(minIdx, b);
    }
    b.sumW += w || 0;
    b.cntW++;
    if ((w || 0) > b.maxW) b.maxW = w || 0;
    if (hr > 0) {
      b.sumHr += hr;
      b.cntHr++;
    }
    if (rpm > 0) {
      b.sumRpm += rpm;
      b.cntRpm++;
    }
    if (tw > 0) {
      b.sumTw += tw;
      b.cntTw++;
    }
  }

  return Array.from(map.values())
    .sort((a, b) => a.min - b.min)
    .map((b) => ({
      min: b.min,
      avgW: b.cntW ? Math.round(b.sumW / b.cntW) : 0,
      maxW: b.maxW,
      avgHr: b.cntHr ? Math.round(b.sumHr / b.cntHr) : 0,
      avgRpm: b.cntRpm ? Math.round(b.sumRpm / b.cntRpm) : 0,
      avgTarget: b.cntTw ? Math.round(b.sumTw / b.cntTw) : 0,
    }));
}
