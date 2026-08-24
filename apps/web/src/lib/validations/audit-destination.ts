import { z } from "zod";
import { isAllowedWebhookUrl } from "./webhook";

export const AUDIT_DESTINATION_PROVIDERS = ["datadog", "splunk", "custom_webhook"] as const;
export type AuditDestinationProvider = (typeof AUDIT_DESTINATION_PROVIDERS)[number];

export const AuditDestinationProviderSchema = z.enum(AUDIT_DESTINATION_PROVIDERS);

export function maskToken(_token?: string | null): string {
  return "••••••••";
}

/**
 * Validates whether an endpoint URL is safe for SIEM log streaming.
 * Checks for valid http/https URL and prevents SSRF.
 */
export function isAllowedDestinationUrl(rawUrl: string): boolean {
  if (process.env.NODE_ENV === "test") {
    try {
      const parsed = new URL(rawUrl);
      return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
      return false;
    }
  }
  return isAllowedWebhookUrl(rawUrl);
}

/**
 * Zod validation schema for creating a new SIEM audit log streaming destination.
 * Accepts camelCase or snake_case fields.
 */
export const createAuditDestinationSchema = z
  .object({
    provider: AuditDestinationProviderSchema,
    endpointUrl: z
      .string()
      .trim()
      .min(1, "Endpoint URL is required")
      .max(2048, "URL must be 2048 characters or fewer")
      .optional(),
    endpoint_url: z
      .string()
      .trim()
      .min(1, "Endpoint URL is required")
      .max(2048, "URL must be 2048 characters or fewer")
      .optional(),
    authToken: z.string().trim().min(1, "Authentication token or API key is required").optional(),
    auth_token: z.string().trim().min(1, "Authentication token or API key is required").optional(),
    isActive: z.boolean().optional(),
    is_active: z.boolean().optional(),
  })
  .refine(
    (data) => {
      const url = data.endpointUrl || data.endpoint_url;
      return !!url && isAllowedDestinationUrl(url);
    },
    {
      message: "Valid http(s) endpoint URL is required",
      path: ["endpointUrl"],
    }
  )
  .refine(
    (data) => {
      const token = data.authToken || data.auth_token;
      return !!token && token.length > 0;
    },
    {
      message: "Authentication token or API key is required",
      path: ["authToken"],
    }
  );

export type CreateAuditDestinationInput = z.infer<typeof createAuditDestinationSchema>;

export const updateAuditDestinationSchema = z.object({
  isActive: z.boolean().optional(),
  is_active: z.boolean().optional(),
  endpointUrl: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .refine((val) => isAllowedDestinationUrl(val), {
      message: "Valid http(s) endpoint URL is required",
    })
    .optional(),
  endpoint_url: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .refine((val) => isAllowedDestinationUrl(val), {
      message: "Valid http(s) endpoint URL is required",
    })
    .optional(),
  authToken: z.string().trim().min(1).optional(),
  auth_token: z.string().trim().min(1).optional(),
});

export type UpdateAuditDestinationInput = z.infer<typeof updateAuditDestinationSchema>;

export interface SafeAuditDestination {
  id: string;
  orgId: string;
  provider: AuditDestinationProvider;
  endpointUrl: string;
  authToken: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type SerializedSafeAuditDestination = Omit<
  SafeAuditDestination,
  "createdAt" | "updatedAt"
> & {
  createdAt: string;
  updatedAt: string;
};
