import Link from "next/link";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";

const entitlements = {
  sso: {
    description: "SAML and OIDC single sign-on require the Enterprise plan.",
    features: [
      ["Corporate identities", "Use Okta, Azure AD, or Google Workspace for authentication."],
      ["Just-in-time provisioning", "Create a workspace account when an employee first signs in."],
      [
        "Domain enforcement",
        "Require users on your email domain to sign in through your identity provider.",
      ],
    ],
    salesSubject: "DevOrbyx Enterprise SSO Inquiry",
  },
  scim: {
    description: "SCIM 2.0 directory sync requires the Enterprise plan.",
    features: [
      ["Auto-provisioning", "Create accounts for employees assigned in your identity provider."],
      [
        "Instant offboarding",
        "Remove workspace access and invalidate tokens when employees are de-provisioned.",
      ],
    ],
    salesSubject: "DevOrbyx Enterprise SCIM Inquiry",
  },
  security: {
    description:
      "IP allowlisting restricts your organization to trusted network ranges. Upgrade to the Enterprise plan to configure an allowlist.",
    features: [],
    salesSubject: null,
  },
} as const;

/** Explains Enterprise eligibility where the organization has no access to configuration. */
export function EnterpriseSettingsPanel({
  feature,
  orgSlug,
}: {
  feature: keyof typeof entitlements;
  orgSlug: string;
}) {
  const entitlement = entitlements[feature];
  return (
    <section
      aria-label="Enterprise Feature"
      className="divide-y divide-hairline rounded-(--radius-panel) border border-hairline bg-panel"
      data-testid={feature === "security" ? undefined : `${feature}-upgrade-paywall`}
    >
      <div className="flex items-start gap-3 p-4 sm:p-6">
        <span className="grid size-9 shrink-0 place-items-center rounded-(--radius-control) bg-surface text-text-muted">
          <Lock aria-hidden="true" className="size-4" />
        </span>
        <div className="min-w-0 space-y-1">
          <h2 className="text-section font-medium tracking-tight">Enterprise Feature</h2>
          <p className="max-w-prose text-ui text-text-muted">{entitlement.description}</p>
        </div>
      </div>
      {entitlement.features.length > 0 && (
        <dl className="divide-y divide-hairline px-4 sm:px-6">
          {entitlement.features.map(([title, detail]) => (
            <div
              key={title}
              className="grid gap-1 py-3 sm:grid-cols-[minmax(9rem,1fr)_minmax(0,2fr)] sm:gap-4"
            >
              <dt className="text-ui font-medium">{title}</dt>
              <dd className="text-caption text-text-muted">{detail}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="flex flex-wrap gap-2 p-4 sm:px-6">
        <Button
          render={<Link href={`/dashboard/${orgSlug}/settings/billing`} />}
          data-testid={entitlement.salesSubject ? "upgrade-billing-link" : undefined}
        >
          {entitlement.salesSubject ? "Upgrade to Enterprise" : "View Plans"}
        </Button>
        {entitlement.salesSubject && (
          <Button
            variant="outline"
            render={
              <a
                href={`mailto:sales@devorbit.io?subject=${encodeURIComponent(entitlement.salesSubject)}`}
              />
            }
          >
            Contact Sales
          </Button>
        )}
      </div>
    </section>
  );
}
