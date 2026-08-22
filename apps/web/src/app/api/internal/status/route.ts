import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getMaintenanceMode, setMaintenanceMode } from "@/lib/maintenance";
import { verifyInternalApiSecret } from "@/lib/internal-auth";

export const dynamic = "force-dynamic";

const toggleSchema = z.object({
  maintenance_mode: z.boolean(),
});

/**
 * Internal Status API (Task 90)
 *
 * GET  /api/internal/status — reports the current maintenance flag.
 * POST /api/internal/status — toggles maintenance mode ({ maintenance_mode: boolean }).
 *
 * Security:
 * - If INTERNAL_API_SECRET is missing from the environment the endpoint is
 *   disabled entirely (404), regardless of any header presented.
 * - Otherwise requests must carry a valid X-Internal-Secret header
 *   (timing-safe comparison via verifyInternalApiSecret).
 */
function endpointDisabled(): boolean {
  return !process.env.INTERNAL_API_SECRET?.trim();
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  if (endpointDisabled()) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }
  if (!verifyInternalApiSecret(req)) {
    return NextResponse.json(
      { error: "Unauthorized: Missing or invalid X-Internal-Secret header" },
      { status: 401 }
    );
  }

  const maintenance_mode = await getMaintenanceMode({ maxAgeMs: 0 });
  return NextResponse.json({ maintenance_mode });
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  if (endpointDisabled()) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }
  if (!verifyInternalApiSecret(req)) {
    return NextResponse.json(
      { error: "Unauthorized: Missing or invalid X-Internal-Secret header" },
      { status: 401 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Bad Request: Malformed JSON payload in request body" },
      { status: 400 }
    );
  }

  const parseResult = toggleSchema.safeParse(rawBody);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Bad Request: 'maintenance_mode' (boolean) is required",
        details: parseResult.error.format(),
      },
      { status: 400 }
    );
  }

  await setMaintenanceMode(parseResult.data.maintenance_mode);

  return NextResponse.json({ maintenance_mode: parseResult.data.maintenance_mode });
}
