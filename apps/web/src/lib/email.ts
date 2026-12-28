import type { CreateEmailOptions } from "resend";
import { z } from "zod";

/**
 * Email Dispatch Utility for DevOrbit.
 * Handles transactional emails including organization invitations, alerts, and system notices.
 */

export interface SendInviteEmailParams {
  email: string;
  orgName: string;
  token: string;
}

export interface SendApprovalMagicLinkParams {
  email: string;
  recipientName?: string;
  runId: string;
  runTitle: string;
  planSummary: string;
  estimatedCost: number | string;
  estimatedFiles?: number;
  estimatedLines?: number;
  approveUrl: string;
  rejectUrl: string;
  expiresInHours?: number;
}

export interface SendEmailResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

function getBaseAppUrl(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.BETTER_AUTH_URL ||
    (process.env.NODE_ENV === "production" ? "https://app.devorbit.io" : "http://localhost:3000")
  ).replace(/\/$/, "");
}

function getSenderEmail(): string {
  return process.env.EMAIL_FROM || "DevOrbit <notifications@devorbit.io>";
}

const acceptedEmailSchema = z.object({ id: z.string().min(1) });

async function dispatchEmail(
  message: Pick<CreateEmailOptions, "from" | "to" | "subject" | "text" | "html">,
  kind: "invite" | "approval"
): Promise<SendEmailResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const { NODE_ENV, ENVIRONMENT, VERCEL_ENV } = process.env;
  const production = [NODE_ENV, ENVIRONMENT, VERCEL_ENV].includes("production");

  if (!production && (NODE_ENV === "test" || (NODE_ENV === "development" && !apiKey))) {
    const prefix = kind === "invite" ? "mock_msg" : "mock_approval_msg";
    return { success: true, messageId: `${prefix}_${Date.now()}` };
  }

  if (!apiKey) {
    console.error("[Email Service] RESEND_API_KEY is not configured");
    return { success: false, error: "Email delivery is not configured" };
  }

  try {
    // Bound the network wait while an invite transaction holds a row lock.
    const baseUrl = process.env.RESEND_BASE_URL || "https://api.resend.com";
    const response = await fetch(`${baseUrl.replace(/\/$/, "")}/emails`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "User-Agent": process.env.RESEND_USER_AGENT || "DevOrbit",
      },
      body: JSON.stringify(message),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) {
      const parsed = acceptedEmailSchema.safeParse(await response.json());
      if (parsed.success) return { success: true, messageId: parsed.data.id };
    }
  } catch {
    // Provider exceptions can include request details and signed links.
  }

  console.error(`[Email Service] Failed to dispatch ${kind} email`);
  return { success: false, error: "Email delivery failed" };
}

/**
 * Dispatches an organization invitation email to a prospective member.
 */
export async function sendInviteEmail(
  email: string,
  orgName: string,
  token: string
): Promise<SendEmailResult> {
  const baseUrl = getBaseAppUrl();
  const inviteUrl = `${baseUrl}/invites/${encodeURIComponent(token)}`;

  return dispatchEmail(
    {
      from: getSenderEmail(),
      to: [email],
      subject: `Invitation to join ${orgName} on DevOrbit`,
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #111;">
          <h2 style="color: #0f172a; margin-bottom: 16px;">You've been invited to join ${orgName}</h2>
          <p style="font-size: 16px; line-height: 24px; color: #334155;">
            You have been invited to collaborate on repositories and workflows in <strong>${orgName}</strong> on DevOrbit.
          </p>
          <div style="margin: 32px 0;">
            <a href="${inviteUrl}" style="background-color: #2563eb; color: #fff; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: 600; display: inline-block;">
              Accept Invitation
            </a>
          </div>
          <p style="font-size: 14px; color: #64748b;">If you were not expecting this invitation, you can safely ignore this email.</p>
        </div>
      `,
      text: `You've been invited to join ${orgName} on DevOrbit.\n\nAccept your invitation by opening this link:\n${inviteUrl}\n\nIf you were not expecting this invitation, you can ignore this email.`,
    },
    "invite"
  );
}

/**
 * Dispatches a Gate A Plan Approval transactional email via Resend with
 * signed single-use magic links for instant approval and rejection confirmation.
 */
