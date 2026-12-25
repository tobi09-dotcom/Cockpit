import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "van-rysel-d100-cockpit",
    runtime: "vercel-nextjs",
    timestamp: new Date().toISOString(),
  });
}
