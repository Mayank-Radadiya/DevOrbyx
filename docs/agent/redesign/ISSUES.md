# Phase 5 visual QA · Foundation and Wave 1

Reviewed `origin/v2.1.0` at `9d3370c`. The fixture matrix uses Chromium at 375, 768, 1280 and 1440px, 900px high, in light and dark with reduced motion. Public and workspace data are synthetic. Browser requests were restricted to loopback and fixture responses. The audit checks rendered DOM and route registrations, including registered fragment destinations.

The initial pass recorded 23 findings across 9 P1 and 14 P2 issues.

## Initial audit results

| Wave           | Screens | State/role variants | Viewports × themes |    Captures | Failed cases | Overflow | Console errors | Hydration warnings | Page errors | Broken links | Unverified link occurrences |
| -------------- | ------: | ------------------: | ------------------ | ----------: | -----------: | -------: | -------------: | -----------------: | ----------: | -----------: | --------------------------: |
| 0 · Foundation |       6 |                  22 | 4 × 2              |     176/176 |            8 |        0 |             32 |                 16 |           0 |            0 |                         672 |
| 1              |      25 |                 136 | 4 × 2              | 1,088/1,088 |          328 |        0 |            705 |                296 |          56 |            0 |                      15,176 |
| Total          |      31 |                 158 | 4 × 2              | 1,264/1,264 |          336 |        0 |            737 |                312 |          56 |            0 |                      15,848 |

Both runs wrote a PNG for every case and exited 1 because of the logged errors. Hydration warnings also count toward console errors. All 56 page errors were hydration failures. The audit retains console messages from fragment destinations, so a public fixture can inherit the landing walkthrough warning when the script opens the landing fixture to check `/#how-it-works`. Review findings below group repeated browser events by cause. The route checker left service-backed destinations unverified. It matched those routes against the filesystem and checked the fragments for registered destinations.

Visually inspected representative captures of every screen at 375 and 1440px in both themes, intermediate-width captures for key screens and failure groups, and screenshots of targeted behavior. Reviewed every failure record in the audit reports. The linked PNGs retain only the issue evidence.

### Browser follow-up

| Check                           | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Preview lifecycle and workspace | Strict Mode installed the four document handlers, removed them on cleanup, then installed one set on remount. The owner fixture rendered Orchard Lab. In a same-document App Router visit from Pricing and Back, `window.fetch` returned to its original identity, the four handlers were removed, a loopback probe used the normal fetch, and the dispatched link and form events were no longer intercepted.                                                                                          |
| Command menu and keyboard       | ⌘K opened the palette and searching Orchard returned the workspace and the seeded repository. Escape returned focus to the trigger and its ring was visible after the dialog closed. The sampled skip links, proposal and Run Track navigation, and mobile disclosure had visible focus. Swagger loses focus on dismissal in W1-014.                                                                                                                                                                    |
| Approvals                       | Enter on the mobile and desktop links landed on `#approvals`, 96px below the viewport top. The empty overview also rendered the fragment target. These fixture pages use an isolated shell and synthetic counts.                                                                                                                                                                                                                                                                                        |
| Chat at 375px                   | Enter expanded Chats and Space collapsed it in both themes. The disclosure had a 44px target, and all three seeded rows appeared when expanded. New chat showed its retry error when the preview blocked the synthetic write. The saved-chat selection gap is W1-017.                                                                                                                                                                                                                                   |
| Swagger                         | The gallery and real `/developers/api` route each had one `main`, zero nested `main` elements and one H1 at 375 and 1440px. Both dark authorization headings measured 13.31:1 against their modal background. W1-014, W1-015 and W1-019 cover the keyboard, name and embedded text findings.                                                                                                                                                                                                            |
| Contrast and focus              | Scanned 14,048 text candidates on 80 samples across Landing, Pricing, Sign in, Workspace Shell, Overview, Repositories, Run Review, Code, Settings and Analytics. The measurable samples on those screens showed no text below 4.5:1 or sampled field edge below 3:1. The separate Swagger probe measured the dark description heading at 1.55:1. The contrast sampler skips compositing it cannot model, including image, gradient and translucent ancestor cases.                                     |
| Motion, theme and layout        | The normal Run Track paused, held its step, and resumed to PR Created. All four scenarios reached the expected stop in both motion modes. Reduced motion presented the final step immediately and kept manual inspection and the $10.00 refused amount usable. The theme selection survived reload. The sampled 720 CSS-pixel layout at 2× device scale produced no document overflow. Maximum sampled non-input layout-shift score was 0.024. The 16 settled chart recaptures recorded 0 layout shift. |
| Prototype comparison            | Compared the key landing, Overview and Review states with the v2 prototypes. The Overview preserved the 42/58 wide-screen split and stacked the selectors above the evidence on phones. The captured landing and review departures are W1-002 and W1-006. The shared Run Track adoption on real review screens remains assigned to Wave 2 in [test notes](TEST_NOTES.md).                                                                                                                               |

