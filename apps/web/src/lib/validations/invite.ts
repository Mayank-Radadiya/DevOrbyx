import { z } from "zod";
import { ORG_ROLES, type OrgRole } from "./org";

export { ORG_ROLES, type OrgRole };

/**
 * Zod validation schema for creating a team member invitation.
 * Normalizes email address to lowercase and trims leading/trailing whitespace.
 */
export const createInviteSchema = z.object({
  email: z
    .string({ required_error: "Email is required" })
    .trim()
    .min(1, "Email is required")
    .max(255, "Email must not exceed 255 characters")
    .email("Invalid email format")
    .transform((val) => val.toLowerCase()),
  role: z.enum(ORG_ROLES, {
    errorMap: () => ({ message: "Role must be one of: owner, maintainer, contributor, viewer" }),
  }),
});

export type CreateInviteInput = z.infer<typeof createInviteSchema>;
