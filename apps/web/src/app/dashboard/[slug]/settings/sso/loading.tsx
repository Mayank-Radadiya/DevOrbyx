import { SecuritySettingsLoading } from "@/components/settings/security-settings-loading";

/** Shows a skeleton while settings load. */
export default function Loading() {
  return <SecuritySettingsLoading title="Single Sign-On (SAML / OIDC)" layout="identity" />;
}
