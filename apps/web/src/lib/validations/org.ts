import { z } from "zod";

export const ORG_ROLES = ["owner", "maintainer", "contributor", "viewer"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];
export const orgRoleZodSchema = z.enum(ORG_ROLES);

const ORG_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ORG_SLUG_FORMAT_ERROR =
  "Slug must contain only lowercase alphanumeric characters and single hyphens (e.g. 'my-org')";

/** Validates an existing organization slug without normalizing the route identifier. */
export const orgSlugSchema = z.string().max(255).regex(ORG_SLUG_PATTERN, ORG_SLUG_FORMAT_ERROR);

/**
 * Zod validation schema for organization creation.
 * Enforces URL-safe kebab-case slug formatting.
 */
export const createOrgSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Organization name must be at least 2 characters")
    .max(255, "Organization name must not exceed 255 characters"),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, "Slug must be at least 2 characters")
    .max(64, "Slug must not exceed 64 characters")
    .regex(ORG_SLUG_PATTERN, ORG_SLUG_FORMAT_ERROR),
});

export type CreateOrgInput = z.infer<typeof createOrgSchema>;

/**
 * Zod validation schema for updating organization details or onboarding state.
 */
export const updateOrgSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Organization name must be at least 2 characters")
    .max(255, "Organization name must not exceed 255 characters")
    .optional(),
  onboardingCompleted: z.boolean().optional(),
  onboarding_completed: z.boolean().optional(),
});

export type UpdateOrgInput = z.infer<typeof updateOrgSchema>;

/**
 * Zod validation schema for inviting/adding an organization member via UI form.
 */
export const inviteMemberSchema = z.object({
  github_username: z
    .string()
    .trim()
    .min(1, "GitHub username or email is required")
    .max(255, "Identifier is too long"),
  role: orgRoleZodSchema,
});

export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;

/**
 * Zod validation schema for updating a member's role.
 */
export const updateMemberRoleSchema = z.object({
  role: orgRoleZodSchema,
});

export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;

/**
 * Type representing an organization member record with joined user profile.
 */
export interface MemberWithUser {
  id: string;
  orgId: string;
  userId: string;
  role: OrgRole;
  createdAt: string | Date;
  updatedAt?: string | Date;
  user: {
    id: string;
    githubUsername: string | null;
    email: string | null;
    avatarUrl: string | null;
  };
}

/**
 * Generates a clean, URL-friendly kebab-case slug from a raw string input.
 * Strips non-alphanumeric characters, converts whitespace and underscores to hyphens,
 * and collapses multiple hyphens.
 */
export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // remove diacritics
    .replace(/[\s_]+/g, "-") // convert spaces & underscores to hyphens first
    .replace(/[^a-z0-9-]/g, "") // remove non-alphanumerics except hyphens
    .replace(/-+/g, "-") // collapse repeated hyphens
    .replace(/^-+|-+$/g, ""); // strip leading & trailing hyphens
}
