# Redesign test notes

## P3-01 · Foundation

Source review only. The owner will run tests later. Paths below are relative to `apps/web/tests/`.

### Root metadata

Only the root metadata assertions in `landing-page-seo.test.ts` changed. They now require the exact default title, child template and description, with matching OpenGraph and Twitter titles and descriptions.

- Title — “DevOrbyx — AI Agents Write Code. Your Team Writes the Rules.”
- Description — “Control who can dispatch autonomous AI coding agents, what code they can touch and what they can spend.”
- The title matches the home page. The root template remains `%s | DevOrbyx` for child segments. Keep the single main landmark, robots, keywords under test, share card shape and `/images/hero-beams.jpg` social asset.
- Check rendered titles when migrating child pages. Pricing, profile, Developers and several workspace routes already include DevOrbyx in their own titles and can repeat the brand under the template. Claim tracking still uses DevOrbit. The root test checks exported metadata only.

### Fonts, tokens and controls

- The unused `Instrument_Serif` mock in `landing-page-seo.test.ts` remains outside the root assertions. The app loads only Geist Sans and Mono. The temporary `font-serif` alias and paired italic override keep nine landing files in Sans until their markup changes. Under `src/components/landing/` these are `hero.tsx`, `nav.tsx`, `footer.tsx`, `core-mechanics.tsx`, `faq-section.tsx`, `final-cta-section.tsx`, `governance-loop.tsx`, `policy-showcase.tsx` and `social-proof.tsx`.
- `landing-rhythm.test.ts` still checks the eyebrow and lede scale names. They alias meta and body. Keep the existing base hex pairs for `admin-contrast.test.ts`, `chat-contrast.test.ts`, `repo-connect-contrast.test.ts` and `run-review-contrast.test.ts`. `ui-contrast.test.ts` checks neutral accent utilities and primary foreground separately. Its button edge checks need attention when primitives migrate to hairlines. Verify essential control cues separately from decorative dividers.
- `marketing-chrome.test.tsx` expects two “Switch to dark mode” buttons for a guest. `repo-connect-ui.test.ts` expects `theme-toggle-button`. The toggle keeps its labels and forwards button attributes. Check theme persistence, keyboard focus and stable icon placement in both themes. Inspect the static background on `/invites/[token]` and `/dashboard/new` when their surrounding overlays are migrated.

### Deferred to P3-02

Leave Watch and artwork assertions in place until the hero changes. Update `hero-backdrop.test.ts`, `landing-redesign.test.ts` and the home section of `landing-page-seo.test.ts` together. Check Watch → `#how-it-works`, Developers → `/developers/api`, the Run Track in place of the on-page beam, and separate social preview coverage. Preserve the H1, visible content, focus and reduced motion. Revisit the navigation, footer and motion expectations in `marketing-chrome.test.tsx` and configured documentation destinations in `docs-cross-linking.test.ts` when unifying public chrome.

## P3-02 · Primitives and shells

### Reconciled assertions

| Test                         | Contract covered                                                                                                                                                                                                                                                                                    |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `landing-redesign.test.ts`   | Watch links to the existing `#how-it-works` section. Public navigation keeps its home label, mobile menu label and stable destinations, including Explore. Footer coverage requires the legal and status links and excludes the retired social and architecture links.                              |
| `landing-page-seo.test.ts`   | The hero assertion follows the new Watch destination. Root and home metadata, crawl rules, sitemap, pricing and the branded share image still have their original assertions.                                                                                                                       |
| `hero-backdrop.test.ts`      | Watch follows the on-page anchor. The sticky header stays visible and has a keyboard focus ring without scroll-hide transforms. The AVIF and JPEG, their reserved space and the hero motion checks still apply.                                                                                     |
| `marketing-chrome.test.tsx`  | Main and mobile navigation share the same destinations and account copy. Pending and authenticated states, focus, panel dismissal, link semantics and documentation targets remain covered. Footer checks include the current labels, legal links and retirement of the old links and status pulse. |
| `docs-cross-linking.test.ts` | Public navigation links Developers to the first-party API reference. Dashboard and both public footers and the landing CTA still link to the configured documentation URL.                                                                                                                          |

