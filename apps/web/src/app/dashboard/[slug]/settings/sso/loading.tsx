import { SecuritySettingsLoading } from "@/components/settings/security-settings-loading";

/** Reserves the security settings layout while workspace data loads. */
export default function Loading() {
  return <SecuritySettingsLoading title="Single Sign-On (SAML / OIDC)" layout="sso" />;
}
