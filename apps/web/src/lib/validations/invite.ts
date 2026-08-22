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

/**
 * Roles the given actor may assign when inviting a member.
 * Maintainers (and below) cannot grant the owner role — mirrors the
 * server-side 403 in POST /api/orgs/[orgId]/invites to prevent
 * client-side privilege escalation attempts.
 */
export function getAssignableRoles(currentRole: OrgRole): OrgRole[] {
  return currentRole === "owner" ? [...ORG_ROLES] : ORG_ROLES.filter((r) => r !== "owner");
}

/** Client-safe shape of a pending invitation (no token). */
export interface PendingInvite {
  id: string;
  email: string;
  role: OrgRole;
  expiresAt: string | Date;
  createdAt?: string | Date;
  isExpired: boolean;
}
