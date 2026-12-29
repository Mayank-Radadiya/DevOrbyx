# Phase 1 screen and component audit

Static snapshot of origin/v2.0.0 at 3e1fc6fb7450fa4c25506b276caeab184f704923. The v2.1.0 bootstrap 674fbf8ca810e7d8f51a8d061388130df421788c adds only the redesign brief. **All screens remain visually unchecked.** Findings describe source behavior and review risks. No browser, test, service or workflow was run.

## 1. Route inventory

The command `find apps/web/src/app -name 'page.tsx' | sort` yields **73 pages**, including redirects. The wave column uses 1A, 1B, 2A and 2B. Wave assignments follow Phase 4. The future repo index belongs to 1B and is absent from this count. Source citations below use apps/web/src as the base unless fully qualified.

### Shell and gate key

- All routes inherit app/layout.tsx with Provider, analytics, CommandMenu, main and CookieBanner. Standalone means this alone plus page content. No shared header or footer unless listed. Back/theme denotes a local back link and theme toggle. Legal adds sibling links and local footer navigation. Landing uses landing/Nav and Footer. Marketing uses MarketingHeader and MarketingFooter. Header denotes layout/Header. Guest means public with signed-in redirect to /dashboard.
- D inherits dashboard/layout.tsx, session and ReportIssueButton. proxy.ts:84–134 applies tenant network checks, session redirects and dashboard legal consent. W adds slug membership and desktop Header, Sidebar, MobileNav, Footer and #workspace-content. Until setup completes the slug layout substitutes OnboardingView for children. A adds the analytics container and page AnalyticsHeader. R adds RepoSubnav to W. Chat adds SessionSidebar to R. M means maintainer or owner, O owner. A verb after a role limits that action. Issue DECIDER_FREE_ROLES includes contributor, maintainer and owner.
- Admin requires session and users.isSuperAdmin in admin/layout.tsx with AdminHeader. Personal requires session and layout/Header in settings/layout.tsx. Wizard requires onboarding/layout.tsx session. These describe render gates, not independent authorization of mutations.
- DB denotes a server query via @/db. Named helpers are server imports unless marked client or paired with client controls. A server read plus client request/action is hybrid. The source column includes direct query tables and selected import paths. L/E mean a same-directory loading/error file, a dash means absent. Ancestors, inline Suspense and component states can still apply. Redirects have no screen states of their own.


### Admin and approval

| Route · Wave | Source file | Purpose → main action | Data and imports | Shell and gate | L/E | Current problem or review risk |
|---|---|---|---|---|---|---|
| `/admin/features` · 2B | `apps/web/src/app/admin/features/page.tsx` | Feature flags → Toggle a flag | `DB · orgMemberships, featureFlags, orgFeatureOverrides` | Admin + owner of at least one org | – / – | Extra owner check can deny an admitted super-admin |
| `/admin/overview` · 2B | `apps/web/src/app/admin/overview/page.tsx` | Platform health → Inspect queues and incidents | `getPlatformKpis + getRecentPlatformActivity + getMaintenanceMode + getTemporalTelemetry + getOpsOverview · @/lib/admin/telemetry, @/lib/maintenance` | Admin | – / – | Large telemetry panel shares one Suspense reveal |
| `/admin` · 2B | `apps/web/src/app/admin/page.tsx` | Admin entry → Forward to overview | `redirect` | Admin | – / E | No intermediate feedback |
| `/approve/[token]` · 2B | `apps/web/src/app/approve/[token]/page.tsx` | Plan consent → Approve run | `DB + verifyMagicLinkToken + approveRunAction · runs · @/lib/auth/magic-links` | Back/theme · signed approve token | – / – | Gradient and glass duplicate reject · nested main |

### Workspace and repositories

| Route · Wave | Source file | Purpose → main action | Data and imports | Shell and gate | L/E | Current problem or review risk |
|---|---|---|---|---|---|---|
| `/dashboard/[slug]/activity` · 2A | `apps/web/src/app/dashboard/[slug]/activity/page.tsx` | AI activity → Filter by repository or action | `DB + ActivityFeed.fetch via buildAiActionsRequestUrl /api/orgs/${orgId}/ai-actions · orgs, orgMemberships, repos · @/components/activity/activity-feed` | W | L / – | Separate repository load and feed request delay first results |
| `/dashboard/[slug]/analytics/dora` · 2A | `apps/web/src/app/dashboard/[slug]/analytics/dora/page.tsx` | Delivery health → Inspect incidents | `getDoraMetrics · orgs, orgMemberships · @/lib/dora` | A M | L / – | Restricted viewers still reach analytics navigation |
| `/dashboard/[slug]/analytics` · 2A | `apps/web/src/app/dashboard/[slug]/analytics/page.tsx` | Organization usage → Compare spend and repos | `DB + readDb + getOrgMonthlySpend · orgs, orgMemberships, repoMetrics, repos · @/components/analytics/token-tracker` | A M · O spend | L / E | Token tracker competes with rollups |
| `/dashboard/[slug]/analytics/quality` · 2A | `apps/web/src/app/dashboard/[slug]/analytics/quality/page.tsx` | Review quality → Compare quality trends | `getQualityMetrics · orgs, orgMemberships · @/lib/quality` | A M | L / – | Repeated access-denial header branches |
| `/dashboard/[slug]/analytics/roi` · 2A | `apps/web/src/app/dashboard/[slug]/analytics/roi/page.tsx` | Return on automation → Inspect PR breakdown | `getOrgRoiAnalytics + getOrgRoiPrBreakdown · orgs, orgMemberships · @/lib/roi-analytics, @/lib/roi/queries` | A M | L / – | Partial baseline empty state amid populated charts |
| `/dashboard/[slug]/onboarding/[step]` · 2B | `apps/web/src/app/dashboard/[slug]/onboarding/[step]/page.tsx` | Resume setup → Open named step | `DB + OnboardingView /api/orgs/${org.id}/repos · orgs, orgMemberships · @/components/onboarding/onboarding-view` | W | – / – | Parent can replace requested step |
| `/dashboard/[slug]/onboarding` · 2B | `apps/web/src/app/dashboard/[slug]/onboarding/page.tsx` | Workspace setup → Continue wizard | `DB + OnboardingView /api/orgs/${org.id}/repos · orgs, orgMemberships · @/components/onboarding/onboarding-view` | W | – / – | Query step overlaps path variant and parent |
| `/dashboard/[slug]` · 1B | `apps/web/src/app/dashboard/[slug]/page.tsx` | Workspace overview → Open repo or recent run | `DB + OrgOverviewView /api/orgs/${orgId}/metrics?days=30 and /api/orgs/${orgId}/metrics/top-repos · orgs, orgMemberships, repos, runs · @/components/dashboard/org-overview-view` | W | L / – | Metrics precede triage, approvals lack a dedicated queue |
| `/dashboard/[slug]/repos/[repoId]/analytics` · 1B | `apps/web/src/app/dashboard/[slug]/repos/[repoId]/analytics/page.tsx` | Repo performance → Change time window | `DB + AnalyticsView /api/orgs/${orgId}/repos/${repoId}/metrics?days=${selectedDays} · orgs, orgMemberships, repos · @/components/analytics/analytics-view` | R | – / – | Client metrics waterfall after server lookup |
| `/dashboard/[slug]/repos/[repoId]/ask` · 1B | `apps/web/src/app/dashboard/[slug]/repos/[repoId]/ask/page.tsx` | One-off code questions → Send question | `DB + RepoAskView /api/orgs/${orgId}/repos/${repoId}/chat · orgs, orgMemberships, repos · @/components/repos/repo-ask-view` | R | – / – | Competes with session chat |
| `/dashboard/[slug]/repos/[repoId]/chat/[sessionId]` · 1B | `apps/web/src/app/dashboard/[slug]/repos/[repoId]/chat/[sessionId]/page.tsx` | Conversation → Continue thread | `DB + RepoChatView /api/orgs/${orgId}/repos/${repoId}/chat · orgs, orgMemberships, repos, chatSessions, chatMessages · @/components/repos/repo-chat-view` | Chat + session owner | – / – | History sidebar stacks with workspace navigation |
| `/dashboard/[slug]/repos/[repoId]/chat` · 1B | `apps/web/src/app/dashboard/[slug]/repos/[repoId]/chat/page.tsx` | Chat entry → Start conversation | `DB + NewChatButton · orgs, orgMemberships, repos · @/components/repos/new-chat-button` | Chat | – / – | Empty prompt also serves returning users with history |
| `/dashboard/[slug]/repos/[repoId]/code` · 1B | `apps/web/src/app/dashboard/[slug]/repos/[repoId]/code/page.tsx` | Source viewer → Load path and ref | `DB + octokit.repos.getContent · orgs, orgMemberships, repos` | R | – / – | Custom fixed-width file input, truncated and binary cases |
| `/dashboard/[slug]/repos/[repoId]/dependencies` · 1B | `apps/web/src/app/dashboard/[slug]/repos/[repoId]/dependencies/page.tsx` | Dependency alerts → Triage vulnerability | `DB + VulnerabilityTable · orgs, orgMemberships, repos, dependencyVulnerabilities · @/components/dependencies/vulnerability-table` | R · contributor+ edit | – / – | Hardcoded severity colors and tiny uppercase badges |
| `/dashboard/[slug]/repos/[repoId]/issues/[issueId]` · 1B | `apps/web/src/app/dashboard/[slug]/repos/[repoId]/issues/[issueId]/page.tsx` | Issue detail → Generate plan | `DB + GeneratePlanButton · orgs, orgMemberships, repos, issues · @/components/issues/generate-plan-button` | R · DECIDER_FREE_ROLES, open named repo issue | – / – | Conditional CTA disappears for ineligible issues |
| `/dashboard/[slug]/repos/[repoId]/issues` · 1B | `apps/web/src/app/dashboard/[slug]/repos/[repoId]/issues/page.tsx` | Issue queue → Filter and open issue | `DB + RepoIssuesView · orgs, orgMemberships, repos, issues · @/components/repos/repo-issues-view` | R | – / – | Local breadcrumb repeats repo context |
| `/dashboard/[slug]/repos/[repoId]` · 1B | `apps/web/src/app/dashboard/[slug]/repos/[repoId]/page.tsx` | Repository health → Inspect failures and runs | `DB + RepoOverviewView · orgs, orgMemberships, repos, issues, runs, ciFailures · @/components/repos/repo-overview-view` | R | – / – | Separate overview composition from workspace metrics |
| `/dashboard/[slug]/repos/[repoId]/remediations` · 1B | `apps/web/src/app/dashboard/[slug]/repos/[repoId]/remediations/page.tsx` | Remediation backlog → Trigger fix | `DB + RemediationTaskTable · orgs, orgMemberships, repos, remediationTasks · @/components/remediations/task-table` | R · M trigger | – / – | Extra breadcrumb over subnav and task table |
| `/dashboard/[slug]/repos/[repoId]/runs/[runId]` · 1B | `apps/web/src/app/dashboard/[slug]/repos/[repoId]/runs/[runId]/page.tsx` | Run evidence → Review plan and intervene | `DB + RunReviewView · orgs, orgMemberships, repos, runs, runSnapshots, agentEventLogs, budgetCaps · @/components/repos/run-review-view` | R · role passed to review | – / E | Track duplicates review queries, no shared landing track |
| `/dashboard/[slug]/repos/[repoId]/runs` · 1B | `apps/web/src/app/dashboard/[slug]/repos/[repoId]/runs/page.tsx` | Execution history → Start or inspect run | `DB + RunsListView · orgs, orgMemberships, repos, runs · @/components/repos/runs-list-view` | R · contributor+ start | – / – | Start wizard and history share dense heading area |
| `/dashboard/[slug]/repos/[repoId]/secrets` · 1B | `apps/web/src/app/dashboard/[slug]/repos/[repoId]/secrets/page.tsx` | Exposed credentials → Triage finding | `DB + ./secrets-table · orgs, orgMemberships, repos, leakedSecrets` | R · M triage | – / – | Local table diverges from dependency triage |
| `/dashboard/[slug]/repos/[repoId]/settings/guardrails` · 1B | `apps/web/src/app/dashboard/[slug]/repos/[repoId]/settings/guardrails/page.tsx` | Legacy guardrails entry → Forward to settings tab | `redirect ?tab=guardrails` | R | – / – | No independent view, preserve deep link |
| `/dashboard/[slug]/repos/[repoId]/settings` · 1B | `apps/web/src/app/dashboard/[slug]/repos/[repoId]/settings/page.tsx` | Repo policy → Configure guardrails and models | `DB + GuardrailsConfigView · orgs, orgMemberships, repos, codeEmbeddings, noGoZones, blastRadiusRules · @/components/repos/guardrails-config-view` | R · M manage | – / – | Disconnect sends users to missing index |
| `/dashboard/[slug]/repos/connect` · 1B | `apps/web/src/app/dashboard/[slug]/repos/connect/page.tsx` | GitHub connections → Activate repository | `DB + useRepoConnect /api/orgs/${orgId}/repos · orgs, orgMemberships` | W · M manage | – / – | Active tab doubles as missing repo list |
| `/dashboard/[slug]/security` · 2A | `apps/web/src/app/dashboard/[slug]/security/page.tsx` | Security posture → Investigate violations | `DB + ViolationTable · orgs, orgMemberships, repos, guardrails, guardrailLogs · @/components/security/violation-table` | W · M manage | – / – | Stats cards use tiny uppercase captions |

