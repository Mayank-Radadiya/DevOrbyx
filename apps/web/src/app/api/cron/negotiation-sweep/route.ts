import { NextResponse } from "next/server";
import { sweepNegotiationQueue } from "@/lib/pr_negotiation";
import { readCronLimit } from "@/lib/cron-settings";
import { verifyCronSecret } from "@/lib/internal-auth";

export const dynamic = "force-dynamic";

/** Retries pending negotiation jobs as the authenticated scheduler. */
export async function POST(req: Request) {
  if (!verifyCronSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const limit = readCronLimit(process.env.NEGOTIATION_SWEEP_BATCH_SIZE, 25, 100);
  const outcomes = await sweepNegotiationQueue(limit);
  const byOutcome = outcomes.reduce<Record<string, number>>((acc, o) => {
    acc[o.outcome] = (acc[o.outcome] ?? 0) + 1;
    return acc;
  }, {});
  return NextResponse.json({ ok: true, processed: outcomes.length, byOutcome });
}

/** Accepts scheduled GET requests through the same credential gate. */
export async function GET(req: Request) {
  return POST(req);
}
