import { NextResponse, type NextRequest } from "next/server";
import { requireUser, UnauthorizedError, createUnauthorizedResponse } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Protected test route for verifying server-side session authentication.
 *
 * GET /api/test-auth
 * - 200 OK: { "status": "authenticated", "userId": "<the-user-id>" }
 * - 401 Unauthorized: { "error": "..." }
 */
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireUser(request);

    return NextResponse.json({
      status: "authenticated",
      userId: user.id,
    });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return createUnauthorizedResponse(error.message);
    }

    // Fail closed on any unexpected error
    return createUnauthorizedResponse("Unauthorized: Session validation failed");
  }
}