### Workspace settings

| Route · Wave | Source file | Purpose → main action | Data and imports | Shell and gate | L/E | Current problem or review risk |
|---|---|---|---|---|---|---|
| `/dashboard/[slug]/settings/audit` · 2A | `apps/web/src/app/dashboard/[slug]/settings/audit/page.tsx` | Audit export → Download records | `DB + AuditExportView + buildAuditLedgerPreviewUrl · orgs, orgMemberships · @/components/audit/audit-export-view` | W O | – / E | Separate destination from log browser |
| `/dashboard/[slug]/settings/audit-logs` · 2A | `apps/web/src/app/dashboard/[slug]/settings/audit-logs/page.tsx` | Audit history → Inspect event | `DB + AuditLogsTable · auditLogs, orgs, orgMemberships · @/components/audit-logs/audit-table` | W M · O export | – / E | Export visibility differs by role |
| `/dashboard/[slug]/settings/audit-streaming` · 2A | `apps/web/src/app/dashboard/[slug]/settings/audit-streaming/page.tsx` | SIEM integration → Add destination | `DB + AuditStreamingTable · auditDestinations, orgs, orgMemberships · @/components/audit-streaming/audit-streaming-table` | W O · Enterprise configure | – / E | Standalone paywall competes with settings frame |
| `/dashboard/[slug]/settings/billing` · 2A | `apps/web/src/app/dashboard/[slug]/settings/billing/page.tsx` | Subscription → Manage plan | `getOrgUsage + DB · orgs, orgMemberships · @/lib/billing/usage` | W · O manage | L / E | Return banners and owner restrictions share usage panel |
| `/dashboard/[slug]/settings/budgets` · 2A | `apps/web/src/app/dashboard/[slug]/settings/budgets/page.tsx` | Spend limits → Change cap | `DB + BudgetCapsManager /api/orgs/${orgId}/budget-caps · orgs, orgMemberships · @/components/settings/budget-caps-manager` | W O | L / E | Nonowners forwarded to costs which also restricts access |
| `/dashboard/[slug]/settings/costs` · 2A | `apps/web/src/app/dashboard/[slug]/settings/costs/page.tsx` | Cost analysis → Inspect spend breakdown | `DB + CostSeriesChart · orgs, orgMemberships, agentEventLogs, budgetCaps · @/components/settings/cost-series-chart` | W M | L / E | Local breakdown and independent chart loading |
| `/dashboard/[slug]/settings/data` · 2A | `apps/web/src/app/dashboard/[slug]/settings/data/page.tsx` | Storage policy → Review retention | `getOrgFootprint + DataRetentionPanel · orgs, orgMemberships · @/lib/footprint, @/components/settings/data-retention-panel` | W M | L / E | Data management uses billing chrome |
| `/dashboard/[slug]/settings/developer/api-keys` · 2A | `apps/web/src/app/dashboard/[slug]/settings/developer/api-keys/page.tsx` | Organization credentials → Generate API key | `listOrgApiKeys + ApiKeysManager · orgs, orgMemberships · @/lib/api-auth, @/components/settings/api-keys-manager` | W M | L / E | Back-link shell differs from personal tokens |
| `/dashboard/[slug]/settings/github` · 2A | `apps/web/src/app/dashboard/[slug]/settings/github/page.tsx` | GitHub integration → Install app or inspect sync | `DB + InstallGitHubAppButton · orgs, orgMemberships, repos · @/components/orgs/install-github-app-button` | W M · O install | L / E | Install action duplicated in general settings |
| `/dashboard/[slug]/settings/guardrails` · 2A | `apps/web/src/app/dashboard/[slug]/settings/guardrails/page.tsx` | Workspace policy → Manage guardrails | `DB + GuardrailsManagementView · orgs, orgMemberships, repos, guardrails · @/components/guardrails/guardrails-management-view` | W · M manage | L / E | Billing frame around nonbilling policy |
| `/dashboard/[slug]/settings/keys` · 2A | `apps/web/src/app/dashboard/[slug]/settings/keys/page.tsx` | Provider secrets → Manage BYOK | `DB + ByokKeysManager /api/orgs/${orgId}/byok · orgs, orgMemberships · @/components/settings/byok-keys-manager` | W O | L / E | Keys nav ambiguous beside developer API keys |
| `/dashboard/[slug]/settings` · 2A | `apps/web/src/app/dashboard/[slug]/settings/page.tsx` | Workspace configuration → Choose settings or integration | `DB + SettingsDetails · orgs, orgMemberships, slackInstallations` | W | – / – | Duplicates sidebar destinations and GitHub setup |
| `/dashboard/[slug]/settings/scim` · 2A | `apps/web/src/app/dashboard/[slug]/settings/scim/page.tsx` | Provisioning → Configure SCIM | `getScimTokenForOrg · orgs, orgMemberships · @/lib/scim` | W O · Enterprise configure | L / E | Local paywall and breadcrumb repeated in SSO |
| `/dashboard/[slug]/settings/security` · 2A | `apps/web/src/app/dashboard/[slug]/settings/security/page.tsx` | Network access → Edit IP allowlist | `DB + ./ip-allowlist-manager · orgs, orgMemberships, ipAllowlists` | W O · Enterprise configure | L / E | Separate paywall, security label overlaps posture |
| `/dashboard/[slug]/settings/security/rules` · 2A | `apps/web/src/app/dashboard/[slug]/settings/security/rules/page.tsx` | Custom checks → Edit rule | `DB + CustomRulesTable · orgs, orgMemberships, customRules · @/components/security/rules/custom-rules-table` | W · M manage | L / E | Nested under owner-only network page despite broader audience |
| `/dashboard/[slug]/settings/sso` · 2A | `apps/web/src/app/dashboard/[slug]/settings/sso/page.tsx` | Identity federation → Configure SSO | `DB + listConnections + getSpConfig + SSOConfiguration · orgs, orgMemberships · @/lib/sso/connections, @/components/settings/sso-configuration` | W O · Enterprise configure | L / E | Repeated upgrade card and settings heading |
| `/dashboard/[slug]/settings/team` · 2A | `apps/web/src/app/dashboard/[slug]/settings/team/page.tsx` | Membership → Invite member | `DB + MembersTable + PendingInvitesList · orgMemberships, orgInvites, orgs · @/components/orgs/members-table, @/components/team/pending-invites-list` | W · M invites | – / E | Two separately loading lists can shift vertically |
| `/dashboard/[slug]/settings/webhooks` · 2A | `apps/web/src/app/dashboard/[slug]/settings/webhooks/page.tsx` | Event delivery → Configure webhook | `DB + WebhookList · webhooks, orgs, orgMemberships · @/components/webhooks/webhook-list` | W M | – / E | Resend and test deferred |

