import { NextRequest, NextResponse } from "next/server";
import { hasDatabase, insertRideIntoDb, listRidesFromDb } from "@/lib/db";
import type { Ride } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!hasDatabase()) {
    return NextResponse.json(
      { ok: false, configured: false, rides: [] },
      { status: 503 }
    );
  }
  try {
    const rides = await listRidesFromDb();
    return NextResponse.json({ ok: true, configured: true, rides });
  } catch (err) {
    console.error("GET /api/rides failed:", err);
    return NextResponse.json(
      { ok: false, configured: true, error: "Datenbankfehler beim Laden" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!hasDatabase()) {
    return NextResponse.json(
      { ok: false, configured: false, error: "Datenbank nicht verbunden" },
      { status: 503 }
    );
  }
  try {
    const body = (await req.json()) as Partial<Ride>;
    if (!body || typeof body.id !== "string" || !Array.isArray(body.samples)) {
      return NextResponse.json(
        { ok: false, error: "Ungültiges Trainingsformat" },
        { status: 400 }
      );
    }

    const ride: Ride = {
      id: body.id.slice(0, 80),
      name: (body.name || "D100 Training").trim().slice(0, 120),
      dateIso: body.dateIso || new Date().toISOString(),
      durationSec: Number(body.durationSec) || body.samples.length,
      samples: body.samples,
    };

    const saved = await insertRideIntoDb(ride);
    return NextResponse.json({ ok: true, ride: saved }, { status: 201 });
  } catch (err) {
    console.error("POST /api/rides failed:", err);
    return NextResponse.json(
      { ok: false, error: "Datenbankfehler beim Speichern" },
      { status: 500 }
    );
  }
}
