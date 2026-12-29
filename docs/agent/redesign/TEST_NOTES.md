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
