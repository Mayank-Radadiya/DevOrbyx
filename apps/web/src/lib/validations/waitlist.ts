import { z } from "zod";

export const WAITLIST_SOURCES = [
  "hero_banner",
  "final_cta",
  "footer",
  "enterprise_contact",
] as const;
export type WaitlistSource = (typeof WAITLIST_SOURCES)[number];

export const WAITLIST_SUCCESS_MESSAGE = "Thanks for joining! We'll be in touch.";

/**
 * Task 177: Waitlist lead-capture payload.
 * `website` is a honeypot field — real users leave it empty, bots fill it.
 */
export const waitlistSubmissionSchema = z.object({
  email: z
    .string({ required_error: "Email is required" })
    .trim()
    .toLowerCase()
    .min(1, "Email is required")
    .email("Enter a valid email address")
    .max(255, "Email must be 255 characters or fewer"),
  source: z.enum(WAITLIST_SOURCES).optional().default("hero_banner"),
  website: z.string().max(1024).optional().default(""),
});

export type WaitlistSubmissionInput = z.infer<typeof waitlistSubmissionSchema>;