The environment used loopback Next dev, dummy service settings and the bundled Geist files via temporary font fixtures. The pinned headless Chromium used a scratch launcher to allow Next's loopback HMR connection so the fixture could hydrate. Service-dependent authentication, authorization, GitHub data and mutations, successful new-chat writes, live run events and analytics, payments, status delivery and the production preview 404 remain unverified. The Swagger check used the bundled YAML and did not send an API request.

## Merged recheck · 29 December 2026

Rechecked `origin/v2.1.0` at `69dc109` after [FIX-W1A](https://github.com/Mayank-Radadiya/DevOrbyx/pull/140) and [FIX-W1B](https://github.com/Mayank-Radadiya/DevOrbyx/pull/141) merged. Chromium 151.0.7922.34 captured the original 375, 768, 1280 and 1440 × 900 matrix in light and dark. Next dev ran on `127.0.0.1:3000` in `Asia/Kolkata` with dummy service configuration. Browser contexts used UTC, reduced motion and the audit’s fixed clock. The Chromium launcher allowed Next’s loopback development WebSocket. The separate analytics wall-clock probe used the actual date.

**22 closed · 1 accepted upstream (W1-021) · 0 open.**

| Wave           | Viewport PNGs | Failed cases | Overflow | Console errors | Hydration warnings | Page errors | Broken links | Unverified link occurrences |
| -------------- | ------------: | -----------: | -------: | -------------: | -----------------: | ----------: | -----------: | --------------------------: |
| 0 · Foundation |       176/176 |            0 |        0 |              0 |                  0 |           0 |            0 |                         672 |
| 1              |   1,088/1,088 |            8 |        8 |              0 |                  0 |           0 |            0 |                      15,176 |

The viewport-only `ui-audit.ts --wave 0` run exited 0. The `--wave 1` run exited 1 for the eight Repositories overflow cases in W1-003. The separate bundled Swagger probe reproduced the upstream warning in W1-021. Its read-only loopback request filter also blocked the Next DevTools POST for that warning’s stack frames. Service-backed destinations, authenticated workflows, live mutations and production behavior remain unverified.

### Final targeted recheck · 29 December 2026

After [FIX-W1-FINAL](https://github.com/Mayank-Radadiya/DevOrbyx/pull/143) merged at `67d942a`, `ui-audit.ts --wave 1 --screens landing,repos-index` exited 0. It covered every registered state and role for the two screens at 375, 768, 1280 and 1440px, each 900px high, in light and dark.

| Screen       | Viewport PNGs | Failed cases | Overflow | Console errors | Hydration warnings | Page errors | Broken links |
| ------------ | ------------: | -----------: | -------: | -------------: | -----------------: | ----------: | -----------: |
| Landing      |         32/32 |            0 |        0 |              0 |                  0 |           0 |            0 |
| Repositories |         48/48 |            0 |        0 |              0 |                  0 |           0 |            0 |

## Wave 1 findings

The reproduction steps and original evidence record the initial pass.

### W1-001 · P1 · Reduced-motion walkthrough produces a hydration mismatch

- **Recheck** — **CLOSED**. All 8 Foundation Public Chrome cases and all 32 Wave 1 Landing cases completed with zero hydration warnings or page errors under reduced motion. The ready Landing at 375px hydrated in both themes with all three walkthrough panels present.
- **Screen and state** — Wave 0 `public-chrome/populated/visitor` and Wave 1 landing. 375, 768, 1280 and 1440px, light and dark.
- **Reproduce** — Emulate `prefers-reduced-motion: reduce`, load `/ui-preview?screen=public-chrome&state=populated&role=visitor`, and inspect the React console before scrolling. The three evidence panels under `#how-it-works` render with an inline `translateY(8px)` on the server. The first reduced-motion client render omits the inline transform. React reports that it will leave the differing attributes in place.
- **Evidence** — All eight Foundation cases emit the warning. Those cases visit the landing fixture to check the shared fragment, where the warning repeats. The console names [WalkthroughEvidence](../../../apps/web/src/components/landing/walkthrough-evidence.tsx#L7). [375px public chrome capture](screenshots/qa-w1/w1-001-public-chrome-375-dark.png)

### W1-002 · P2 · The mobile landing fold loses the Run Track evidence

- **Recheck** — **CLOSED**. At 375 × 900 in both themes, the Run Track panel starts at y=413.46875px. All seven stage rows fit, with PR Created ending at y=855.46875px. The selected evidence panel starts at y=859.46875px, and its “Approved scope verified” heading is fully visible at y=871.46875–891.46875px. The description and diff continue below the fold. [Closing 375px Landing capture](screenshots/qa-w1/w1-002-landing-375-light-closed.png)
- **Screen and state** — Landing, ready visitor, 375px, light and dark.
- **Reproduce** — Load `/ui-preview?screen=landing&state=empty&role=visitor`. The hero headline wraps to four lines. The early access badge, headline, actions and inline waitlist push the top of the Run Track panel to about y=595 in the light capture. At 900px, the first stage is at the bottom edge and the evidence is below the fold.
- **Evidence** — The [375px prototype](screenshots/prototypes-v2/v2-landing-375-light.png) uses three headline lines and shows the reached stages within the first 900px. The prototype starts the Run Track at about y=370, or y=423 with the fixture strip accounted for. [375px landing capture](screenshots/qa-w1/w1-002-landing-375-light.png)

### W1-003 · P2 · The workspace stress heading consumes most of the mobile screen

- **Recheck** — **CLOSED**. All eight Repositories stress cases passed with document scroll width equal to viewport width and zero errors. The 238-character workspace link ellipsizes and retains its full title. “Repos” remains visible. Tab reached the link in all eight cases and showed a solid 3px blue focus outline within the breadcrumb bounds. At 375px, the link is 275px wide and the document stays 375px wide. [Closing 375px keyboard-focus capture](screenshots/qa-w1/w1-003-repos-index-375-light-closed.png)
- **Screen and state** — Wave 0 workspace shell, unbroken workspace name, owner, 375px, light and dark.
- **Reproduce** — Load `/ui-preview?screen=app-shell&state=stress&role=owner` and inspect `#preview-fixture h1`. The heading wraps into 12 display-size lines, breaking the same workspace name at different points. The workspace context line starts below y=640. The fixture fits the viewport horizontally.
- **Evidence** — The workspace name dominates the shell. The same stress name occupies five breadcrumb or context lines on Repositories, Connect and Overview. Connect also repeats it in the installation panel. [375px workspace stress capture](screenshots/qa-w1/w1-003-workspace-name-375-light.png)

### W1-004 · P2 · Long approval labels bury the mobile evidence and Review action

- **Recheck** — **CLOSED**. At 375px in both themes, both proposal selectors are 56px tall with single-line title and repository labels. The selected diff is fully visible at y=605–838px. The 44px Review link starts at y=894px and fits fully at y=856–900px after scrolling 38px. Selecting the second proposal displayed “Label the retry button” in the evidence panel.
- **Screen and state** — Workspace Overview, stress owner, 375px, light and dark.
- **Reproduce** — Load `/ui-preview?screen=workspace-overview&state=stress&role=owner`. In `#approvals fieldset`, each proposal shows the full long title and repository name. The selected title repeats in `[aria-label="Selected proposal"]`. The 900px dark capture reaches only the repeated title, with the diff and Review action below the viewport.
- **Evidence** — The [phone Overview prototype](screenshots/prototypes-v2/v2-overview-375-dark.png) keeps both proposal selectors compact and shows the selected evidence near them. [375px stress capture](screenshots/qa-w1/w1-004-approvals-stress-375-dark.png)

### W1-005 · P1 · Run Review activity rehydrates with a different time zone

- **Recheck** — **CLOSED**. With the server in `Asia/Kolkata` and Chromium in UTC, the populated fixture’s first activity event read `13:20:00 UTC` in both server HTML and hydrated DOM at 375 and 1440px. The 32 populated, Gate 2 drift owner and viewer, and over-budget cases logged zero hydration warnings and page errors.
- **Screen and state** — Run Review, populated owner, Gate 2 drift owner and viewer, and over-budget owner. 375, 768, 1280 and 1440px, light and dark.
- **Reproduce** — Run the dev server in `Asia/Kolkata`, emulate a UTC browser like `ui-audit.ts`, and open `/ui-preview?screen=run-review&state=populated&role=owner`. The activity event `time[datetime="2026-12-15T13:20:00.000Z"]` renders as `18:50:00` on the server and `13:20:00` on the client.
- **Evidence** — React regenerates the subtree in all 32 affected cases. The same populated fixture loads without this mismatch when the browser also uses `Asia/Kolkata`. [RunEventFeed](../../../apps/web/src/components/runs/run-event-feed.tsx#L26), [375px Run Review capture](screenshots/qa-w1/w1-005-run-review-375-dark.png)

### W1-006 · P1 · Run Review scrolls away from the verdict on initial load

- **Recheck** — **CLOSED**. At 375 and 1440px in both themes, `scrollY === 0` after the owner Gate 2 drift fixture settled. “Blocked at Gate 2” was fully visible at y=257–279px on mobile and y=191–209px on desktop.
- **Screen and state** — Run Review, Gate 2 drift owner, 375 and 1440px, light and dark.
- **Reproduce** — Open `/ui-preview?screen=run-review&state=gate-2-drift&role=owner` with reduced motion and wait for the fixture without scrolling. The viewport starts around Decision, Work Plan and Live Activity. The run heading and current verdict are above the viewport.
- **Evidence** — The initial auto-follow also scrolls the outer document. With server and browser time zones matched, the initial `scrollY` was 1,811px at 375px and 768px at 1440px. The [Gate 2 prototype](screenshots/prototypes-v2/v2-review-375-light.png) starts with the run summary and verdict visible. [RunEventFeed effect](../../../apps/web/src/components/runs/run-event-feed.tsx#L45), [375px initial viewport](screenshots/qa-w1/w1-006-run-review-drift-375-dark.png)

### W1-007 · P2 · Read-only review recommends a control the viewer cannot use

- **Recheck** — **CLOSED**. The Gate 2 drift viewer at 375 and 1440px dark saw “Ask a maintainer or owner to narrow the scope or adjust guardrails before retrying.” The viewer had zero Rerun buttons. The matching owner fixture had one.
- **Screen and state** — Run Review, Gate 2 drift viewer, 375px dark and 1440px dark. The copy and action gating are shared across themes.
- **Reproduce** — Open `/ui-preview?screen=run-review&state=gate-2-drift&role=viewer` and read the Decision alert. It says to use “Rerun from issue” or adjust guardrails. The viewer has no Rerun action in the decision panel.
- **Evidence** — The owner fixture shows the Rerun action beneath the same alert. [375px viewer](screenshots/qa-w1/w1-007-run-review-viewer-375-dark.png), [375px owner](screenshots/qa-w1/w1-006-run-review-drift-375-dark.png)

### W1-008 · P1 · Unknown plan totals display as zero beside a named file

- **Recheck** — **CLOSED**. At 375 and 1440px in both themes, the populated and Gate 2 drift fixtures showed `src/hooks/timeout.ts` with both aggregate estimates omitted. A separate same-document navigation seeded the two numeric zero totals in the populated fixture response and rendered both `~0 files` and `~0 lines`.
- **Screen and state** — Run Review, populated owner and Gate 2 drift, 375 and 1440px, light and dark.
- **Reproduce** — Open `/ui-preview?screen=run-review&state=gate-2-drift&role=owner` and compare the Work Plan footer with the step above it. The step names `src/hooks/timeout.ts`, while the footer shows “~0 files” and “~0 lines.” The fixture leaves both aggregate estimates absent.
- **Evidence** — The footer substitutes zero for missing estimates, understating the displayed plan scope. [Run plan totals](../../../apps/web/src/components/repos/run-review-plan.tsx#L58), [375px review capture](screenshots/qa-w1/w1-006-run-review-drift-375-dark.png)

### W1-009 · P2 · Issues filter truncates its default label

- **Recheck** — **CLOSED**. The full “All difficulties” label fits at 375px in both themes. The trigger is 160px wide and the label’s `scrollWidth` and `clientWidth` both measure 85px.
- **Screen and state** — Repository Issues, populated owner, 375px, light and dark.
- **Reproduce** — Open `/ui-preview?screen=repo-issues&state=populated&role=owner`. The closed `[aria-label="Difficulty"]` trigger shows “All difficulti…” within a fixed 135px width. The four-row mobile filter stack leaves space beside that trigger.
- **Evidence** — The full filter value is “All difficulties”. [Difficulty trigger](../../../apps/web/src/components/repos/repo-issues-view.tsx#L235), [375px issue filters](screenshots/qa-w1/w1-009-issues-filters-375-light.png)

### W1-010 · P2 · Dependency filters wrap unevenly and clip the search hint

- **Recheck** — **CLOSED**. All four status options fit on one row at 375px populated light and 768px stress dark. At 375px, the search spans its own row above Severity and Group by Package. At 768px, all three controls share a row. The full “Search package or CVE…” placeholder fits in both captures.
- **Screen and state** — Dependency findings, populated owner at 375px light and stress owner at 768px dark.
- **Reproduce** — Open `/ui-preview?screen=repo-dependencies&state=populated&role=owner` at 375px. The status group places All alone on the second row. At 768px, open the stress state. Group by Package drops to a second row while `input[placeholder="Search package or CVE…"]` sits between the two rows and cuts off the final “E…” visually.
- **Evidence** — The toolbar has room across its two rows. The mixed wrap makes the search and grouping controls look detached from the filters they affect. [Dependency toolbar](../../../apps/web/src/components/dependencies/vulnerability-table.tsx#L262), [768px capture](screenshots/qa-w1/w1-010-dependencies-toolbar-768-dark.png)

### W1-011 · P1 · Auto-remediation timestamps cause the table to rehydrate

- **Recheck** — **CLOSED**. With the server in `Asia/Kolkata` and Chromium in UTC, the first populated and stress timestamps rendered `Jun 15, 2026, 12:00:00 UTC` in both server HTML and hydrated DOM at 375 and 1440px. All 16 populated and stress cases logged zero hydration warnings and page errors.
- **Screen and state** — Auto-remediation, populated and stress owner, 375, 768, 1280 and 1440px, light and dark.
- **Reproduce** — With the server in `Asia/Kolkata` and browser in UTC, open `/ui-preview?screen=repo-remediations&state=populated&role=owner`. The Date/Time cell in the first remediation row renders “Jun 15, 2026, 17:30:00” on the server and “Jun 15, 2026, 12:00:00” on the client. The same formatter renders the compact timestamp on mobile.
- **Evidence** — React reports a text mismatch at [RemediationTaskTable](../../../apps/web/src/components/remediations/task-table.tsx#L423) and regenerates the subtree. [1440px capture](screenshots/qa-w1/w1-011-remediations-1440-dark.png)

### W1-012 · P2 · The sign-in mark triggers an aspect-ratio warning

- **Recheck** — **CLOSED**. Zero image aspect-ratio warnings across all 32 sign-in cases, including ready, pending, success and error. The image reports 41 × 40 for its declared and intrinsic size and renders at 24.59 × 24px.
- **Screen and state** — Sign in, ready, pending, success and error visitor states, 375, 768, 1280 and 1440px, light and dark.
- **Reproduce** — Open `/ui-preview?screen=sign-in&state=empty&role=visitor` and inspect `img[src="/icons/logo.svg"]` and the browser warnings. The asset's intrinsic dimensions are 41×40, and the Sign in view declares 24×24.
- **Evidence** — Next Image logs that one displayed dimension changed without the other in all 32 sign-in cases. This is a general warning, outside the script's error and hydration counters. [Sign-in image](../../../apps/web/src/app/sign-in/sign-in-view.tsx#L136), [375px capture](screenshots/qa-w1/w1-012-sign-in-375-light.png)

### W1-013 · P1 · General settings rehydrates the last-synced timestamp

- **Recheck** — **CLOSED**. With the server in `Asia/Kolkata` and Chromium in UTC, the General settings last-synced text matched in server HTML and hydrated DOM at 375 and 1440px as `Jun 15, 2026, 12:00 PM UTC`. All eight General cases logged zero hydration warnings and page errors.
- **Screen and state** — Repository Settings, General owner, 375, 768, 1280 and 1440px, light and dark.
- **Reproduce** — With the server in `Asia/Kolkata` and browser in UTC, open `/ui-preview?screen=repo-settings&state=general&role=owner`. The knowledge-base summary's `[data-testid="last-synced-timestamp"]` reads “Jun 15, 2026, 5:30 PM” in server HTML and “Jun 15, 2026, 12:00 PM” at hydration.
- **Evidence** — All eight General cases contain the hydration page error. [Last-synced markup](../../../apps/web/src/components/repos/repo-knowledge-base-view.tsx#L232), [1440px capture](screenshots/qa-w1/w1-013-settings-general-1440-dark.png)

### W1-014 · P1 · Swagger authorization loses keyboard focus on Escape

- **Recheck** — **CLOSED**. On real `/developers/api` in dark mode, Escape removed the authorization dialog and returned `document.activeElement` to `.btn.authorize` after mouse activation at 375px and Enter activation at 1440px.
- **Screen and state** — `/developers/api`, bundled OpenAPI spec loaded, 375 and 1440px dark.
- **Reproduce** — Scroll to the interactive explorer and activate `.swagger-ui .btn.authorize`. Focus lands in the bearer value field and Tab reaches Apply credentials. Press Escape. The modal closes and `document.activeElement` becomes `BODY`. Keyboard activation with Enter also reproduces the focus loss at 1440px.
- **Evidence** — The tab sequence loses the reader's position in the API reference. [Authorization modal open](screenshots/qa-w1/w1-014-swagger-authorization-1440-dark.png)

### W1-015 · P1 · Swagger authorization has an unnamed close button

- **Recheck** — **CLOSED**. At 375 and 1440px dark, `.close-modal` had `aria-label="Close authorization dialog"`. All four rendered `.expand-operation` buttons had explicit labels identifying Repositories, Audit Logs, AI Actions or Personal Access Tokens.
- **Screen and state** — `/developers/api`, bundled OpenAPI spec loaded, 375 and 1440px dark.
- **Reproduce** — Open Authorize. Inspect `.dialog-ux button.close-modal`. The button has no text, title or ARIA name, and its only child is an SVG hidden from accessibility APIs. In the explorer, five `.swagger-ui button.expand-operation` controls rely on a title such as “Collapse operation” and lack an explicit ARIA name.
- **Evidence** — A screen reader gets an unnamed action for the modal's X. The operation-group titles supply fallback names. [Authorization modal](screenshots/qa-w1/w1-014-swagger-authorization-1440-dark.png), [Interactive explorer](screenshots/qa-w1/w1-015-swagger-controls-1440-dark.png)

### W1-016 · P2 · Client navigation into the gallery logs an inert script warning

- **Recheck** — **CLOSED**. A 1440px dark App Router navigation from `/pricing` into the populated owner shell at `/ui-preview` retained the same document, rendered Orchard Lab and logged zero React script warnings. Back returned to Pricing and released the preview runtime.
- **Screen and state** — Workspace shell fixture, populated owner, 1440px dark.
- **Reproduce** — Start on local `/pricing`, then perform an App Router client navigation into `/ui-preview?screen=app-shell&state=populated&role=owner`. The document identity stays the same. React logs “Encountered a script tag while rendering React component.”
- **Evidence** — The gallery includes an inline bootstrap [script](../../../apps/web/src/app/ui-preview/preview-gallery.tsx#L53) in the React tree. The client effect still installs the runtime, and browser Back releases the handlers and restores fetch. The same warning accompanied the 56 hydration recoveries in the audit. [Workspace fixture and populated command palette](screenshots/qa-w1/w1-016-palette-1440-dark.png)

### W1-017 · P2 · Saved-chat preview loses the current conversation indicator

- **Recheck** — **CLOSED**. At 375px in both themes, “Webhook review 1” was visible while Chats was collapsed. After expansion, only that row of the three seeded conversations had `aria-current="page"`.
- **Screen and state** — Saved chat, populated owner, 375px, light and dark.
- **Reproduce** — Open `/ui-preview?screen=repo-chat-session&state=populated&role=owner`. In `aside[aria-label="Chat history"]`, activate Chats. Three seeded conversations appear, and none has `aria-current="page"`. Collapsing the list hides all three, including the current conversation.
- **Evidence** — The sidebar matches the session against the real pathname. The fixture puts it in the query string, so this preview cannot demonstrate the live route's selected state. [Session sidebar](../../../apps/web/src/components/repos/session-sidebar.tsx#L141), [375px expanded history](screenshots/qa-w1/w1-017-saved-chat-375-dark.png)

### W1-018 · P2 · Analytics preview readiness precedes chart rendering

- **Recheck** — **CLOSED**. In all 16 populated and stress analytics cases, the first observed `data-preview-ready="true"` already had exactly three mounted `.recharts-wrapper > svg.recharts-surface` elements.
- **Screen and state** — Repository Analytics, populated and stress owner, 375, 768, 1280 and 1440px, both themes.
- **Reproduce** — Open `/ui-preview?screen=repo-analytics&state=populated&role=owner`. At `[data-preview-ready="true"]`, inspect `svg.recharts-surface` and the approval-rate card. In 15 of 16 follow-up cases the marker appeared before any chart. All five charts rendered after waiting for the deferred plots in every case.
- **Evidence** — The first populated mobile capture shows a placeholder under the loaded KPI values. The settled recapture uses the same frozen clock and KPI values and shows the actual plot. [375px at audit readiness](screenshots/qa-w1/w1-018-analytics-ready-375-light.png), [375px settled](screenshots/qa-w1/w1-018-analytics-settled-375-light.png)

### W1-019 · P1 · The embedded OpenAPI description title fails dark text contrast

- **Recheck** — **CLOSED**. On real `/developers/api` at 375 and 1440px dark, “DevOrbyx Public Developer API Reference” measured 13.31:1 using rendered foreground `rgb(233, 236, 242)` and background `rgb(31, 35, 43)`.
- **Screen and state** — `/developers/api`, bundled OpenAPI spec loaded, 375 and 1440px dark.
- **Reproduce** — Scroll to Interactive API Explorer and inspect `.swagger-ui .info .markdown h5`. “DevOrbyx Public Developer API Reference” has foreground `rgb(59, 65, 81)` over `rgb(31, 35, 43)`.
- **Evidence** — The measured contrast is 1.55:1 against the 4.5:1 text requirement. The authorization modal's own headings reached 13.31:1. [Embedded heading](../../../apps/web/src/components/developers/swagger-embedded.tsx#L39), [1440px dark capture](screenshots/qa-w1/w1-019-swagger-contrast-1440-dark.png)

### W1-020 · P2 · The pricing CTA is below the design target height

- **Recheck** — **CLOSED**. With a fine pointer in light mode, Get Started Free measured 44px tall at 375 and 768px and 36px tall at 1280 and 1440px.
- **Screen and state** — Pricing, populated visitor, light at 768, 1280 and 1440px with a fine pointer.
- **Reproduce** — Open `/ui-preview?screen=pricing&state=populated&role=visitor` and measure the Get Started Free link. The visible and interactive heights are 32px. The design specifies 44px through 768px and 36px at larger widths. At 375px the control is 44px tall, and a coarse pointer at 768px gets a 44px interaction target from the pseudo-element.
- **Evidence** — The shared `sm:h-8` rule overrides the visible height at these breakpoints. [Pricing action](../../../apps/web/src/app/pricing/pricing-view.tsx#L136), [768px capture](screenshots/qa-w1/w1-020-pricing-target-768-light.png)

### W1-021 · P2 · Swagger model rendering logs a Strict Mode lifecycle warning

- **Recheck** — **ACCEPTED UPSTREAM**. The bundled OpenAPI spec on real `/developers/api` still logs one `ModelCollapse` Strict Mode lifecycle warning at 375 and 1440px dark. The installed `swagger-ui-react@5.32.14` source map points to `model-collapse.jsx:51` for `UNSAFE_componentWillReceiveProps`.
- **Screen and state** — `/developers/api`, bundled OpenAPI spec with models, 1440px dark.
- **Reproduce** — Load the route and scroll the interactive explorer into view to mount Swagger. The React console names `ModelCollapse` and `UNSAFE_componentWillReceiveProps`.
- **Evidence** — The real spec triggers the warning. The smaller gallery spec has no model definitions. [Interactive explorer](screenshots/qa-w1/w1-015-swagger-controls-1440-dark.png)

### W1-022 · P2 · Audit routing counts a DevTools font request as a page console error

- **Recheck** — **CLOSED**. Both `ui-audit.ts` waves recorded zero console errors. An explicit loopback request to `/__nextjs_font/geist-latin.woff2` from each 1440px dark Landing and Run Review fixture returned HTTP 200 and 28,356 bytes of WOFF2, with zero failed font requests.
- **Screen and state** — Audit harness, reproduced on Landing and Run Review, 1440px dark.
- **Reproduce** — Run `ui-audit.ts` on the landing ready or populated review fixture. After React logs a hydration problem, Next DevTools requests `GET /__nextjs_font/geist-latin.woff2`. The audit's resource allowlist aborts it. The browser records `Failed to load resource: net::ERR_FAILED`.
- **Evidence** — The same audit routing and request tracing identified the DevTools font URL on Landing, Run Review and General settings. Wave 0 recorded 16 generic resource errors and Wave 1 recorded 353. The single extra generic error on Status stress at 1440px dark did not recur in the targeted rerun. [Audit allowlist](../../../apps/web/scripts/ui-audit.ts#L169), [DevTools indicator on a hydration failure](screenshots/qa-w1/w1-001-public-chrome-375-dark.png)

### W1-023 · P2 · Populated analytics preview shows zeroes outside the fixture's date range

- **Recheck** — **CLOSED**. At 375px light on the actual 29 December 2026 wall clock, Last 30 Days showed 85% average AI approval, 1,695 AI PR reviews and 30 critical guardrail violations. All three chart surfaces rendered.
- **Screen and state** — Repository Analytics, populated owner, 375px light.
- **Reproduce** — Open `/ui-preview?screen=repo-analytics&state=populated&role=owner` in a browser using the 29 December 2026 wall clock. Leave the reporting window at Last 30 Days. `[data-testid="repo-kpi-summary"]` shows 0% approvals, 0 reviews and 0 critical violations because the seeded points end in June.
- **Evidence** — With the audit's frozen June clock, the same fixture and reporting window show 85%, 1,695 reviews and 30 critical violations. Normal gallery navigation uses the current date to build the chart range. [Current-date capture](screenshots/qa-w1/w1-023-analytics-wall-clock-375-light.png), [Capture with the audit clock](screenshots/qa-w1/w1-018-analytics-settled-375-light.png)
