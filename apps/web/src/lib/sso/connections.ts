import { and, eq, exists, isNull, sql } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db, orgs, ssoConnections } from "@/db";
import { encrypt, decrypt } from "@/lib/encryption";
import { getAppBaseUrl, getJacksonService, getSsoCallbackUrl, getSsoProduct } from "./jackson";

export const SSO_DOMAIN_PATTERN = /^[a-z0-9.-]+\.[a-z]{2,}$/i;

export function extractEmailDomain(email: string): string | null {
  const at = email.lastIndexOf("@");
  if (at === -1 || at === email.length - 1) {
    return null;
  }
  const domain = email
    .slice(at + 1)
    .toLowerCase()
    .trim();
  return SSO_DOMAIN_PATTERN.test(domain) ? domain : null;
}

export const createConnectionSchema = z
  .object({
    provider: z.enum(["saml", "oidc"]),
    tenant: z.string().regex(SSO_DOMAIN_PATTERN, "tenant must be an email domain"),
    metadataUrl: z.string().url().optional(),
    metadataXml: z.string().optional(),
    clientId: z.string().min(1).max(255).optional(),
    clientSecret: z.string().min(1).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.provider === "saml" && !val.metadataUrl && !val.metadataXml) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["metadataXml"],
        message: "SAML requires metadataUrl or metadataXml",
      });
    }
    if (val.provider === "oidc" && (!val.clientId || !val.clientSecret)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["clientId"],
        message: "OIDC requires clientId and clientSecret",
      });
    }
  });

export type CreateConnectionInput = z.infer<typeof createConnectionSchema>;

export const updateConnectionSchema = z.object({
  enforceSso: z.boolean().optional(),
  status: z.enum(["active", "inactive"]).optional(),
});

export type UpdateConnectionInput = z.infer<typeof updateConnectionSchema>;

const publicConnection = (row: typeof ssoConnections.$inferSelect) => ({
  id: row.id,
  orgId: row.orgId,
  tenant: row.tenant,
  product: row.product,
  provider: row.provider,
  metadataUrl: row.metadataUrl,
  clientId: row.clientId,
  enforceSso: row.enforceSso,
  status: row.status,
  createdAt: row.createdAt,
});

export type PublicSsoConnection = ReturnType<typeof publicConnection>;

/**
 * Creates a connection in Jackson (which parses/validates the IdP metadata
 * and generates SP credentials), then persists it in `sso_connections`.
 * Jackson's clientSecret and OIDC client secrets are stored encrypted.
 */
export async function createConnection(
  orgId: string,
  input: CreateConnectionInput
): Promise<PublicSsoConnection> {
  const existing = await db
    .select({ id: ssoConnections.id })
    .from(ssoConnections)
    .where(
      and(
        eq(ssoConnections.tenant, input.tenant.toLowerCase()),
        eq(ssoConnections.product, getSsoProduct())
      )
    )
    .limit(1);

  if (existing.length > 0) {
    throw new Error("An SSO connection already exists for this domain");
  }

  const jackson = await getJacksonService();
  const callbackUrl = getSsoCallbackUrl();

  let jacksonClientId: string | null = null;
  let jacksonClientSecret: string | null = null;

  if (input.provider === "saml") {
    const record = await jackson.apiController.createSAMLConnection({
      tenant: input.tenant.toLowerCase(),
      product: getSsoProduct(),
      defaultRedirectUrl: callbackUrl,
      redirectUrl: [callbackUrl],
      rawMetadata: input.metadataXml ?? "",
      ...(input.metadataUrl ? { metadataUrl: input.metadataUrl } : {}),
    });
    jacksonClientId = record.clientID;
    jacksonClientSecret = record.clientSecret;
  } else {
    const record = await jackson.apiController.createOIDCConnection({
      tenant: input.tenant.toLowerCase(),
      product: getSsoProduct(),
      defaultRedirectUrl: callbackUrl,
      redirectUrl: [callbackUrl],
      oidcDiscoveryUrl: input.metadataUrl!,
      oidcClientId: input.clientId!,
      oidcClientSecret: input.clientSecret!,
    });
    jacksonClientId = record.clientID;
    jacksonClientSecret = record.clientSecret;
  }

  const secretToStore = input.provider === "oidc" ? input.clientSecret! : jacksonClientSecret;

  const [row] = await db
    .insert(ssoConnections)
    .values({
      orgId,
      tenant: input.tenant.toLowerCase(),
      product: getSsoProduct(),
      provider: input.provider,
      metadataUrl: input.metadataUrl ?? null,
      metadataXml: input.metadataXml ?? null,
      clientId: jacksonClientId ?? input.clientId ?? null,
      clientSecret: encrypt(secretToStore),
    })
    .returning();

  return publicConnection(row);
}

