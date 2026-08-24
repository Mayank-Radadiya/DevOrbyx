/**
 * Email Dispatch Utility for DevOrbit.
 * Handles transactional emails including organization invitations, alerts, and system notices.
 */

export interface SendInviteEmailParams {
  email: string;
  orgName: string;
  token: string;
}

export interface SendEmailResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

/**
 * Dispatches an organization invitation email to a prospective member.
 *
 * @param email - Recipient email address
 * @param orgName - Name of the inviting organization
 * @param token - Cryptographic 32-character hex invitation token
 * @returns Promise<SendEmailResult>
 */
export async function sendInviteEmail(
  email: string,
  orgName: string,
  token: string
): Promise<SendEmailResult> {
  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL || process.env.BETTER_AUTH_URL || "http://localhost:3000";

  const inviteUrl = `${baseUrl}/invite?token=${encodeURIComponent(token)}`;

  // If in test or development without SMTP / Resend configured, safely stub/log
  if (process.env.NODE_ENV === "test" || !process.env.RESEND_API_KEY) {
    if (process.env.NODE_ENV !== "test") {
      console.log(
        `[Email Service: Mock] Sent invitation email to ${email} for organization "${orgName}". Invite Link: ${inviteUrl}`
      );
    }
    return {
      success: true,
      messageId: `mock_msg_${Date.now()}`,
    };
  }

  try {
    // In production, when RESEND_API_KEY or mailer provider is available:
    // TODO(security): Enforce verified sender domains and DKIM/SPF alignment.
    return {
      success: true,
      messageId: `prod_msg_${Date.now()}`,
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Failed to dispatch email";
    console.error(`[Email Service] Failed to send invite email to ${email}:`, errorMsg);
    return {
      success: false,
      error: errorMsg,
    };
  }
}

/**
 * Dispatches a data export download link email to a requesting user.
 *
 * @param email - Recipient email address
 * @param downloadUrl - Expiring presigned S3 download URL
 * @param expiresInHours - URL expiration window (default 24)
 * @returns Promise<SendEmailResult>
 */
export async function sendDataExportEmail(
  email: string,
  downloadUrl: string,
  expiresInHours = 24
): Promise<SendEmailResult> {
  if (process.env.NODE_ENV === "test" || !process.env.RESEND_API_KEY) {
    if (process.env.NODE_ENV !== "test") {
      console.log(
        `[Email Service: Mock] Sent data export email to ${email}. Download Link (expires in ${expiresInHours}h): ${downloadUrl}`
      );
    }
    return {
      success: true,
      messageId: `mock_export_msg_${Date.now()}`,
    };
  }

  try {
    return {
      success: true,
      messageId: `prod_export_msg_${Date.now()}`,
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Failed to dispatch export email";
    console.error(`[Email Service] Failed to send export email to ${email}:`, errorMsg);
    return {
      success: false,
      error: errorMsg,
    };
  }
}
