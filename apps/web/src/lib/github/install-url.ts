/** Routes a GitHub install click through the authenticated state endpoint. */
export function githubInstallStartPath(orgId: string, onboarding = false): string {
  const params = new URLSearchParams({ orgId });
  if (onboarding) params.set("onboarding", "1");
  return `/api/github/install-state?${params}`;
}