export async function listConnections(orgId: string): Promise<PublicSsoConnection[]> {
  const rows = await db.select().from(ssoConnections).where(eq(ssoConnections.orgId, orgId));
  return rows.map(publicConnection);
}

export async function getConnectionByOrgAndId(
  orgId: string,
  connectionId: string
): Promise<typeof ssoConnections.$inferSelect | null> {
  const [row] = await db
    .select()
    .from(ssoConnections)
    .where(and(eq(ssoConnections.id, connectionId), eq(ssoConnections.orgId, orgId)))
    .limit(1);
  return row ?? null;
}

/** Decrypts the stored connection secret for server-side token exchange. */
export function decryptConnectionSecret(row: typeof ssoConnections.$inferSelect): string | null {
  if (!row.clientSecret) {
    return null;
  }
  try {
    return decrypt(row.clientSecret);
  } catch {
    return null;
  }
}

const verifiedDomainsSchema = z.record(z.string(), z.string().uuid());

function getApprovedSsoOrgId(domain: string): string | undefined {
  try {
    const approvals = verifiedDomainsSchema.safeParse(
      JSON.parse(process.env.SSO_VERIFIED_DOMAINS ?? "{}")
    );
    const tenant = domain.toLowerCase();
    if (approvals.success && Object.hasOwn(approvals.data, tenant)) {
      return approvals.data[tenant];
    }
  } catch {
    // A missing or malformed deployment approval cannot establish domain ownership.
  }
}

/** Checks whether a deployment operator verified this domain for the organization. */
export function isSsoDomainApprovedForOrg(domain: string, orgId: string): boolean {
  return getApprovedSsoOrgId(domain) === orgId;
}

/** Resolves the active SSO connection for a user's email domain. */
export async function findActiveConnectionByDomain(
  domain: string
): Promise<typeof ssoConnections.$inferSelect | null> {
  const orgId = getApprovedSsoOrgId(domain);
  if (!orgId) return null;

  const [row] = await db
    .select()
    .from(ssoConnections)
    .where(
      and(
        eq(ssoConnections.orgId, orgId),
        eq(ssoConnections.tenant, domain.toLowerCase()),
        eq(ssoConnections.product, getSsoProduct()),
        eq(ssoConnections.status, "active"),
        exists(
          new QueryBuilder()
            .select({ one: sql`1` })
            .from(orgs)
            .where(and(eq(orgs.id, ssoConnections.orgId), isNull(orgs.deletedAt)))
        )
      )
    )
    .limit(1);
  return row ?? null;
}

export async function isSsoEnforcedForEmail(email: string): Promise<boolean> {
  const domain = extractEmailDomain(email);
  if (!domain) {
    return false;
  }
  const connection = await findActiveConnectionByDomain(domain);
  return connection?.enforceSso ?? false;
}

export async function updateConnection(
  orgId: string,
  connectionId: string,
  input: UpdateConnectionInput
): Promise<PublicSsoConnection | null> {
  const existing = await getConnectionByOrgAndId(orgId, connectionId);
  if (!existing) {
    return null;
  }

  const [row] = await db
    .update(ssoConnections)
    .set({
      ...(input.enforceSso !== undefined ? { enforceSso: input.enforceSso } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    })
    .where(eq(ssoConnections.id, connectionId))
    .returning();

  return publicConnection(row);
}

export async function deleteConnection(orgId: string, connectionId: string): Promise<boolean> {
  const existing = await getConnectionByOrgAndId(orgId, connectionId);
  if (!existing) {
    return false;
  }

  try {
    const jackson = await getJacksonService();
    await jackson.apiController.deleteConnections({
      tenant: existing.tenant,
      product: existing.product,
    });
  } catch {
    // Jackson store may be unavailable; our row remains source of truth for deletion
  }

  await db.delete(ssoConnections).where(eq(ssoConnections.id, connectionId));
  return true;
}

/**
 * Returns the platform SP values an owner must register on their IdP.
 * Falls back to the app base URL as Entity ID when Jackson's SP config
 * is not yet seeded with certificates.
 */
export async function getSpConfig(): Promise<{
  acsUrl: string;
  entityId: string;
  baseUrl: string;
}> {
  let entityId = getAppBaseUrl();
  try {
    const jackson = await getJacksonService();
    const sp = await jackson.spConfig.get();
    if (sp?.entityId) {
      entityId = sp.entityId;
    }
  } catch {
    // keep fallback
  }
  return {
    acsUrl: getSsoCallbackUrl(),
    entityId,
    baseUrl: getAppBaseUrl(),
  };
}