export async function sendApprovalMagicLinkEmail(
  params: SendApprovalMagicLinkParams
): Promise<SendEmailResult> {
  const {
    email,
    recipientName,
    runId,
    runTitle,
    planSummary,
    estimatedCost,
    estimatedFiles = 0,
    estimatedLines = 0,
    approveUrl,
    rejectUrl,
    expiresInHours = 24,
  } = params;

  const formattedCost =
    typeof estimatedCost === "number"
      ? `$${estimatedCost.toFixed(3)}`
      : estimatedCost.startsWith("$")
        ? estimatedCost
        : `$${estimatedCost}`;

  const greeting = recipientName ? `Hello ${recipientName},` : "Hello,";

  const htmlContent = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 32px 24px; color: #0f172a; background-color: #ffffff;">
      <div style="border-bottom: 2px solid #e2e8f0; padding-bottom: 16px; margin-bottom: 24px;">
        <span style="font-size: 14px; font-weight: 700; color: #4338ca; text-transform: uppercase; letter-spacing: 0.05em;">DevOrbit Gate Approval</span>
        <h1 style="font-size: 22px; font-weight: 700; margin: 8px 0 0 0; color: #0f172a;">Action Required: Plan Awaiting Approval</h1>
      </div>

      <p style="font-size: 15px; line-height: 24px; color: #334155; margin-bottom: 20px;">
        ${greeting} an AI plan has been generated for <strong>"${runTitle}"</strong> and requires your approval before proceeding to implementation.
      </p>

      <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 20px; margin-bottom: 28px;">
        <h3 style="font-size: 14px; text-transform: uppercase; color: #64748b; margin: 0 0 12px 0; letter-spacing: 0.05em;">Plan Summary</h3>
        <p style="font-size: 14px; line-height: 22px; color: #1e293b; margin: 0 0 16px 0; white-space: pre-line;">
          ${planSummary}
        </p>

        <div style="display: flex; border-top: 1px solid #e2e8f0; padding-top: 12px; font-size: 13px; color: #475569;">
          <div style="margin-right: 24px;">
            <strong>Estimated Cost:</strong> <span style="color: #047857; font-weight: 600;">${formattedCost}</span>
          </div>
          <div>
            <strong>Scope:</strong> ${estimatedFiles} files &bull; ${estimatedLines} lines
          </div>
        </div>
      </div>

      <div style="margin-bottom: 32px; text-align: center;">
        <a href="${approveUrl}" style="background-color: #10b981; color: #ffffff; padding: 14px 28px; border-radius: 6px; text-decoration: none; font-weight: 600; font-size: 15px; display: inline-block; margin-right: 12px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
          &check; Approve Plan
        </a>
        <a href="${rejectUrl}" style="background-color: #f1f5f9; color: #dc2626; border: 1px solid #fecaca; padding: 14px 24px; border-radius: 6px; text-decoration: none; font-weight: 600; font-size: 15px; display: inline-block;">
          &times; Reject Plan
        </a>
      </div>

      <div style="background-color: #fefce8; border: 1px solid #fef08a; border-radius: 6px; padding: 12px 16px; margin-bottom: 24px; font-size: 13px; color: #854d0e; line-height: 18px;">
        <strong>Security Notice:</strong> Clicking "Approve Plan" will automatically validate your token and initiate run execution without requiring additional clicks. The rejection link presents a confirmation screen where you may optionally provide steering feedback.
      </div>

      <div style="border-top: 1px solid #e2e8f0; padding-top: 16px; font-size: 12px; color: #94a3b8; line-height: 18px;">
        <p style="margin: 0 0 6px 0;">
          These links expire in ${expiresInHours} hours and can only be used once. Target Run ID: <code>${runId}</code>
        </p>
        <p style="margin: 0;">
          If you did not expect this notification or do not wish to act on it, you may safely ignore this email.
        </p>
      </div>
    </div>
  `;

  const textContent = `
DEVORBIT: ACTION REQUIRED — PLAN AWAITING APPROVAL

${greeting} an AI plan has been generated for "${runTitle}" and requires your approval before proceeding.

PLAN SUMMARY:
${planSummary}

ESTIMATED COST: ${formattedCost}
SCOPE: ${estimatedFiles} files, ${estimatedLines} lines
RUN ID: ${runId}

ACTION LINKS (Valid for ${expiresInHours} hours, single-use only):
- Approve Plan (Instantly submits upon opening):
  ${approveUrl}

- Reject Plan (Includes confirmation and optional reason):
  ${rejectUrl}

If you did not expect this request, you can safely ignore this email.
`.trim();

  return dispatchEmail(
    {
      from: getSenderEmail(),
      to: [email],
      subject: `[Approval Required] AI Plan for: ${runTitle}`,
      html: htmlContent,
      text: textContent,
    },
    "approval"
  );
}
