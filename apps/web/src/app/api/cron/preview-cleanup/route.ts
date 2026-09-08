import { NextResponse } from "next/server";
import { cleanupOrphanedPreviews } from "@/lib/preview";

export const dynamic = "force-dynamic";

// Task 162: 48h orphan cron. Guarded by CRON_SECRET; catches skipped/failed teardown.
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("x-cron-secret") !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await cleanupOrphanedPreviews();
  return NextResponse.json({ ok: true, ...result });
}

export async function GET(req: Request) {
  return POST(req);
}
