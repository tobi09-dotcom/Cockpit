import { loadRides, saveRides } from "./rides";
import type { Ride } from "./types";

export interface RidesLoadResult {
  rides: Ride[];
  source: "cloud" | "local";
}

export async function fetchRides(): Promise<RidesLoadResult> {
  try {
    const res = await fetch("/api/rides", { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as { ok?: boolean; rides?: Ride[] };
      if (data.ok && Array.isArray(data.rides)) {
        saveRides(data.rides);
        return { rides: data.rides, source: "cloud" };
      }
    }
  } catch {
    // Offline or DB not yet connected — fall back to localStorage
  }
  return { rides: loadRides(), source: "local" };
}

export async function createRide(ride: Ride): Promise<"cloud" | "local"> {
  const local = [ride, ...loadRides().filter((r) => r.id !== ride.id)];
  saveRides(local);

  try {
    const res = await fetch("/api/rides", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(ride),
    });
    if (res.ok) return "cloud";
  } catch {
    // keep local copy
  }
  return "local";
}

export async function renameRideApi(id: string, name: string): Promise<"cloud" | "local"> {
  const trimmed = name.trim() || "D100 Training";
  const local = loadRides().map((r) => (r.id === id ? { ...r, name: trimmed } : r));
  saveRides(local);

  try {
    const res = await fetch(`/api/rides/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: trimmed }),
    });
    if (res.ok) return "cloud";
  } catch {
    // keep local copy
  }
  return "local";
}

export async function deleteRideApi(id: string): Promise<"cloud" | "local"> {
  const local = loadRides().filter((r) => r.id !== id);
  saveRides(local);

  try {
    const res = await fetch(`/api/rides/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) return "cloud";
  } catch {
    // keep local copy
  }
  return "local";
}
