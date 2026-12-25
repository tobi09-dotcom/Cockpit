import { neon } from "@neondatabase/serverless";
import { createSeedRide } from "./rides";
import type { Ride, RideSample } from "./types";

function getConnectionString(): string | null {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || null;
}

export function hasDatabase(): boolean {
  return Boolean(getConnectionString());
}

export function getSql() {
  const url = getConnectionString();
  if (!url) {
    throw new Error("DATABASE_URL is not configured");
  }
  return neon(url);
}

let schemaReadyPromise: Promise<void> | null = null;

export async function ensureRidesTable(): Promise<void> {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      const sql = getSql();
      await sql`
        CREATE TABLE IF NOT EXISTS rides (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          date_iso TEXT NOT NULL,
          duration_sec INTEGER NOT NULL,
          samples JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  await schemaReadyPromise;
}

interface RideRow {
  id: string;
  name: string;
  date_iso: string;
  duration_sec: number;
  samples: RideSample[];
}

function mapRow(row: RideRow): Ride {
  return {
    id: row.id,
    name: row.name,
    dateIso: row.date_iso,
    durationSec: Number(row.duration_sec) || 0,
    samples: Array.isArray(row.samples) ? row.samples : [],
  };
}

export async function listRidesFromDb(): Promise<Ride[]> {
  await ensureRidesTable();
  const sql = getSql();
  const rows = (await sql`
    SELECT id, name, date_iso, duration_sec, samples
    FROM rides
    ORDER BY date_iso DESC, created_at DESC
  `) as RideRow[];

  if (rows.length === 0) {
    const seed = createSeedRide();
    await insertRideIntoDb(seed);
    return [seed];
  }

  return rows.map(mapRow);
}

export async function insertRideIntoDb(ride: Ride): Promise<Ride> {
  await ensureRidesTable();
  const sql = getSql();
  await sql`
    INSERT INTO rides (id, name, date_iso, duration_sec, samples)
    VALUES (
      ${ride.id},
      ${ride.name},
      ${ride.dateIso},
      ${Math.max(0, Math.round(ride.durationSec))},
      ${JSON.stringify(ride.samples)}::jsonb
    )
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name,
      date_iso = EXCLUDED.date_iso,
      duration_sec = EXCLUDED.duration_sec,
      samples = EXCLUDED.samples
  `;
  return ride;
}

export async function renameRideInDb(id: string, name: string): Promise<boolean> {
  await ensureRidesTable();
  const sql = getSql();
  const rows = (await sql`
    UPDATE rides SET name = ${name} WHERE id = ${id} RETURNING id
  `) as { id: string }[];
  return rows.length > 0;
}

export async function deleteRideFromDb(id: string): Promise<boolean> {
  await ensureRidesTable();
  const sql = getSql();
  const rows = (await sql`
    DELETE FROM rides WHERE id = ${id} RETURNING id
  `) as { id: string }[];
  return rows.length > 0;
}