`/#how-it-works` is the cross-page destination for public visitors and `#how-it-works` is the home hero destination. The authenticated root redirect in `proxy.ts` still sends signed-in users to `/dashboard`. Wave 1A owns replacing the on-page beam and updating its assertions. The OG and Twitter share image tests are independent of that artwork. Update exact SEO copy alongside the metadata source when the owning wave changes it.

### Existing contracts for follow-up verification

- `mobile-nav-ui.test.ts`, `command-menu.test.ts`, `command-menu-interactions.test.tsx`, `notification-ui.test.ts`, `onboarding.test.ts` and `tests/e2e/dashboard-shell.spec.ts` exercise the shared routes, desktop and mobile IDs, navigation state, skip-target focus, the responsive breakpoint, shortcut handling, dialog focus and notification controls. The palette now also selects a repository for Ask. Verify selection against the current workspace and keyboard focus on close.
- Settings and loading contracts in `remaining-settings-states.test.ts`, `billing-settings-states.test.ts`, `loading-skeletons.test.ts`, `repo-connect-ui.test.ts` and `tests/e2e/remaining-settings.spec.ts` still cover landmarks, headings, field labels or skeleton slots. Grouped settings navigation is ready for the settings screens to adopt.
- `run-review-ui.test.tsx`, `run-review-contrast.test.ts`, `tests/e2e/runs.spec.ts` and the claim tracking tests cover the existing review and redacted claim surfaces. Wave 2 owns screen adoption of RunTrack. Wave 1B owns the overview approvals section, anchor and badge count. Preserve the existing `bg-emerald-500` hook, role and label assertions while adopting those components.
- Runtime checks remain open for light and dark layouts at 375, 768, 1280 and 1440px, zoom, local diff overflow, keyboard and focus return, contrast, async states, and all four simulation paths with and without reduced motion. This task used source review, ESLint, type-check and Git checks.

### R2 review corrections

| Test                     | Updated assertion                                                                                                                                                                                                                                                                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hero-backdrop.test.ts`  | The sticky header itself has no transform transition. The CTA may use a press scale only under `motion-safe:`. Coverage still rejects navigation translation, shimmer and initial hidden opacity.                                                                                                                                                 |
| `ui-primitives.test.tsx` | Select, Input and Textarea require the explicit `border-border-control` utility. Keyboard, field labels, error descriptions, focus rings and slots keep their existing assertions.                                                                                                                                                                |
| `status-page.test.ts`    | Subscribe uses the monochrome `bg-text text-bg` pairing, and service statuses use their v2 semantic tints. Link destination, focus, reduced motion and contrast thresholds keep their existing assertions.                                                                                                                                        |
| `ui-contrast.test.ts`    | Buttons and badges require the v2 foreground, fill and border utilities. The checks measure semantic tints and translucent action states over their actual surfaces at 4.5:1 or higher for text. Focus rings, field edges and solid-action boundaries retain the 3:1 threshold. The exact hairline utility is asserted as a decorative separator. |

Resolved in #138. The desktop and mobile Approvals links use `workspaceApprovalsHref` to open the workspace overview at `#approvals`, and Overview remains the only current item. The live sidebar approval count still needs wiring.

### Default Button follow-up

- `explore.test.tsx` requires `bg-text` and `text-bg` on the Search submit button itself.
- `org-overview-ui.test.tsx` requires the same tokens on the empty workspace’s Connect a repository action, which renders a link through the default Button. The href, focus and sole-action assertions still apply.
- The two remaining matches from `rg -n 'bg-primary|text-primary-foreground' apps/web/tests/` are in `usage-card-ui.test.ts`. Both cover the accent fill of the billing progress indicator.

## Wave 1 · PRs #133–#137

Unit test paths are relative to `apps/web/tests/`. E2E paths are relative to the repository root.

