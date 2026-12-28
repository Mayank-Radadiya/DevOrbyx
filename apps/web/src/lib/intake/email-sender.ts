import { z } from "zod";
import {
  formatInboundIntakeSubject,
  intakeEmailAddressSchema,
  issueInboundEmailToken,
} from "./email-token";

const acceptedEmailSchema = z.object({ id: z.string().min(1) });

type IntakeEmailParams = Parameters<typeof issueInboundEmailToken>[0] & {
  orgSlug: string;
  subject: string;
};

type IntakeEmailResult = "sent" | "invalid_subject" | "unavailable" | "provider_error";

/** Sends a signed reply invitation to the authorized actor through Resend. */
export async function sendInboundIntakeEmail({
  orgId,
  userId,
  email,
  orgSlug,
  subject,
}: IntakeEmailParams): Promise<IntakeEmailResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = intakeEmailAddressSchema.safeParse(process.env.INBOUND_EMAIL_FROM);
  const domain = process.env.INBOUND_EMAIL_REPLY_TO_DOMAIN;
  if (!apiKey || !from.success || !domain || !/^[a-z0-9_-]{1,57}$/i.test(orgSlug)) {
    return "unavailable";
  }

  const replyTo = intakeEmailAddressSchema.safeParse(`intake+${orgSlug}@${domain}`);
  if (!replyTo.success) return "unavailable";

  const token = issueInboundEmailToken({ orgId, userId, email });
  if (!token) return "unavailable";

  const signedSubject = formatInboundIntakeSubject(token, subject);
  if (!signedSubject) return "invalid_subject";

  // The Resend SDK logs provider error bodies outside production. Those can echo the token.
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "User-Agent": "DevOrbit",
      },
      body: JSON.stringify({
        from: from.data,
        to: [email],
        reply_to: replyTo.data,
        subject: signedSubject,
        text: "Reply within five minutes of requesting this email. Keep the subject and describe what you want to submit.",
      }),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok && acceptedEmailSchema.safeParse(await response.json()).success) return "sent";
    console.warn("[Outbound Intake Email] Resend did not accept the email", response.status);
  } catch {
    console.warn("[Outbound Intake Email] Resend request failed");
  }
  return "provider_error";
}
