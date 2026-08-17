import { z } from "zod";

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
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Slug must contain only lowercase alphanumeric characters and single hyphens (e.g. 'my-org')"
    ),
});

export type CreateOrgInput = z.infer<typeof createOrgSchema>;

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
