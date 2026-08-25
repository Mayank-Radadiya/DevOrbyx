import { z } from "zod";
import { ORG_API_KEY_SCOPES } from "@/db";

/**
 * Zod validation schema for creating an Organization API Key.
 * Accepts name, expires_in_days (30 | 60 | 90 | null = never), and scopes.
 */
export const createOrgApiKeySchema = z.object({
  name: z
    .string({ required_error: "API key name is required" })
    .trim()
    .min(1, "API key name is required")
    .max(255, "API key name must not exceed 255 characters"),
  expires_in_days: z
    .union([z.literal(30), z.literal(60), z.literal(90)], {
      errorMap: () => ({ message: "expires_in_days must be 30, 60, or 90" }),
    })
    .nullable()
    .optional(),
  scopes: z
    .array(z.enum(ORG_API_KEY_SCOPES), {
      required_error: "At least one scope is required",
    })
    .min(1, "Select at least one scope")
    .max(ORG_API_KEY_SCOPES.length),
});

export type CreateOrgApiKeyInput = z.infer<typeof createOrgApiKeySchema>;

export interface OrgApiKeyResponse {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  expiresAt: Date | string | null;
  lastUsedAt?: Date | string | null;
  createdAt: Date | string;
}

export interface GeneratedOrgApiKeyResponse extends OrgApiKeyResponse {
  key: string;
}