| PR       | Test                                   | Updated coverage                                                                                                                                                 |
| -------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #133     | `hero-backdrop.test.ts`                | The four scenarios and seven stages of the synthetic Run Track replace the on-page beam assertions.                                                              |
| #133     | `landing-page-seo.test.ts`             | Removes the unused Instrument Serif mock and asserts the absolute pricing title. Social preview coverage still checks the share image.                           |
| #133     | `pricing-page.test.tsx`                | Checks native billing radios, the checked state, focus indicator and live price announcement.                                                                    |
| #134     | `org-overview-ui.test.tsx`             | Checks that confirmed policy stops display their status and link to the corresponding runs.                                                                      |
| #134     | `tests/e2e/dashboard-overview.spec.ts` | Checks keyboard selection in the approvals queue and focus on review, run, cost and recent activity links.                                                       |
| #134     | `repo-connect-ui.test.ts`              | Checks the semantic success tint and text tokens on the Ready badge.                                                                                             |
| #135     | `status-page.test.ts`                  | Expects the unbranded child title for composition with the root metadata template.                                                                               |
| #136     | `tests/e2e/runs.spec.ts`               | Scopes status checks to the review status and live events and snapshots to their panels.                                                                         |
| #136     | `run-review-ui.test.tsx`               | Checks verdict tokens, immediate removal of approval controls on a live transition, and recovery after a failed or stale regenerated plan refresh.               |
| #137     | `tests/e2e/runs.spec.ts`               | Scopes issue badges to their row.                                                                                                                                |
| #137     | `dependencies.test.ts`                 | Expects the dependency page title before the root brand template is applied.                                                                                     |
| Existing | `analytics-ui.test.ts`                 | The merged Wave 1 diff leaves this test unchanged. Rerun its metric parsing, aggregation and rendering contracts alongside the new repository analytics fixture. |

### Runtime checks for Phase 5

Run `bun apps/web/scripts/ui-audit.ts --wave 1 --out run_artifacts/ui-audit-wave1` in the reviewer environment. It selects 25 screens and 136 state/role variants. Check light and dark layouts at 375, 768, 1280 and 1440px, including zoom, long names, large values, local overflow, hydration, and layout stability as fonts and data arrive. Exercise loading, empty, error, populated, success and restricted states where registered. Verify keyboard order, skip links, focus visibility and return, labels, touch targets and rendered contrast. Inspect both motion modes, playback controls, spend limits and every Run Track stop.

Verify desktop and mobile Approvals navigation and direct visits to the hash with and without queued approvals. Check sidebar and post-disconnect navigation to the repository inventory, and the production preview 404. Preview reads are synthetic. Live authentication, role enforcement, GitHub operations, writes, status and Swagger data, live run events and analytics responses require product verification. Runtime, browser and test checks remain pending for this integration.

## Wave 2 · PRs #145–#148

Unit test paths are relative to `apps/web/tests/`. E2E paths are relative to the repository root. Each row records the assertions changed by that PR.

### #145 · Workspace activity, analytics and security

| Test                                 | Updated coverage                                                                                                                                                                                                                                                               |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `activity-ui.test.ts`                | Uses a fixed record and checks its UTC `<time>` label and ISO datetime. Checks the danger tint for changes requested. Renders interactions through `ActivityView` and checks one “AI activity feed” heading with no nested main. The loading test checks its rendered heading. |
| `dora-ui.test.ts`                    | Expects the child title “DORA Metrics \| acme-corp” before the root brand template.                                                                                                                                                                                            |
| `org-analytics-dashboard-ui.test.ts` | Expects “Analytics \| acme” before the root brand template.                                                                                                                                                                                                                    |
| `quality-ui.test.ts`                 | Expects “Code Quality \| acme-corp” before the root brand template.                                                                                                                                                                                                            |
| `security-dashboard-autofix.test.ts` | A maintainer can start remediation when no task exists. A viewer can see violation evidence and the GitHub PR link without the Fix with AI button. Existing generating and completed states use explicit read-only props.                                                      |
| `security-dashboard-ui.test.ts`      | Expects “Security Insights \| acme-corp”, the display name “Acme Corp”, and “No guardrail violations recorded” for zero violations. Passes explicit read-only props into security table and detail rendering.                                                                  |

### #146 · Onboarding, personal settings and auth

