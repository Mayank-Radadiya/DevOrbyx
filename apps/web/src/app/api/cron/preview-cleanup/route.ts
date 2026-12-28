import { NextResponse } from "next/server";
import { cleanupOrphanedPreviews } from "@/lib/preview";
import { verifyCronSecret } from "@/lib/internal-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Cleans up expired previews as the authenticated scheduler. */
export async function POST(req: Request) {
  if (!verifyCronSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await cleanupOrphanedPreviews();
  return NextResponse.json({ ok: true, ...result });
}

/** Accepts scheduled GET requests through the same credential gate. */
export async function GET(req: Request) {
  return POST(req);
}
