import { z } from "zod";

const verifiedDomainsSchema = z.record(z.string(), z.string().uuid());

/** Resolves the organization whose ownership of the email domain was verified. */
export function getApprovedSsoOrgId(domain: string): string | undefined {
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
