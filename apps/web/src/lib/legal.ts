/**
 * Legal Agreements & Compliance Versioning
 *
 * Formal, auditable tracking of Terms of Service (ToS) and Privacy Policy consent.
 * Changes to NEXT_PUBLIC_CURRENT_LEGAL_VERSION invalidate previous consents and require
 * users to re-accept updated legal terms on their next login/dashboard navigation.
 */

export const DEFAULT_LEGAL_VERSION = "v1.0.0";

/**
 * Returns the active legal version required for platform access.
 * Defaults to "v1.0.0" if not configured in the environment.
 */
export function getCurrentLegalVersion(): string {
  return process.env.NEXT_PUBLIC_CURRENT_LEGAL_VERSION || DEFAULT_LEGAL_VERSION;
}

/**
 * App-wide legal version constant.
 */
export const LEGAL_VERSION = process.env.NEXT_PUBLIC_CURRENT_LEGAL_VERSION || DEFAULT_LEGAL_VERSION;

/**
 * Canonical paths to static legal documents.
 */
export const LEGAL_PATHS = {
  tos: "/legal/terms",
  privacy: "/legal/privacy",
} as const;

/**
 * Evaluates whether a user entity has formally accepted the currently active legal version.
 */
export function hasAcceptedCurrentLegal(
  user?: { legalDocumentVersion?: string | null; [key: string]: unknown } | null
): boolean {
  if (!user) return false;
  const version =
    (user.legalDocumentVersion as string | undefined | null) ??
    (user["legal_document_version"] as string | undefined | null);
  if (!version) return false;
  return version === getCurrentLegalVersion();
}
