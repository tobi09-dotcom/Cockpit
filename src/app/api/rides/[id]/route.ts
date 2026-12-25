import { NextRequest, NextResponse } from "next/server";
import { deleteRideFromDb, hasDatabase, renameRideInDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!hasDatabase()) {
    return NextResponse.json(
      { ok: false, configured: false, error: "Datenbank nicht verbunden" },
      { status: 503 }
    );
  }
  try {
    const { id } = await context.params;
    const body = (await req.json()) as { name?: string };
    const name = (body?.name || "").trim().slice(0, 120);
    if (!name) {
      return NextResponse.json({ ok: false, error: "Name darf nicht leer sein" }, { status: 400 });
    }
    const updated = await renameRideInDb(id, name);
    if (!updated) {
      return NextResponse.json({ ok: false, error: "Fahrt nicht gefunden" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("PATCH /api/rides/[id] failed:", err);
    return NextResponse.json({ ok: false, error: "Fehler beim Umbenennen" }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!hasDatabase()) {
    return NextResponse.json(
      { ok: false, configured: false, error: "Datenbank nicht verbunden" },
      { status: 503 }
    );
  }
  try {
    const { id } = await context.params;
    const deleted = await deleteRideFromDb(id);
    if (!deleted) {
      return NextResponse.json({ ok: false, error: "Fahrt nicht gefunden" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/rides/[id] failed:", err);
    return NextResponse.json({ ok: false, error: "Fehler beim Löschen" }, { status: 500 });
  }
}
