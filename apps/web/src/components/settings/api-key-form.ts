import { z } from "zod";

export const ORG_API_KEY_SCOPE_OPTIONS = [
  { value: "read:repos", label: "read:repos", description: "List synchronized repositories." },
  {
    value: "write:repos",
    label: "write:repos",
    description: "Trigger repository analysis/sync runs.",
  },
  {
    value: "read:guardrails",
    label: "read:guardrails",
    description: "Fetch active guardrail violations.",
  },
] as const;

export const EXPIRATION_OPTIONS = [
  { label: "30 days", value: "30" },
  { label: "60 days", value: "60" },
  { label: "90 days", value: "90" },
  { label: "No Expiration", value: "none" },
] as const;

export const generateApiKeyFormSchema = z.object({
  name: z
    .string({ required_error: "API key name is required" })
    .trim()
    .min(1, "API key name is required")
    .max(255, "API key name must not exceed 255 characters"),
  expires_in_days: z
    .string()
    .refine((value) => EXPIRATION_OPTIONS.some((option) => option.value === value), {
      message: "Select a valid expiration period",
    })
    .default("90"),
  scopes: z
    .array(z.enum(["read:repos", "write:repos", "read:guardrails"]))
    .min(1, "Select at least one scope"),
});

export type GenerateApiKeyFormData = z.infer<typeof generateApiKeyFormSchema>;

/** Converts the selected form expiry to the API's days-or-null representation. */
export function toExpiryDays(value: GenerateApiKeyFormData["expires_in_days"]): number | null {
  return value === "none" ? null : Number(value);
}