| Test                          | Updated coverage                                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `pat-ui.test.ts`              | Expects the child title “Personal Access Tokens” and checks that the specific expired row carries `bg-surface` with an Expired badge. |
| `privacy-settings-ui.test.ts` | Expects the exact child title “Data & Privacy \| GDPR Data Portability & Account Deletion”.                                           |
| `user-preferences-ui.test.ts` | Expects the exact child title “User Settings \| Profile & Preferences”.                                                               |

### #147 · Workspace settings

| Test                                   | Updated coverage                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api-keys-manager.test.tsx`            | Renders the loaded Developer API Keys page as a maintainer and Provider keys page as an owner with mocked session, query and router. Checks one correctly named heading and no nested main in loaded, loading and error states.                                                                                                                                                        |
| `audit-logs-ui.test.ts`                | Expects “Audit Logs \| acme-corp” before the root brand template.                                                                                                                                                                                                                                                                                                                      |
| `audit-streaming-ui.test.ts`           | Checks success and warning semantic tints on destination statuses.                                                                                                                                                                                                                                                                                                                     |
| `billing-ui.test.ts`                   | Expects “Billing \| acme-corp” before the root brand template.                                                                                                                                                                                                                                                                                                                         |
| `costs-settings-ui.test.ts`            | Expects the spend meter label “Spend for repo · acme/project · Per repo / monthly”.                                                                                                                                                                                                                                                                                                    |
| `custom-rules.test.ts`                 | Expects “Custom Policy Engine & Rules \| acme-corp” and the sentence-case labels “Total rules” and “Active enforcement”.                                                                                                                                                                                                                                                               |
| `github-onboarding-ui.test.ts`         | Expects “GitHub App Integration \| ${testOrgSlug}” before the root brand template.                                                                                                                                                                                                                                                                                                     |
| `guardrails-ui.test.ts`                | Expects “Custom Guardrails \| acme-corp” and the warning tint and text tokens.                                                                                                                                                                                                                                                                                                         |
| `org-settings-ui.test.ts`              | Expects “Settings & Members \| acme-corp”. Checks the streaming fallback, single heading, inherited main, empty members, invite action and GitHub/Slack sections for owners and maintainers. GitHub, guardrails, audit logs, custom rules, webhooks and data shortcuts appear for both roles. Audit export, network access, SCIM and audit streaming shortcuts appear only for owners. |
| `scim-ui.test.ts`                      | Expects “SCIM 2.0 Directory Sync \| acme-corp” before the root brand template.                                                                                                                                                                                                                                                                                                         |
| `sso-settings-ui.test.ts`              | Expects “Single Sign-On \| acme-corp” before the root brand template.                                                                                                                                                                                                                                                                                                                  |
| `team-settings-ui.test.ts`             | Expects “Team & Members \| acme-corp” before the root brand template.                                                                                                                                                                                                                                                                                                                  |
| `webhooks-ui.test.ts`                  | Checks semantic success and danger tints in delivery logs.                                                                                                                                                                                                                                                                                                                             |
| `tests/e2e/remaining-settings.spec.ts` | Checks keyboard focus on the organization link for a solid, 2px, nontransparent outline.                                                                                                                                                                                                                                                                                               |

### #148 · Loading and recovery boundaries

| Test                                | Updated coverage                                                                                                                                                                                                                                                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `activity-ui.test.ts`               | Checks a single screen-reader “Loading activity” status, static skeletons and absence of shimmer. The client interaction reads the status text.                                                                                                                                                                     |
| `analytics-ui.test.ts`              | Checks reserved static chart space without shimmer across analytics sections and the “Try again” recovery button.                                                                                                                                                                                                   |
| `api-keys-manager.test.tsx`         | Checks static key skeletons and “Try again”. Developer API Keys loads with its page title and recovers under “Organization API keys”. Provider keys uses the same title in both states.                                                                                                                             |
| `audit-export-ui.test.tsx`          | Checks the “Audit export” error heading and “Try again” button.                                                                                                                                                                                                                                                     |
| `audit-logs-ui.test.ts`             | Checks the “Audit logs” error heading and “Try again” button.                                                                                                                                                                                                                                                       |
| `billing-settings-states.test.ts`   | Retains one heading under the inherited main and checks static loading slots with a status, a recovery alert, “Try again” and a focus ring. Billing loading uses “Billing & Subscription” and errors use “Billing & subscription”. Budget caps and LLM spend keep their titles.                                     |
| `error-handling.test.ts`            | Requires safe recovery copy and checks that exception messages, digests and “Error ID” stay out of recovery markup.                                                                                                                                                                                                 |
| `global-error.test.ts`              | Checks standalone English document markup with one main, “DevOrbyx could not load”, safe copy, a native button and a dashboard link. The button reloads the document once even when reset and retry callbacks are supplied. Checks that exception text, digest and the Sentry event ID stay out of the rendered UI. |
| `loading-skeletons.test.ts`         | Checks one activity announcement, six static ledger rows with 36 slots by default and two rows with 12 slots when requested. The activity shell reserves its header, filter grid and loaded width. The table skeleton has a single labeled status and hides its static placeholders from assistive technology.      |
| `remaining-settings-states.test.ts` | Checks separate loading and error headings for Data & Retention, GitHub App Integration and Custom AI Guardrails. Recovery headings are “Data & retention”, “GitHub App integration” and “AI guardrails”. Checks inherited main, static skeletons and status, a recovery alert, “Try again” and a focus ring.       |
| `run-review-ui.test.tsx`            | Checks the “Loading run details” status text and seven static skeleton circles in the hidden placeholders. Recovery renders “Run review” and “The run details could not be loaded.”                                                                                                                                 |
| `security-dashboard-ui.test.ts`     | Checks static skeletons and “Try again” for IP allowlisting, custom policy rules, SSO and SCIM. Error headings are “IP allowlisting”, “Custom policy rules”, “Single sign-on” and “SCIM directory sync”. Loading headings retain their page wording.                                                                |
| `team-settings-ui.test.ts`          | Checks “Try again”, two table skeletons and distinct screen-reader statuses for active members and pending invitations. Skeleton animation is disabled.                                                                                                                                                             |

### Runtime checks for Phase 5

Run `bun apps/web/scripts/ui-audit.ts --wave 2 --out /tmp/ui-audit-w2` in the reviewer environment. It selects 44 screens and 213 state/role variants. Review the design checklist across both themes and all four widths, including zoom, long names, large values, empty states, keyboard order, focus return, touch targets, contrast and motion. The audit’s reduced-motion captures cover the static states. Exercise normal motion and interactive recovery separately.

Use targeted product-route checks for #148. Trigger the root `global-error.tsx` and confirm the standalone document and full reload. Exercise root and workspace not-found navigation, nested route errors and their reset behavior, and actual route loading at dashboard, repository, settings, token and admin boundaries touched by #148. Check that loading reserves the final layout and announces progress once, and that recovery keeps exception details out of the UI. The gallery provides synthetic loading and error scenarios.

The gallery includes network denied, the rate-limit countdown and ready-to-retry states, invite account and token states, approve/reject expiry and the initiator-only claim. Target the actual rate-limit route with a zero-second retry and verify hydration, then check token and access enforcement on product routes. Verify the production preview 404 and write isolation in the reviewer environment.

### Wave 2 QA follow-up

| Test                                | Updated coverage                                                                                                                                                       |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `approval-landing.test.ts`          | A successful or already-processed approval with only a run ID links to `/dashboard`. An already-processed approval with a trusted run URL links to the review.         |
| `too-many-requests-ui.test.ts`      | The route renders Try Again Now and omits the progress bar for `retryAfter=0`.                                                                                         |
| `tests/e2e/public-recovery.spec.ts` | Checks the final 404 and decision page titles. Checks the rejection actions and focus clearance at 375, 768, 1280 and 1440px and attaches a screenshot at 768px in CI. |

### v2.1.0 release checks

| Test                         | Updated coverage                                                                                                                                                                          |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `org-creation-ui.test.ts`    | Requires “Acme Corp” as the workspace overview's H1 and checks the empty recent-runs message. The metadata assertion still checks the workspace slug.                                     |
| `rate-limit-task150.test.ts` | Supplies an allowed network policy for plan generation and run creation. Both tests still use the real proxy and require ten accepted requests followed by a 429 with rate-limit headers. |
