import { NextResponse } from "next/server";
import { sweepNegotiationQueue } from "@/lib/pr_negotiation";

export const dynamic = "force-dynamic";

// Tasks 170-171: negotiation queue sweep cron. Guarded by CRON_SECRET;
// retries rows the inline post-webhook drain missed.
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("x-cron-secret") !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const outcomes = await sweepNegotiationQueue();
  const byOutcome = outcomes.reduce<Record<string, number>>((acc, o) => {
    acc[o.outcome] = (acc[o.outcome] ?? 0) + 1;
    return acc;
  }, {});
  return NextResponse.json({ ok: true, processed: outcomes.length, byOutcome });
}

export async function GET(req: Request) {
  return POST(req);
}
