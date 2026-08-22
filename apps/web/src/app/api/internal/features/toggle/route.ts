import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, featureFlags } from "@/db";
import { verifyInternalApiSecret } from "@/lib/internal-auth";
import { setFeatureFlag, setOrgFeatureOverride } from "@/lib/features";

export const dynamic = "force-dynamic";

const featureToggleSchema = z.object({
  feature_key: z.string().trim().min(1).max(64),
  is_enabled: z.boolean(),
  org_id: z.string().uuid("org_id must be a valid UUID").optional().nullable(),
});

/**
 * POST /api/internal/features/toggle
 *
 * Internal API for the team to toggle Feature Preview flags at runtime:
 * - Without org_id: sets the global flag value.
 * - With org_id: upserts a per-org override that wins over the global value.
 *
 * Security: rigidly authenticated via X-Internal-Secret (timing-safe compare).
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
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

  const parseResult = featureToggleSchema.safeParse(rawBody);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Bad Request: Invalid payload structure",
        details: parseResult.error.format(),
      },
      { status: 400 }
    );
  }

  const { feature_key, is_enabled, org_id } = parseResult.data;

  try {
    if (org_id) {
      const [flag] = await db
        .select({ key: featureFlags.key })
        .from(featureFlags)
        .where(eq(featureFlags.key, feature_key))
        .limit(1);
      if (!flag) {
        return NextResponse.json(
          { error: `Not Found: Unknown feature flag "${feature_key}"` },
          { status: 404 }
        );
      }
      await setOrgFeatureOverride(feature_key, org_id, is_enabled);
    } else {
      await setFeatureFlag(feature_key, is_enabled);
    }

    return NextResponse.json({
      ok: true,
      feature_key,
      is_enabled,
      ...(org_id ? { org_id } : {}),
    });
  } catch (error) {
    console.error("[Internal Features API] Toggle failed:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
