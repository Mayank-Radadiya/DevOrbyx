import { z } from "zod";

/**
 * Zod validation schema for creating a Personal Access Token (PAT).
 * Accepts name and optional expires_in_days (or camelCase expiresInDays).
 */
export const createTokenSchema = z
  .object({
    name: z
      .string({ required_error: "Token name is required" })
      .trim()
      .min(1, "Token name is required")
      .max(255, "Token name must not exceed 255 characters"),
    expires_in_days: z
      .number({ invalid_type_error: "expires_in_days must be a number" })
      .int("expires_in_days must be an integer")
      .positive("expires_in_days must be greater than 0")
      .max(3650, "expires_in_days cannot exceed 3650 days")
      .optional()
      .nullable(),
    expiresInDays: z
      .number({ invalid_type_error: "expiresInDays must be a number" })
      .int("expiresInDays must be an integer")
      .positive("expiresInDays must be greater than 0")
      .max(3650, "expiresInDays cannot exceed 3650 days")
      .optional()
      .nullable(),
  })
  .transform((data) => ({
    name: data.name,
    expires_in_days: data.expires_in_days ?? data.expiresInDays ?? null,
  }));

export type CreateTokenInput = z.infer<typeof createTokenSchema>;

export interface PersonalAccessTokenResponse {
  id: string;
  name: string;
  prefix: string | null;
  expiresAt: Date | string | null;
  lastUsedAt?: Date | string | null;
  createdAt: Date | string;
}

export interface GeneratedPersonalAccessTokenResponse extends PersonalAccessTokenResponse {
  token: string;
}
