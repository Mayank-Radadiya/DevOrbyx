"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  customRules,
  db,
  orgMemberships,
  orgs,
  type CustomRule,
  type CustomRuleSeverity,
  type OrgRole,
} from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";

export interface ActionResult<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

const customRuleInputSchema = z.object({
  name: z.string().min(1, "Rule name is required").max(255),
  description: z.string().min(1, "Description is required"),
  regexPattern: z.string().min(1, "Regex pattern is required").max(1024),
  fileGlob: z.string().min(1, "File glob is required").max(255).default("*"),
  severity: z.enum(["low", "medium", "high", "critical"] as const).default("medium"),
  isActive: z.boolean().default(true),
});

export type CustomRuleInput = z.infer<typeof customRuleInputSchema>;

async function verifyOrgMaintainer(orgSlug: string) {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return { error: "Unauthorized: Please sign in." };
  }

  const [org] = await db
    .select({ id: orgs.id, slug: orgs.slug })
    .from(orgs)
    .where(eq(orgs.slug, orgSlug))
    .limit(1);

  if (!org) {
    return { error: "Organization not found." };
  }

  const [membership] = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!membership || !hasRequiredRole(membership.role as OrgRole, "maintainer")) {
    return { error: "Forbidden: You need maintainer or owner permissions." };
  }

  return { org, userId: session.user.id };
}

/**
 * Creates a new custom security rule for the organization.
 */
export async function createCustomRule(
  orgSlug: string,
  rawInput: CustomRuleInput
): Promise<ActionResult<CustomRule>> {
  const authRes = await verifyOrgMaintainer(orgSlug);
  if ("error" in authRes) {
    return { ok: false, error: authRes.error };
  }

  const parsed = customRuleInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message || "Validation failed" };
  }

  // Validate regex syntax
  try {
    new RegExp(parsed.data.regexPattern);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Invalid regular expression";
    return { ok: false, error: `Invalid regex pattern: ${msg}` };
  }

  const { org } = authRes;

  const [inserted] = await db
    .insert(customRules)
    .values({
      orgId: org.id,
      name: parsed.data.name,
      description: parsed.data.description,
      regexPattern: parsed.data.regexPattern,
      fileGlob: parsed.data.fileGlob,
      severity: parsed.data.severity as CustomRuleSeverity,
      isActive: parsed.data.isActive,
    })
    .returning();

  revalidatePath(`/dashboard/${orgSlug}/settings/security/rules`);
  return { ok: true, data: inserted };
}

/**
 * Updates an existing custom security rule.
 */
export async function updateCustomRule(
  orgSlug: string,
  ruleId: string,
  rawInput: CustomRuleInput
): Promise<ActionResult<CustomRule>> {
  const authRes = await verifyOrgMaintainer(orgSlug);
  if ("error" in authRes) {
    return { ok: false, error: authRes.error };
  }

  const parsed = customRuleInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message || "Validation failed" };
  }

  // Validate regex syntax
  try {
    new RegExp(parsed.data.regexPattern);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Invalid regular expression";
    return { ok: false, error: `Invalid regex pattern: ${msg}` };
  }

  const { org } = authRes;

  const [updated] = await db
    .update(customRules)
    .set({
      name: parsed.data.name,
      description: parsed.data.description,
      regexPattern: parsed.data.regexPattern,
      fileGlob: parsed.data.fileGlob,
      severity: parsed.data.severity as CustomRuleSeverity,
      isActive: parsed.data.isActive,
      updatedAt: new Date(),
    })
    .where(and(eq(customRules.id, ruleId), eq(customRules.orgId, org.id)))
    .returning();

  if (!updated) {
    return { ok: false, error: "Custom rule not found." };
  }

  revalidatePath(`/dashboard/${orgSlug}/settings/security/rules`);
  return { ok: true, data: updated };
}

/**
 * Toggles a custom rule's active state instantly.
 */
export async function toggleCustomRuleActive(
  orgSlug: string,
  ruleId: string,
  isActive: boolean
): Promise<ActionResult> {
  const authRes = await verifyOrgMaintainer(orgSlug);
  if ("error" in authRes) {
    return { ok: false, error: authRes.error };
  }

  const { org } = authRes;

  const [updated] = await db
    .update(customRules)
    .set({
      isActive,
      updatedAt: new Date(),
    })
    .where(and(eq(customRules.id, ruleId), eq(customRules.orgId, org.id)))
    .returning({ id: customRules.id });

  if (!updated) {
    return { ok: false, error: "Custom rule not found." };
  }

  revalidatePath(`/dashboard/${orgSlug}/settings/security/rules`);
  return { ok: true };
}

/**
 * Deletes a custom security rule.
 */
export async function deleteCustomRule(orgSlug: string, ruleId: string): Promise<ActionResult> {
  const authRes = await verifyOrgMaintainer(orgSlug);
  if ("error" in authRes) {
    return { ok: false, error: authRes.error };
  }

  const { org } = authRes;

  const [deleted] = await db
    .delete(customRules)
    .where(and(eq(customRules.id, ruleId), eq(customRules.orgId, org.id)))
    .returning({ id: customRules.id });

  if (!deleted) {
    return { ok: false, error: "Custom rule not found." };
  }

  revalidatePath(`/dashboard/${orgSlug}/settings/security/rules`);
  return { ok: true };
}
