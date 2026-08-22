import { NextResponse, type NextRequest } from "next/server";
import { withAuth } from "@/lib/auth";
import { createPersonalAccessToken, listPersonalAccessTokens } from "@/lib/pat";
import { createTokenSchema } from "@/lib/validations/token";

export const dynamic = "force-dynamic";

/**
 * POST /api/user/tokens
 * Generates a new Personal Access Token (PAT) for the authenticated user.
 * The raw token is returned only once in this response and is NEVER stored in the database.
 */
export const POST = withAuth(async (req: NextRequest, { user }) => {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const parseResult = createTokenSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { name, expires_in_days } = parseResult.data;

  try {
    const result = await createPersonalAccessToken({
      userId: user.id,
      name,
      expiresInDays: expires_in_days,
    });

    return NextResponse.json(result, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Failed to generate personal access token" },
      { status: 500 }
    );
  }
});

/**
 * GET /api/user/tokens
 * Lists all Personal Access Tokens (PATs) for the authenticated user.
 * Returns metadata and safe prefix, never the raw token or token hash.
 */
export const GET = withAuth(async (_req: NextRequest, { user }) => {
  try {
    const tokens = await listPersonalAccessTokens(user.id);
    return NextResponse.json(tokens, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: "Failed to retrieve personal access tokens" },
      { status: 500 }
    );
  }
});
