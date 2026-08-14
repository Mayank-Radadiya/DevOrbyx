import { NextResponse } from "next/server";
import type { HealthResponse } from "@devorbyx/shared-types";

export const dynamic = "force-dynamic";

export async function GET() {
  const data: HealthResponse = {
    status: "ok",
    service: "web",
    timestamp: new Date().toISOString(),
  };

  return NextResponse.json(data);
}