### Workspace welcome

| Route · Wave | Source file | Purpose → main action | Data and imports | Shell and gate | L/E | Current problem or review risk |
|---|---|---|---|---|---|---|
| `/dashboard/[slug]/welcome` · 2B | `apps/web/src/app/dashboard/[slug]/welcome/page.tsx` | Workspace naming → Save name | `DB + WelcomeNameOrgForm /api/orgs/${orgId} · orgs, orgMemberships · @/components/orgs/welcome-name-org-form` | W · M rename | – / – | Full-height glass panel inside shell |

### Dashboard entry

| Route · Wave | Source file | Purpose → main action | Data and imports | Shell and gate | L/E | Current problem or review risk |
|---|---|---|---|---|---|---|
| `/dashboard/github/install` · 2B | `apps/web/src/app/dashboard/github/install/page.tsx` | Installation handoff → Create organization | `canManageGitHubInstallation + POST /api/github/callback · @/lib/github/installation-authority` | D · installation authority to submit | – / – | Permission failure replaces submit in isolated card · nested main |
| `/dashboard/new` · 2B | `apps/web/src/app/dashboard/new/page.tsx` | New workspace → Submit organization | `NewOrgCard → CreateOrgForm /api/orgs` | D + back/theme | – / – | Blur, raw dark color and bespoke easing · nested main |
| `/dashboard` · 1B | `apps/web/src/app/dashboard/page.tsx` | Workspace router → Open first org or onboarding | `DB + redirect · orgMemberships` | D | – / E | No workspace choice at entry |
| `/dashboard/settings/privacy` · 2B | `apps/web/src/app/dashboard/settings/privacy/page.tsx` | Legacy privacy → Forward to /settings/privacy | `redirect` | D | – / – | Extra hop through dashboard consent gate |

### Public, account and recovery

| Route · Wave | Source file | Purpose → main action | Data and imports | Shell and gate | L/E | Current problem or review risk |
|---|---|---|---|---|---|---|
| `/developers/api` · 1A | `apps/web/src/app/developers/api/page.tsx` | API docs → Explore OpenAPI | `Static + SwaggerViewer /openapi.yaml · @/components/developers/swagger-viewer` | Header · public | – / – | App header on public reference · nested main |
| `/explore/[repoId]` · 1A | `apps/web/src/app/explore/[repoId]/page.tsx` | Public issues → Claim issue | `DB + ClaimButton · repos, orgs, issues · @/components/explore/claim-button` | Breadcrumb · public active nonprivate repo, sign in to claim | – / – | Dashboard issues link crosses membership boundary |
| `/explore` · 1A | `apps/web/src/app/explore/page.tsx` | Discovery → Search public repositories | `listExploreRepos · @/lib/explore-repos` | Local search header · public | – / – | Separate search shell without public nav |
| `/invites/[token]` · 2B | `apps/web/src/app/invites/[token]/page.tsx` | Invitation → Accept invite | `DB + /api/invites/${encodeURIComponent(token)}/accept · orgInvites` | Back/theme · token + matching session email to accept | – / – | Custom grid and several mutually exclusive account states · nested main |
| `/legal/privacy` · 2B | `apps/web/src/app/legal/privacy/page.tsx` | Privacy policy → Review data handling | `Static` | Legal · public | – / – | Hand-built local navigation copied in terms · nested main |
| `/legal/terms` · 2B | `apps/web/src/app/legal/terms/page.tsx` | Service terms → Review obligations | `Static` | Legal · public | – / – | Repeated long document and footer structure · nested main |
| `/legal-consent` · 2B | `apps/web/src/app/legal-consent/page.tsx` | Legal checkpoint → Accept policies | `Client /api/users/me/consent` | Logo/theme · session | – / – | Hard redirect after submit, sign-in link can bounce signed-in users |
| `/network-denied` · 2B | `apps/web/src/app/network-denied/page.tsx` | IP denial → Read access instructions | `Static` | Standalone · public | – / – | No actionable recovery control |
| `/onboarding` · 2B | `apps/web/src/app/onboarding/page.tsx` | Self-service setup → Create or resume org | `DB + OnboardingWizard · orgMemberships · @/components/onboarding/self-serve/wizard` | Wizard · session | – / – | Separate step scheme from slug setup |
| `/` · 1A | `apps/web/src/app/page.tsx` | Explain governance → Join waitlist | `Static + WaitlistForm /api/waitlist` | Landing · guest | – / E | Wrong watch target, beam image and italic serif |
| `/pricing` · 1A | `apps/web/src/app/pricing/page.tsx` | Compare plans → Choose plan | `Static + ./pricing-view` | Marketing · public | – / – | Plan cards overlap landing pricing, broken architecture anchor · nested main |
| `/reject/[token]` · 2B | `apps/web/src/app/reject/[token]/page.tsx` | Decline plan → Submit reason | `DB + verifyMagicLinkToken + rejectRunAction · runs · @/lib/auth/magic-links` | Back/theme · signed reject token | – / – | Duplicated glass and token error shell · nested main |
| `/settings` · 2B | `apps/web/src/app/settings/page.tsx` | Account entry → Forward to profile | `redirect` | Personal | – / – | Additional hop without content |
| `/settings/privacy` · 2B | `apps/web/src/app/settings/privacy/page.tsx` | User data → Export or delete | `DB + PrivacySettings /api/user/privacy/export and /api/user/account · users · @/components/settings/privacy-settings` | Personal | – / – | Repeated account tabs and nested main |
| `/settings/profile` · 2B | `apps/web/src/app/settings/profile/page.tsx` | User identity → Save profile and preferences | `DB + ProfileForm /api/user/profile and /api/user/preferences · users · @/components/settings/profile-form` | Personal | – / – | Profile and notifications have separate save flows |
| `/settings/tokens` · 2B | `apps/web/src/app/settings/tokens/page.tsx` | Personal API access → Generate or revoke token | `listPersonalAccessTokens + TokenList · @/lib/pat, @/components/settings/token-list` | Personal | – / – | Repeated account tabs, similar org key dialogs |
| `/sign-in` · 1A | `apps/web/src/app/sign-in/page.tsx` | Authentication → Continue with GitHub | `Client signIn.social · @/lib/auth-client` | Back/theme · guest | – / – | Custom sign-in illustration and caret motion |
| `/status` · 1A | `apps/web/src/app/status/page.tsx` | Service health → Inspect services | `getMaintenanceMode + getServices · @/lib/maintenance, @/lib/service-status` | Standalone · public | – / – | Maintenance-derived status, external link conditional |
| `/too-many-requests` · 2B | `apps/web/src/app/too-many-requests/page.tsx` | Rate limit → Wait then retry | `Query retryAfter + TooManyRequestsView · @/components/rate-limit/too-many-requests-view` | Standalone · public | – / – | Zero parses as 60, verify support domain |
| `/track/[runId]` · 2B | `apps/web/src/app/track/[runId]/page.tsx` | Run tracking → Inspect progress | `DB + getUserOrgRole + RunReviewView · runs, runSnapshots, agentEventLogs, budgetCaps · @/lib/rbac, @/components/repos/run-review-view` | Standalone · session + member or initiator | – / – | Initiator-only summary differs from full member review · nested main |
| `/users/[username]` · 1A | `apps/web/src/app/users/[username]/page.tsx` | Contributor profile → Read activity | `getContributorProfileByUsername · @/lib/users/stats` | Marketing · public | – / – | Shared footer links to absent architecture section · nested main |

## 2. Special files and recovery coverage

52 special files. Error and missing-page surfaces belong to Wave 2B. Keep shared layout work coordinated across waves.

### layout.tsx 9

