import { NextResponse } from "next/server";
import { withAuth } from "@/lib/auth";
import { startDataExportWorkflow } from "@/lib/temporal";

export const dynamic = "force-dynamic";

/**
 * POST /api/user/privacy/export
 *
 * Triggers an asynchronous GDPR/CCPA data export workflow on Temporal.
 * Aggregates all user-specific data, generates an export.json, uploads it to
 * a secure S3 bucket with a 24-hour expiring download URL, and notifies the user.
 */
export const POST = withAuth(async (_req, { user }) => {
  try {
    const handle = await startDataExportWorkflow({
      userId: user.id,
      email: user.email,
    });

    return NextResponse.json(
      {
        status: "processing",
        workflowId: handle.workflowId,
        message:
          "Your platform data export request is processing. An email with a secure 24-hour download link will be dispatched shortly.",
      },
      { status: 202 }
    );
  } catch (error: unknown) {
    const err = error as { message?: string };
    console.error("[Data Export API] Failed to start data export workflow:", err);
    return NextResponse.json(
      {
        error: "Failed to initiate data export workflow. Please retry later.",
        details: err?.message || "Internal server error",
      },
      { status: 500 }
    );
  }
});