- `apps/web/src/app/admin/layout.tsx` — AdminHeader
- `apps/web/src/app/dashboard/[slug]/analytics/layout.tsx` — inline markup or pass-through
- `apps/web/src/app/dashboard/[slug]/layout.tsx` — OnboardingView, MobileNav, Header, Sidebar, Footer
- `apps/web/src/app/dashboard/[slug]/repos/[repoId]/chat/layout.tsx` — SessionSidebar
- `apps/web/src/app/dashboard/[slug]/repos/[repoId]/layout.tsx` — RepoSubnav
- `apps/web/src/app/dashboard/layout.tsx` — ReportIssueButton
- `apps/web/src/app/layout.tsx` — Provider, AnalyticsProvider, CommandMenu, CookieBanner
- `apps/web/src/app/onboarding/layout.tsx` — inline markup or pass-through
- `apps/web/src/app/settings/layout.tsx` — Header

### loading.tsx 18

- `apps/web/src/app/dashboard/[slug]/activity/loading.tsx` — Skeleton, ActivitySkeleton
- `apps/web/src/app/dashboard/[slug]/analytics/dora/loading.tsx` — AnalyticsLoading
- `apps/web/src/app/dashboard/[slug]/analytics/loading.tsx` — AnalyticsLoading
- `apps/web/src/app/dashboard/[slug]/analytics/quality/loading.tsx` — AnalyticsLoading
- `apps/web/src/app/dashboard/[slug]/analytics/roi/loading.tsx` — AnalyticsLoading
- `apps/web/src/app/dashboard/[slug]/loading.tsx` — OrgOverviewFrame, OverviewMetricsSkeleton
- `apps/web/src/app/dashboard/[slug]/settings/billing/loading.tsx` — BillingSettingsLoading, SettingsPanelSkeleton
- `apps/web/src/app/dashboard/[slug]/settings/budgets/loading.tsx` — BillingSettingsLoading, SettingsPanelSkeleton
- `apps/web/src/app/dashboard/[slug]/settings/costs/loading.tsx` — BillingSettingsLoading, SettingsPanelSkeleton
- `apps/web/src/app/dashboard/[slug]/settings/data/loading.tsx` — BillingSettingsLoading, SettingsPanelSkeleton
- `apps/web/src/app/dashboard/[slug]/settings/developer/api-keys/loading.tsx` — ApiKeysSettingsLoading
- `apps/web/src/app/dashboard/[slug]/settings/github/loading.tsx` — BillingSettingsLoading, SettingsPanelSkeleton
- `apps/web/src/app/dashboard/[slug]/settings/guardrails/loading.tsx` — BillingSettingsLoading, SettingsPanelSkeleton
- `apps/web/src/app/dashboard/[slug]/settings/keys/loading.tsx` — ApiKeysSettingsLoading
- `apps/web/src/app/dashboard/[slug]/settings/scim/loading.tsx` — SecuritySettingsLoading
- `apps/web/src/app/dashboard/[slug]/settings/security/loading.tsx` — SecuritySettingsLoading
- `apps/web/src/app/dashboard/[slug]/settings/security/rules/loading.tsx` — SecuritySettingsLoading
- `apps/web/src/app/dashboard/[slug]/settings/sso/loading.tsx` — SecuritySettingsLoading

### error.tsx 22

- `apps/web/src/app/admin/error.tsx` — AdminPageHeading, Alert, AlertDescription, Button
- `apps/web/src/app/dashboard/[slug]/analytics/error.tsx` — AnalyticsError
- `apps/web/src/app/dashboard/[slug]/repos/[repoId]/runs/[runId]/error.tsx` — Alert, CircleAlert, AlertDescription, Button
- `apps/web/src/app/dashboard/[slug]/settings/audit/error.tsx` — AuditSettingsRouteError
- `apps/web/src/app/dashboard/[slug]/settings/audit-logs/error.tsx` — AuditSettingsRouteError
- `apps/web/src/app/dashboard/[slug]/settings/audit-streaming/error.tsx` — AuditSettingsRouteError
- `apps/web/src/app/dashboard/[slug]/settings/billing/error.tsx` — BillingSettingsError
- `apps/web/src/app/dashboard/[slug]/settings/budgets/error.tsx` — BillingSettingsError
- `apps/web/src/app/dashboard/[slug]/settings/costs/error.tsx` — BillingSettingsError
- `apps/web/src/app/dashboard/[slug]/settings/data/error.tsx` — BillingSettingsError
- `apps/web/src/app/dashboard/[slug]/settings/developer/api-keys/error.tsx` — ApiKeysSettingsError
- `apps/web/src/app/dashboard/[slug]/settings/github/error.tsx` — BillingSettingsError
- `apps/web/src/app/dashboard/[slug]/settings/guardrails/error.tsx` — BillingSettingsError
- `apps/web/src/app/dashboard/[slug]/settings/keys/error.tsx` — ApiKeysSettingsError
- `apps/web/src/app/dashboard/[slug]/settings/scim/error.tsx` — SecuritySettingsError
- `apps/web/src/app/dashboard/[slug]/settings/security/error.tsx` — SecuritySettingsError
- `apps/web/src/app/dashboard/[slug]/settings/security/rules/error.tsx` — SecuritySettingsError
- `apps/web/src/app/dashboard/[slug]/settings/sso/error.tsx` — SecuritySettingsError
- `apps/web/src/app/dashboard/[slug]/settings/team/error.tsx` — Alert, AlertCircle, AlertDescription, Button
- `apps/web/src/app/dashboard/[slug]/settings/webhooks/error.tsx` — AuditSettingsRouteError
- `apps/web/src/app/dashboard/error.tsx` — ErrorState
- `apps/web/src/app/error.tsx` — ErrorState

### global-error.tsx 1

- `apps/web/src/app/global-error.tsx` — TriangleAlertIcon, Button, RefreshCw, Link, LayoutDashboard

### not-found.tsx 2

- `apps/web/src/app/dashboard/[slug]/not-found.tsx` — Building2Icon, Button, Link
- `apps/web/src/app/not-found.tsx` — SearchXIcon, Button, Link

### template.tsx 0

None. No dedicated remount template or parallel-slot fallback.

### default.tsx 0

None. No dedicated remount template or parallel-slot fallback.

Dashboard has a broad error fallback but no repository-wide error file. Run review has its own. Analytics shares boundaries across reports. Most public pages, token flows and personal settings depend on broader recovery. A layout failure needs a parent boundary. The global error fallback replaces root chrome. No template or default is required for ordinary nested routes. Personal settings nests main landmarks (app/layout.tsx:116 and app/settings/layout.tsx:27). The root title template can repeat the brand on already branded child titles, for example app/pricing/page.tsx:9 and app/users/[username]/page.tsx:20.

## 3. Link and content findings

1. **Missing repo index.** components/layout/sidebar.tsx:7,73 consumes components/layout/nav-config.ts:37–42. Repos resolves to /dashboard/[slug]/repos. components/repos/repo-danger-zone.tsx:73–74 pushes there after disconnect. The directory contains only connect and [repoId]. Add the planned 1B list and verify both entry points.
2. **Wrong action.** components/landing/hero.tsx:41–44 labels /developers/api “Watch the governance loop”. The actual section is components/landing/governance-loop.tsx:49 (#how-it-works).
3. **Split public chrome.** app/page.tsx:51,65 renders Nav and Footer. app/pricing/page.tsx:23,31 and app/users/[username]/page.tsx:44,69 render MarketingHeader and MarketingFooter.
4. **Generic social destinations.** components/landing/footer.tsx:28–29 points at https://github.com and https://twitter.com. The GitHub App entry in components/marketing/marketing-footer.tsx:38 also points at the GitHub homepage.
5. **Conflicting metadata.** app/layout.tsx:33–38,60–61,74–75 leads with “Autonomous AI Software Engineering Platform” and velocity. app/page.tsx:20–26,40–41 leads with “AI Agents Write Code. Your Team Writes the Rules.” Align defaults and social metadata with governance.

Additional findings

- components/marketing/marketing-footer.tsx:35 links to /#architecture. No matching landing ID exists. Lines 15–17 collapse three features onto one section. Check the sales domain at app/pricing/pricing-view.tsx:49 (devorbit.io) and support domain at components/rate-limit/too-many-requests-view.tsx:184 (devorbit.com) with the owner. Delivery unverified.
- lib/billing/plans.ts:53 flags placeholder Stripe price IDs. lib/analytics.ts:240 flags production tracking integration. lib/pr_negotiation.ts:37 mentions a placeholder vector in a comment. These are follow-ups outside visual scope. No literal TODO or coming-soon UI was identified. No live link or button sweep.
- app/dashboard/[slug]/settings/security/page.tsx:76–77 sends nonowners away while security/rules/page.tsx:77–78,188 passes maintainer management to a child route. Check navigation visibility without changing authorization.

## 4. Component inventory

Paths below are relative to apps/web/src. Each file appears once by primary use, including hooks, styles and type helpers. The UI group and other ui/ entries together list installed primitives. Route-local helpers are included alongside shared ones.


### Cards and KPIs

- `app/dashboard/new/` `new-org-card.tsx`
- `components/activity/` `activity-card.tsx`
- `components/admin/` `kpi-cards.tsx` `ops-metrics.tsx`
- `components/analytics/` `dora-kpis.tsx` `kpi-summary.tsx` `org-kpis.tsx` `quality-kpis.tsx` `roi-metric-cards.tsx` `roi-metrics-grid.tsx`
- `components/billing/` `pricing-card.tsx` `usage-card.tsx`
- `components/dashboard/` `org-overview-metrics.tsx`
- `components/guardrails/` `guardrail-card.tsx`
- `components/orgs/` `github-integration-card.tsx` `slack-integration-card.tsx`
- `components/repos/` `ai-review-summary.tsx`
- `components/security/` `stats-cards.tsx`
- `components/users/` `stats-grid.tsx`

### Charts

- `components/analytics/` `analytics-chart-style.ts` `approval-rate-chart-plot.tsx` `approval-rate-chart.tsx` `dora-chart-plots.tsx` `dora-charts.tsx` `macro-charts.tsx` `quality-chart-plot.tsx` `quality-charts.tsx` `review-volume-chart-plot.tsx` `review-volume-chart.tsx` `roi-runs-chart-plot.tsx` `roi-runs-chart.tsx` `roi-trend-chart-plot.tsx` `roi-trend-chart.tsx` `security-trend-chart-plot.tsx` `security-trend-chart.tsx`
- `components/settings/` `cost-series-chart-plot.tsx` `cost-series-chart.tsx`

### Chrome and navigation

- `app/dashboard/[slug]/analytics/` `analytics-header.tsx`
- `components/admin/` `admin-header.tsx`
- `components/dashboard/` `org-overview-frame.tsx`
- `components/landing/` `footer.tsx` `nav.tsx` `section-header.tsx`
- `components/layout/` `command-menu-content.tsx` `command-menu-data.ts` `command-menu.tsx` `footer.tsx` `header.tsx` `mobile-nav.tsx` `nav-config.ts` `sidebar.tsx`
- `components/marketing/` `marketing-footer.tsx` `marketing-header.tsx` `waitlist-form.tsx`
- `components/repos/` `repo-subnav.tsx` `session-sidebar.tsx`
- `components/settings/` `billing-settings-frame.tsx` `user-nav.tsx`

### Dialogs, drawers and overlays

- `components/audit-logs/` `metadata-dialog.tsx`
- `components/audit-streaming/` `create-destination-dialog.tsx`
- `components/code-viewer/` `provenance-popover.tsx`
- `components/feedback/` `feedback-modal.tsx` `report-issue-dialog.tsx`
- `components/guardrails/` `guardrail-dialog.tsx`
- `components/orgs/` `invite-member-dialog.tsx`
- `components/repos/` `repo-deactivate-dialog.tsx`
- `components/security/rules/` `rule-builder-dialog.tsx`
- `components/security/` `violation-detail-sheet.tsx`
- `components/settings/` `generate-api-key-dialog.tsx` `generate-token-dialog.tsx` `revoke-token-dialog.tsx`
- `components/ui/` `alert-dialog.tsx` `dialog.tsx` `popover.tsx` `sheet.tsx`
- `components/webhooks/` `create-webhook-dialog.tsx` `delivery-logs-sheet.tsx`

### Feature views and supporting logic

- `components/admin/` `admin-overview-view.tsx` `admin-page-heading.tsx` `org-search.tsx` `system-health-tab.tsx`
- `components/analytics/` `analytics-controls.tsx` `analytics-dashboard-view.tsx` `analytics-provider.tsx` `analytics-view.tsx` `dora-dashboard-view.tsx` `quality-dashboard-view.tsx` `token-tracker.tsx` `types.ts`
- `components/audit/` `audit-export-view.tsx` `export-controls.tsx`
- `components/chat/` `message-bubble.tsx`
- `components/code-viewer/` `interactive-viewer.tsx`
- `components/compliance/` `cookie-banner.tsx`
- `components/dashboard/` `org-overview-view.tsx`
- `components/developers/` `auth-guide.tsx` `swagger-viewer.tsx`
- `components/explore/` `claim-button.tsx`
- `components/features/` `feature-toggle-switch.tsx`
- `components/issues/` `generate-plan-button.tsx`
- `components/notifications/` `notification-bell.tsx` `notification-item.tsx`
- `components/repos/` `chat-markdown-renderer.tsx` `chat-markdown.module.css` `chat-markdown.tsx` `new-chat-button.tsx` `repo-ask-view.tsx` `repo-chat-view.tsx` `repo-connect-filters.ts` `repo-connect-github-icon.tsx` `repo-connect-installation-panel.tsx` `repo-connect-installation.ts` `repo-connect-permissions.tsx` `repo-connect-pipeline.tsx` `repo-connect-view.tsx` `repo-connect-workspace.tsx` `repo-danger-zone.tsx` `repo-issues-view.tsx` `repo-knowledge-base-view.tsx` `repo-overview-view.tsx` `run-review-activity.module.css` `run-review-activity.tsx` `run-review-helpers.ts` `run-review-interventions.tsx` `run-review-overview.tsx` `run-review-plan.tsx` `run-review-testing.tsx` `run-review-types.ts` `run-review-view.tsx` `use-repo-connect.ts` `use-run-review-actions.ts` `use-run-review-state.ts`
- `components/runs/` `context-snapshots.tsx`

### Feedback, states and skeletons

- `app/admin/overview/` `overview-skeleton.tsx`
- `app/dashboard/[slug]/analytics/` `analytics-loading.tsx`
- `app/dashboard/[slug]/repos/[repoId]/runs/[runId]/` `run-review-loading.tsx`
- `app/explore/` `explore-skeleton.tsx`
- `components/activity/` `activity-skeleton.tsx`
- `components/audit/` `settings-feedback.tsx`
- `components/errors/` `error-state.tsx`
- `components/rate-limit/` `too-many-requests-view.tsx`
- `components/repos/` `repo-connect-loading.tsx` `repo-connect-status-badge.tsx` `repo-status-badge.tsx`
- `components/runs/` `run-status-badge.tsx`
- `components/settings/` `billing-settings-error.tsx` `billing-settings-loading.tsx` `security-settings-error.tsx` `security-settings-loading.tsx` `table-skeleton.tsx`
- `components/team/` `role-badge.tsx`
- `components/ui/` `alert.tsx` `badge.tsx` `chart-loading.tsx` `empty-state.tsx` `skeleton.tsx` `spinner.tsx` `toast.tsx`

### Forms and settings

- `app/approve/[token]/` `approval-client.tsx`
- `app/reject/[token]/` `rejection-client.tsx`
- `components/audit/` `settings-screen.tsx`
- `components/guardrails/` `guardrails-management-view.tsx`
- `components/invites/` `invite-acceptance-view.tsx`
- `components/onboarding/` `onboarding-context.tsx` `onboarding-stepper.tsx` `onboarding-view.tsx` `step-activate-repo.tsx` `step-finish.tsx` `step-first-interaction.tsx` `step-org.tsx` `step-welcome.tsx`
- `components/onboarding/self-serve/` `step-github.tsx` `step-invite.tsx` `step-org.tsx` `step-plan.tsx` `wizard.tsx`
- `components/orgs/` `create-org-form.tsx` `install-github-app-button.tsx` `welcome-name-org-form.tsx`
- `components/repos/` `guardrails-config-view.tsx` `repo-ai-settings-view.tsx` `testing-config-view.tsx`
- `components/runs/` `start-run-wizard.tsx`
- `components/settings/` `api-key-form.ts` `api-key-format.ts` `api-key-secret-display.tsx` `api-keys-manager.tsx` `api-keys-settings-state.tsx` `budget-caps-manager.tsx` `budget-spend-progress.tsx` `byok-keys-manager.tsx` `danger-zone.tsx` `data-retention-panel.tsx` `model-config-picker.tsx` `notification-preferences.tsx` `privacy-settings.tsx` `profile-form.tsx` `scim-config.tsx` `sso-configuration.tsx` `use-api-keys.ts`

### Marketing, hero, sections and motion

- `app/pricing/` `pricing-comparison.tsx` `pricing-faq.tsx` `pricing-view.tsx`
- `components/landing/` `core-mechanics.tsx` `credibility-bar.tsx` `differentiation-v2.tsx` `faq-section.tsx` `final-cta-section.tsx` `governance-loop.tsx` `hero.tsx` `policy-showcase.tsx` `policy-terminal.tsx` `pricing-section.tsx` `problem-framing.tsx` `social-proof.tsx`
- `components/motion/` `action-swap.tsx` `infinite-grid-integration.tsx` `theme-toggle.tsx`

### Tables and lists

- `app/dashboard/[slug]/repos/[repoId]/secrets/` `secrets-table.tsx`
- `app/dashboard/[slug]/settings/costs/` `cost-breakdown.tsx`
- `app/dashboard/[slug]/settings/security/` `ip-allowlist-manager.tsx`
- `components/activity/` `activity-feed.tsx`
- `components/admin/` `admin-table.tsx` `recent-activity-feed.tsx`
- `components/analytics/` `org-leaderboards.tsx` `recent-incidents-table.tsx` `roi-failures-table.tsx` `underlying-data-table.tsx`
- `components/audit/` `preview-table.tsx` `settings-table.tsx`
- `components/audit-logs/` `audit-table.tsx`
- `components/audit-streaming/` `audit-streaming-table.tsx`
- `components/dependencies/` `vulnerability-table.tsx`
- `components/landing/` `waitlist-form.tsx`
- `components/orgs/` `members-table.tsx`
- `components/remediations/` `task-table.tsx`
- `components/repos/` `active-repos-table.tsx` `available-repos-table.tsx` `ci-failures-list.tsx` `runs-list-view.tsx`
- `components/runs/` `run-event-feed.tsx`
- `components/security/rules/` `custom-rules-table.tsx`
- `components/security/` `violation-table.tsx`
- `components/settings/` `budget-caps-list.tsx` `token-list.tsx`
- `components/team/` `pending-invites-list.tsx`
- `components/users/` `recent-activity-list.tsx`
- `components/webhooks/` `webhook-list.tsx`

### UI primitives

- `components/ui/` `avatar.tsx` `button.tsx` `card.tsx` `checkbox.tsx` `command.tsx` `data-table.tsx` `input.tsx` `label.tsx` `progress.tsx` `scroll-area.tsx` `select.tsx` `separator.tsx` `switch.tsx` `table.tsx` `tabs.tsx` `textarea.tsx` `tooltip.tsx`

### Overlap and reuse

- components/landing/nav.tsx and components/landing/footer.tsx use landing anchors and a serif wordmark. components/marketing/marketing-header.tsx and components/marketing/marketing-footer.tsx offer cross-page destinations and account navigation. components/layout/header.tsx and components/layout/footer.tsx serve workspace navigation. Keep components/admin/admin-header.tsx scoped to operators.
- components/layout/sidebar.tsx and components/layout/mobile-nav.tsx are responsive consumers of components/layout/nav-config.ts. Preserve the shared model. components/repos/repo-subnav.tsx adds repo tabs while app/dashboard/[slug]/analytics/analytics-header.tsx adds report navigation. app/settings/{profile,privacy,tokens}/page.tsx repeats account navigation.
- components/dashboard/org-overview-metrics.tsx summarizes workspace data. components/analytics/org-kpis.tsx and components/analytics/roi-metric-cards.tsx present report measures. components/security/stats-cards.tsx adds severity styling. Share number formatting and state presentation while retaining domain labels.
- components/ui/table.tsx provides markup, components/ui/data-table.tsx composes a higher-level table and components/audit/settings-table.tsx scopes it to settings. Compare app/dashboard/[slug]/repos/[repoId]/secrets/secrets-table.tsx and components/dependencies/vulnerability-table.tsx for finding actions and badge semantics. components/analytics/roi-trend-chart.tsx and components/settings/cost-series-chart.tsx each have separate plot modules. Keep expensive plots lazy.
- components/ui/dialog.tsx, components/ui/alert-dialog.tsx and components/ui/sheet.tsx distinguish ordinary dialogs, destructive confirmation and drawers. components/settings/generate-api-key-dialog.tsx and components/settings/generate-token-dialog.tsx handle different credential scopes. Preserve one-time secret handling.
- components/audit/settings-screen.tsx, components/settings/billing-settings-frame.tsx and the inline SSO/SCIM headers offer different back links and panel structure. Compare components/settings/billing-settings-loading.tsx, components/settings/security-settings-loading.tsx and components/audit/settings-feedback.tsx against components/ui/skeleton.tsx, components/ui/empty-state.tsx and components/errors/error-state.tsx.
- app/approve/[token]/approval-client.tsx and app/reject/[token]/rejection-client.tsx pair similar feedback with different actions and reason input. app/track/[runId]/page.tsx and app/dashboard/[slug]/repos/[repoId]/runs/[runId]/page.tsx both feed components/repos/run-review-view.tsx. Keep initiator-only redaction. components/repos/repo-ask-view.tsx and components/repos/repo-chat-view.tsx submit to the same chat endpoint with different history.
- components/landing/pricing-section.tsx previews plans. app/pricing/pricing-view.tsx maintains its own plan data plus pricing-comparison.tsx and pricing-faq.tsx. components/landing/faq-section.tsx is a separate home FAQ. components/onboarding/onboarding-view.tsx handles workspace onboarding while components/onboarding/self-serve/wizard.tsx supports initial creation.

### Color and decoration

Counts include source strings, CSS definitions, comments and email templates. Inspect context before treating a match as a component violation. Sorted by occurrences of a hash followed by 3, 4, 6 or 8 hexadecimal digits ending at a word boundary.

120 matches in 21 files including 20 under components/.

| File | Matches |
|---|---|
| `apps/web/src/lib/email.ts` | 29 |
| `apps/web/src/app/globals.css` | 24 |
| `apps/web/src/styles/swagger-theme.css` | 22 |
| `apps/web/src/components/analytics/security-trend-chart-plot.tsx` | 6 |
| `apps/web/src/app/invites/[token]/page.tsx` | 6 |
| `apps/web/src/components/onboarding/onboarding-view.tsx` | 4 |
| `apps/web/src/app/approve/[token]/page.tsx` | 4 |
| `apps/web/src/app/reject/[token]/page.tsx` | 4 |
| `apps/web/src/components/onboarding/self-serve/wizard.tsx` | 3 |
| `apps/web/src/app/dashboard/new/new-org-card.tsx` | 3 |
| `apps/web/src/app/dashboard/new/page.tsx` | 3 |
| `apps/web/src/app/dashboard/[slug]/welcome/page.tsx` | 2 |
| `apps/web/src/app/reject/[token]/rejection-client.tsx` | 2 |
| `apps/web/src/components/motion/infinite-grid-integration.tsx` | 1 |
| `apps/web/src/components/motion/theme-toggle.tsx` | 1 |
| `apps/web/src/components/onboarding/step-welcome.tsx` | 1 |
| `apps/web/src/components/onboarding/step-activate-repo.tsx` | 1 |
| `apps/web/src/components/onboarding/step-finish.tsx` | 1 |
| `apps/web/src/components/onboarding/step-first-interaction.tsx` | 1 |
| `apps/web/src/components/analytics/approval-rate-chart-plot.tsx` | 1 |
| `apps/web/src/app/approve/[token]/approval-client.tsx` | 1 |

components/landing/hero.tsx:26,58–61 uses an italic serif line and static hero-beams AVIF/JPG. app/globals.css:260–350 includes Ken Burns, sheen and shimmer rules. Check actual class use before retaining motion. app/approve/[token]/page.tsx:78–105 uses radial washes and blurred controls. app/dashboard/new/new-org-card.tsx:21–27 adds translucent surfaces, glow and custom shadows. components/motion/infinite-grid-integration.tsx:112,151,164 adds spotlight, glass and tracked uppercase. components/marketing/marketing-footer.tsx:106 and components/security/stats-cards.tsx:72 use tracked all-caps labels. Distinguish these from status badges such as components/dependencies/vulnerability-table.tsx:60–93.

- Serif italic — 9 matching TSX lines. Leaders components/landing/hero.tsx (1), components/landing/nav.tsx (1), components/landing/final-cta-section.tsx (1), components/landing/core-mechanics.tsx (1)
- Tracked uppercase — 23 matching TSX lines. Leaders components/dependencies/vulnerability-table.tsx (5), components/settings/notification-preferences.tsx (2), components/repos/repo-ask-view.tsx (2), components/onboarding/step-activate-repo.tsx (2)
- Glass — 33 matching TSX lines. Leaders components/onboarding/onboarding-view.tsx (3), app/invites/[token]/page.tsx (3), app/approve/[token]/page.tsx (3), app/reject/[token]/page.tsx (3)
- Gradient — 17 matching TSX lines. Leaders app/invites/[token]/page.tsx (3), app/dashboard/new/new-org-card.tsx (2), components/motion/infinite-grid-integration.tsx (1), components/motion/theme-toggle.tsx (1)

### Registry

apps/web/components.json uses base-nova, RSC, TSX, neutral, CSS variables, Lucide and @/components/ui. @beui maps to https://beui.dev/r/{name}.json and @coss to https://coss.com/ui/r/{name}.json. Configuration alone does not establish component provenance. Base UI imports include components/ui/input.tsx and components/ui/button.tsx. Installed ui/ files follow.

`alert-dialog.tsx`, `alert.tsx`, `avatar.tsx`, `badge.tsx`, `button.tsx`, `card.tsx`, `chart-loading.tsx`, `checkbox.tsx`, `command.tsx`, `data-table.tsx`, `dialog.tsx`, `empty-state.tsx`, `input.tsx`, `label.tsx`, `popover.tsx`, `progress.tsx`, `scroll-area.tsx`, `select.tsx`, `separator.tsx`, `sheet.tsx`, `skeleton.tsx`, `spinner.tsx`, `switch.tsx`, `table.tsx`, `tabs.tsx`, `textarea.tsx`, `toast.tsx`, `tooltip.tsx`

## 5. Technical baseline

Manifest ranges come from apps/web/package.json and root package.json. Resolutions come from bun.lock. Local versions are read directly from package metadata. Radix examples are transitive.


| Package | Manifest | Lock | Local |
|---|---|---|---|
| `next` | web ^16.3.0 | 16.3.1 | 16.3.1 |
| `react` | web ^19.2.8 | 19.2.8 | 19.2.8 |
| `react-dom` | web ^19.2.8 | 19.2.8 | 19.2.8 |
| `@types/react` | web ^19 | 19.2.18 | 19.2.18 |
| `tailwindcss` | web ^4.3.3 | 4.3.3 | 4.3.3 |
| `@tailwindcss/postcss` | web ^4.3.3 | 4.3.3 | 4.3.3 |
| `motion` | web ^13.1.0 | 13.1.1 | 13.1.1 |
| `framer-motion` | transitive | 13.1.1 | 13.1.1 |
| `lenis` | web ^1.3.26 | 1.3.26 | 1.3.26 |
| `lucide-react` | web ^1.31.0 | 1.33.0 | 1.33.0 |
| `@playwright/test` | root ^1.62.1 | 1.62.1 | 1.62.1 |
| `playwright` | transitive | 1.62.1 | 1.62.1 |
| `@base-ui/react` | web ^1.7.0 | 1.7.0 | 1.7.0 |
| `@radix-ui/react-dialog` | transitive | 1.1.23 | 1.1.23 |
| `@radix-ui/react-slot` | transitive | 1.3.3 | 1.3.3 |
| `recharts` | web ^3.10.1 | 3.10.1 | 3.10.1 |
| `next-themes` | web ^0.4.6 | 0.4.6 | 0.4.6 |
| `shadcn` | web ^4.17.0 | 4.19.0 | 4.19.0 |
| `cmdk` | web ^1.1.1 | 1.1.1 | 1.1.1 |
| `sonner` | web ^2.0.8 | 2.0.8 | 2.0.8 |
| `swagger-ui-react` | web ^5.32.14 | 5.32.14 | 5.32.14 |

**View Transitions.** apps/web/node_modules/next/dist/docs/01-app/02-guides/view-transitions.md:44–55 documents zero configuration in App Router. Next supplies React canary features and navigation triggers transitions. No separate canary install needed. @types/react places ViewTransition in canary.d.ts. Verify actual project types in the later authorized check. Browser support varies, including Safari differences and unanimated fallback. Respect reduced motion and preserve focus. No runtime validation here.

**Preview gaps.** apps/web/src/app/ui-preview and apps/web/scripts/ui-audit.ts are absent. Phase 3 needs isolated fixture views, mock client requests and a production 404. Cover loading, empty, error, success, populated, restricted and partial-data states. Exercise long names, large numbers, zero items and 200 rows. Check overflow, console, hydration, links, keyboard, focus, contrast, icon labels, motion and layout shifts at 375, 768, 1280 and 1440 pixels in both themes.

**Fonts.** app/layout.tsx:11–21 imports Geist, Geist_Mono and Instrument_Serif from next/font/google with Latin subsets. CSS variables are --font-geist-sans, --font-geist-mono and --font-instrument-serif. Serif loads normal and italic 400. app/globals.css:173–175,203,223,230 maps body and heading to sans, code to mono and serif to Instrument Serif with Georgia fallback. Body uses tabular numbers.

### Full apps/web/src/app/globals.css token table

Values preserve literal declarations, including inherited dark values and variable references. Utility aliases resolve in the active theme. Note --color-accent points at surface while --color-primary uses accent. Two timing families coexist.


| Token | Light | Dark |
|---|---|---|
| `--bg` | `#ffffff` | `#0f1217` |
| `--surface` | `#f6f7f9` | `#171b23` |
| `--border` | `#e3e6eb` | `#2a303c` |
| `--border-control` | `#868e9c` | `#697283` |
| `--text` | `#161a22` | `#e9ecf2` |
| `--text-muted` | `#586173` | `#9aa4b5` |
| `--accent` | `#3451d1` | `#8b9dff` |
| `--on-accent` | `#ffffff` | `#0f1217` |
| `--success` | `#0f7a55` | `#4cc38a` |
| `--warning` | `#8f5400` | `#e5a84b` |
| `--danger` | `#c22f45` | `#f2778a` |
| `--elevation` | `0 4px 16px rgb(15 18 23 / 14%)` | `0 6px 24px rgb(0 0 0 / 36%)` |
| `--spacing` | `0.25rem` | `0.25rem` |
| `--radius` | `6px` | `6px` |
| `--radius-control` | `var(--radius)` | `var(--radius)` |
| `--radius-panel` | `10px` | `10px` |
| `--radius-dialog` | `14px` | `14px` |
| `--duration-press` | `120ms` | `120ms` |
| `--duration-menu` | `160ms` | `160ms` |
| `--duration-dialog` | `220ms` | `220ms` |
| `--ease-enter` | `cubic-bezier(0.2, 0, 0, 1)` | `cubic-bezier(0.2, 0, 0, 1)` |
| `--ease-exit` | `cubic-bezier(0.4, 0, 1, 1)` | `cubic-bezier(0.4, 0, 1, 1)` |
| `--tracking-normal` | `-0.015em` | `-0.015em` |
| `--chart-1` | `oklch(0.6315 0.1974 263.2789)` | `oklch(0.6315 0.1974 263.2789)` |
| `--chart-2` | `oklch(0.8456 0.1904 160.301)` | `oklch(0.8456 0.1904 160.301)` |
| `--chart-3` | `oklch(0.828 0.0874 254.5171)` | `oklch(0.828 0.0874 254.5171)` |
| `--chart-4` | `oklch(0.8213 0.1581 75.4272)` | `oklch(0.8213 0.1581 75.4272)` |
| `--chart-5` | `oklch(0.7457 0.1488 296.34)` | `oklch(0.7457 0.1488 296.34)` |
| `--ink` | `oklch(0.1597 0.0053 290)` | `oklch(0.1597 0.0053 290)` |
| `--ink-raised` | `oklch(0.1407 0.0093 290)` | `oklch(0.1407 0.0093 290)` |
| `--ink-sunk` | `oklch(0.118 0.0044 292)` | `oklch(0.118 0.0044 292)` |
| `--signal-amber` | `var(--color-amber-400)` | `var(--color-amber-400)` |
| `--signal-emerald` | `var(--color-emerald-400)` | `var(--color-emerald-400)` |
| `--signal-red` | `var(--color-red-400)` | `var(--color-red-400)` |
| `--signal-indigo` | `var(--color-indigo-400)` | `var(--color-indigo-400)` |
| `--dur-fast` | `180ms` | `180ms` |
| `--dur-base` | `320ms` | `320ms` |
| `--dur-slow` | `700ms` | `700ms` |
| `--ease-out-cubic` | `cubic-bezier(0.16, 1, 0.3, 1)` | `cubic-bezier(0.16, 1, 0.3, 1)` |
| `--background` | `var(--bg)` | `var(--bg)` |
| `--foreground` | `var(--text)` | `var(--text)` |
| `--card` | `var(--surface)` | `var(--surface)` |
| `--card-foreground` | `var(--text)` | `var(--text)` |
| `--popover` | `var(--bg)` | `var(--bg)` |
| `--popover-foreground` | `var(--text)` | `var(--text)` |
| `--primary` | `var(--accent)` | `var(--accent)` |
| `--primary-foreground` | `var(--on-accent)` | `var(--on-accent)` |
| `--secondary` | `var(--surface)` | `var(--surface)` |
| `--secondary-foreground` | `var(--text)` | `var(--text)` |
| `--muted` | `var(--surface)` | `var(--surface)` |
| `--muted-foreground` | `var(--text-muted)` | `var(--text-muted)` |
| `--accent-foreground` | `var(--on-accent)` | `var(--on-accent)` |
| `--destructive` | `var(--danger)` | `var(--danger)` |
| `--destructive-foreground` | `var(--bg)` | `var(--bg)` |
| `--success-foreground` | `var(--bg)` | `var(--bg)` |
| `--warning-foreground` | `var(--bg)` | `var(--bg)` |
| `--info` | `var(--surface)` | `var(--surface)` |
| `--info-foreground` | `var(--text)` | `var(--text)` |
| `--input` | `var(--border-control)` | `var(--border-control)` |
| `--ring` | `var(--accent)` | `var(--accent)` |
| `--sidebar` | `var(--surface)` | `var(--surface)` |
| `--sidebar-foreground` | `var(--text)` | `var(--text)` |
| `--sidebar-primary` | `var(--accent)` | `var(--accent)` |
| `--sidebar-primary-foreground` | `var(--on-accent)` | `var(--on-accent)` |
| `--sidebar-accent` | `var(--bg)` | `var(--bg)` |
| `--sidebar-accent-foreground` | `var(--text)` | `var(--text)` |
| `--sidebar-border` | `var(--border)` | `var(--border)` |
| `--sidebar-ring` | `var(--accent)` | `var(--accent)` |
| `--color-bg` | `var(--bg)` | `var(--bg)` |
| `--color-surface` | `var(--surface)` | `var(--surface)` |
| `--color-border-control` | `var(--border-control)` | `var(--border-control)` |
| `--color-text` | `var(--text)` | `var(--text)` |
| `--color-text-muted` | `var(--text-muted)` | `var(--text-muted)` |
| `--color-on-accent` | `var(--on-accent)` | `var(--on-accent)` |
| `--color-danger` | `var(--danger)` | `var(--danger)` |
| `--color-background` | `var(--background)` | `var(--background)` |
| `--color-foreground` | `var(--foreground)` | `var(--foreground)` |
| `--color-card` | `var(--card)` | `var(--card)` |
| `--color-card-foreground` | `var(--card-foreground)` | `var(--card-foreground)` |
| `--color-popover` | `var(--popover)` | `var(--popover)` |
| `--color-popover-foreground` | `var(--popover-foreground)` | `var(--popover-foreground)` |
| `--color-primary` | `var(--primary)` | `var(--primary)` |
| `--color-primary-foreground` | `var(--primary-foreground)` | `var(--primary-foreground)` |
| `--color-secondary` | `var(--secondary)` | `var(--secondary)` |
| `--color-secondary-foreground` | `var(--secondary-foreground)` | `var(--secondary-foreground)` |
| `--color-muted` | `var(--muted)` | `var(--muted)` |
| `--color-muted-foreground` | `var(--muted-foreground)` | `var(--muted-foreground)` |
| `--color-accent` | `var(--surface)` | `var(--surface)` |
| `--color-accent-foreground` | `var(--text)` | `var(--text)` |
| `--color-destructive` | `var(--destructive)` | `var(--destructive)` |
| `--color-destructive-foreground` | `var(--destructive-foreground)` | `var(--destructive-foreground)` |
| `--color-border` | `var(--border)` | `var(--border)` |
| `--color-input` | `var(--input)` | `var(--input)` |
| `--color-ring` | `var(--ring)` | `var(--ring)` |
| `--color-chart-1` | `var(--chart-1)` | `var(--chart-1)` |
| `--color-chart-2` | `var(--chart-2)` | `var(--chart-2)` |
| `--color-chart-3` | `var(--chart-3)` | `var(--chart-3)` |
| `--color-chart-4` | `var(--chart-4)` | `var(--chart-4)` |
| `--color-chart-5` | `var(--chart-5)` | `var(--chart-5)` |
| `--color-sidebar` | `var(--sidebar)` | `var(--sidebar)` |
| `--color-sidebar-foreground` | `var(--sidebar-foreground)` | `var(--sidebar-foreground)` |
| `--color-sidebar-primary` | `var(--sidebar-primary)` | `var(--sidebar-primary)` |
| `--color-sidebar-primary-foreground` | `var(--sidebar-primary-foreground)` | `var(--sidebar-primary-foreground)` |
| `--color-sidebar-accent` | `var(--sidebar-accent)` | `var(--sidebar-accent)` |
| `--color-sidebar-accent-foreground` | `var(--sidebar-accent-foreground)` | `var(--sidebar-accent-foreground)` |
| `--color-sidebar-border` | `var(--sidebar-border)` | `var(--sidebar-border)` |
| `--color-sidebar-ring` | `var(--sidebar-ring)` | `var(--sidebar-ring)` |
| `--color-ink` | `var(--ink)` | `var(--ink)` |
| `--color-ink-raised` | `var(--ink-raised)` | `var(--ink-raised)` |
| `--color-ink-sunk` | `var(--ink-sunk)` | `var(--ink-sunk)` |
| `--color-signal-amber` | `var(--signal-amber)` | `var(--signal-amber)` |
| `--color-signal-emerald` | `var(--signal-emerald)` | `var(--signal-emerald)` |
| `--color-signal-red` | `var(--signal-red)` | `var(--signal-red)` |
| `--color-signal-indigo` | `var(--signal-indigo)` | `var(--signal-indigo)` |
| `--font-sans` | `var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif` | `var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif` |
| `--font-mono` | `var(--font-geist-mono), ui-monospace, monospace` | `var(--font-geist-mono), ui-monospace, monospace` |
| `--font-serif` | `var(--font-instrument-serif), Georgia, serif` | `var(--font-instrument-serif), Georgia, serif` |
| `--text-eyebrow` | `0.6875rem` | `0.6875rem` |
| `--text-caption` | `0.8125rem` | `0.8125rem` |
| `--text-body` | `0.9375rem` | `0.9375rem` |
| `--text-lede` | `1.0625rem` | `1.0625rem` |
| `--text-title` | `clamp(2.25rem, 4.6vw, 4rem)` | `clamp(2.25rem, 4.6vw, 4rem)` |
| `--text-ui` | `0.875rem` | `0.875rem` |
| `--text-display` | `2rem` | `2rem` |
| `--radius-sm` | `var(--radius-control)` | `var(--radius-control)` |
| `--radius-md` | `var(--radius-control)` | `var(--radius-control)` |
| `--radius-lg` | `var(--radius-control)` | `var(--radius-control)` |
| `--radius-xl` | `var(--radius-panel)` | `var(--radius-panel)` |
| `--radius-2xl` | `var(--radius-dialog)` | `var(--radius-dialog)` |
| `--shadow-floating` | `var(--elevation)` | `var(--elevation)` |
| `--default-transition-duration` | `var(--duration-press)` | `var(--duration-press)` |
| `--default-transition-timing-function` | `var(--ease-enter)` | `var(--ease-enter)` |
| `--tracking-tighter` | `calc(var(--tracking-normal) - 0.05em)` | `calc(var(--tracking-normal) - 0.05em)` |
| `--tracking-tight` | `calc(var(--tracking-normal) - 0.025em)` | `calc(var(--tracking-normal) - 0.025em)` |
| `--tracking-wide` | `calc(var(--tracking-normal) + 0.025em)` | `calc(var(--tracking-normal) + 0.025em)` |
| `--tracking-wider` | `calc(var(--tracking-normal) + 0.05em)` | `calc(var(--tracking-normal) + 0.05em)` |
| `--tracking-widest` | `calc(var(--tracking-normal) + 0.1em)` | `calc(var(--tracking-normal) + 0.1em)` |
| `--font-heading` | `var(--font-sans)` | `var(--font-sans)` |
| `--color-warning-foreground` | `var(--warning-foreground)` | `var(--warning-foreground)` |
| `--color-warning` | `var(--warning)` | `var(--warning)` |
| `--color-success-foreground` | `var(--success-foreground)` | `var(--success-foreground)` |
| `--color-success` | `var(--success)` | `var(--success)` |
| `--color-info-foreground` | `var(--info-foreground)` | `var(--info-foreground)` |
| `--color-info` | `var(--info)` | `var(--info)` |
| `--radius-3xl` | `calc(var(--radius) * 2.2)` | `calc(var(--radius) * 2.2)` |
| `--radius-4xl` | `calc(var(--radius) * 2.6)` | `calc(var(--radius) * 2.6)` |

### Test contracts to preserve

Static reading only. Check the named files again before changing markup. Entries below show representative assertions, including styling hooks.

| Tests | Contracts |
|---|---|
| apps/web/tests/landing-redesign.test.ts, landing-interactions.test.tsx, landing-page-seo.test.ts | DevOrbyx home accessible label, legal and status hrefs, waitlist-success inside status, Policy events table, polite event count. Reconcile metadata and hero expectations. |
| apps/web/tests/sign-in.test.ts and tests/e2e/auth-screens.spec.ts | One main, Welcome back H1, Back to site, Continue with GitHub, G shortcut, alert and github-auth-error described-by link. |
| tests/e2e/dashboard-shell.spec.ts and dashboard-overview.spec.ts | Main, Skip to main content link, focus on #workspace-content, overview-loading and overview-stats. |
| tests/e2e/runs.spec.ts | overview-activated-repos, Issues heading, start-run-button, start-run-wizard, run-title-input, wizard-next, issue-search-input, wizard-start, run-cost-estimate, Run Review H1, run-decision-form, live-activity-indicator with bg-emerald-500, run-pr-link and My claim heading. |
| apps/web/tests/run-review-ui.test.tsx and track-run.test.tsx | Run detail views tablist, selected tab and labelled panel IDs, Loading activity busy state, Loading run details status, Run details could not be loaded alert, testing-section, test output, Awaiting approval, Context Snapshots and restricted query exclusions. |
| tests/e2e/repo-chat.spec.ts and repo-connect.spec.ts | Chat history complementary landmark, Start a conversation heading, repo-connect-container, active-repo-row-${repoId}, Disconnect billing-org/sample-repo button. |
| tests/e2e/explore.spec.ts and onboarding.spec.ts | explore-grid links, Next page link, step-org-name-input, Create an organization for GitHub heading and installation authority alert. |
| tests/e2e/team-invites.spec.ts and billing.spec.ts | Invite Member button, dialog, Email address label, Billing & Subscription heading, Upgrade to Pro. |
| tests/e2e/remaining-settings.spec.ts | Single main and workspace H1, Breadcrumb navigation, Billing Org link, Delete all organization data? alertdialog, Create Custom Guardrail dialog and Enforcement Severity group. |
| tests/e2e/admin.spec.ts and status.spec.ts | Admin navigation landmark, one H1, System Status heading and Services region. |
| apps/web/tests/users-profile.test.tsx and ui-primitives.test.tsx | Issues solved, PRs merged, AI-assisted PRs merged, Runs triggered, no score. Time range select, Run tablist, aria-labelledby and keyboard focus. |

### Release context

docs/agent/STATE.md records 23 merged Phase 5 PRs #90–112 through 2b4f01b63517586436bba9883a23e1ddf9a0cf3a, including #98 marketing navigation. P2-16 screenshot QA was deferred. #118 addressed template creation and docs fallback. Webhook resend/test remains deferred. The pre-release code checkpoint a718a176607408641a0b90ee8b6496c05fa286c6 differs from the fetched documentation tip. Manual release evidence still includes live Postgres/Redis, three-browser checks, strict RLS role/bootstrap verification, migration rollout, staging email, provider credentials, deployment protection and isolated previews. No prior green result certifies these visuals.

### Skill provenance

Shallow clones of anthropics/skills at 719bc4d770751e89b8937629f83a2f87bcdef070 supplied skills/frontend-design and skills/webapp-testing. vercel-labs/agent-skills at 18e8440f8e9eebe072fe1617bf19af957e942a97 supplied skills/web-design-guidelines, skills/react-best-practices and skills/react-view-transitions. All five directory names and Git tree hashes matched at import. Four trees still match upstream exactly. React skill frontmatter uses vercel-react-best-practices and vercel-react-view-transitions. Existing review-pr, ui-quality and verify-light remain. No downloaded script ran.

For repository safety, we removed `webapp-testing/scripts/with_server.py`, which passed server commands to a shell, and cleaned the execution guidance in `webapp-testing/SKILL.md`. These are the only differences from the upstream webapp-testing tree `5ffb7dc66b9fd4c25c3e400a4c00da99a349b714`. The local tree hash therefore differs.
