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

## Wave 2 audit · 29 December 2026

Reviewed `origin/v2.1.0` at `64be76a`. The fixture matrix used Chromium at 375, 768, 1280 and 1440px, each 900px high, in light and dark. The browser used UTC, reduced motion and a fixed clock of 15 June 2026 at 12:00 UTC. Loopback Next dev used `Asia/Kolkata` and dummy service settings. The Chromium launcher allowed the loopback development WebSocket for hydration. The targeted log identifies Chromium 161.0.8219.4.

| Wave | Screens | State/role variants | Viewports × themes | Viewport PNGs | Passed cases | Failed cases | Overflow | Console errors | Hydration warnings | Page errors | Broken links | Unverified link occurrences |
| ---- | ------: | ------------------: | ------------------ | ------------: | -----------: | -----------: | -------: | -------------: | -----------------: | ----------: | -----------: | --------------------------: |
| 2    |      44 |                 212 | 4 × 2              |   1,696/1,696 |        1,592 |          104 |        8 |             88 |                 72 |          16 |            8 |                       8,312 |

The saved matrix exited 1 and produced every expected PNG. The table counts raw browser events and link occurrences, following the Wave 1 convention. Each error category happened once per affected case. The 72 hydration warnings are included in the 88 console errors. All 16 page errors occurred in ROI cases that also logged the React script-tag message. The 104 failed cases are the union of the 88 console-error cases, 8 Reject overflow cases and 8 Approve broken-link cases. The report contains no capture failures. The route checker matched all 8,312 unverified occurrences to app routes or public files, covering 434 distinct URLs across 1,384 captures.

| Matrix failure group        | Cases | Raw events                                                           | Finding |
| --------------------------- | ----: | -------------------------------------------------------------------- | ------- |
| `workspace-onboarding`      |    32 | 32 console errors, each a hydration warning                          | W2-008  |
| `workspace-onboarding-step` |    24 | 24 console errors, each a hydration warning                          | W2-008  |
| `admin-features`            |    16 | 16 console errors, each a hydration warning                          | W2-011  |
| `workspace-roi`             |    16 | 16 console script-tag messages and 16 hydration recovery page errors | W2-002  |
| `reject-link`               |     8 | 8 document overflows                                                 | W2-009  |
| `approve-link`              |     8 | 8 occurrences of the same broken destination                         | W2-010  |

Reviewed all failure records, inspected captures for each distinct failure and sampled settled light and dark views, including responsive settings, Activity, Analytics, Security, Admin loading and the redacted claim. The audit also shows loaded, loading, empty, error and stress states where the gallery registers them. The report links 21 evidence PNGs totaling 1,166,689 bytes.

**17 open · 0 P0 · 7 P1 · 10 P2.**

### Targeted browser checks

The saved probe contains 202 completed browser results. Its page-error listener separately recorded six ROI hydration recoveries and three rate-limit recoveries. Eleven hydration attribute warnings came from Admin and Onboarding. Expected 404 responses and eight blocked development stack-frame POSTs were separate from application writes. A single short loopback follow-up recovered missing form-event evidence and checked the Approve link and ROI trigger. The matrix was reused.

| Check                                      | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Settings navigation                        | At 375px in both themes, Tab reached the labeled 44px Workspace settings select with visible focus. Plain ArrowDown left the URL on General. Selecting Team through the browser API opened the populated owner Team fixture and displayed Team in the picker. Focus fell to the new document body and the next Tab reached Skip to fixture. The 768px dark and 1440px light rails listed 18 destinations, marked only General current and showed visible focus on the sampled 44px and 36px rows respectively. The 375px dark Team viewer saw Team, Guardrails, Custom rules and Billing, with member rows available for reading.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Approve, Reject, Invite and Track          | Approve showed the seeded success, pending with and without details, expiry and error states. Enter on View Run in Dashboard left the fixture in place and announced the unavailable destination (W2-010). Reject accepted optional reason text, had a disabled Confirm Rejection in the fixture and exposed expiry and error recovery. The matrix caught the Cancel overflow (W2-009). Invite showed sign-in, accepted, wrong-account, expiry and long-name states. Accept Invitation returned a synthetic 405 and displayed Acceptance Failed at 375px light and 1440px dark. Track owner at those sizes showed the plan, activity, two inspectable stages and current PR Created. The initiator saw only Completed and Pull request #42, with zero action or expansion controls and zero checked private markers in the navigation HTML. Loading and error exposed zero Track controls. The empty variant showed Awaiting approval and no pull request.                                                                                                                                                                                                                                           |
| Admin flags and preview isolation          | The populated and stress owner fixtures showed named, `aria-disabled` switches for the global on flag and the opted-out organization override. At 375px the named regions confined 576px and 512px tables to 293px and ArrowRight scrolled the focused Global Flags region 40px with visible focus. The 1440px tables fit and remained focused without scrolling. At 375px light and 1440px dark the loading status was Loading Feature Previews and both skeletons had `animation-name: none`. All three synthetic POST probes returned 405 inside the preview, with no application POST on the network. The browser logged the table wrapper hydration warning in W2-011.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Analytics and spend                        | The 375px dark keyboard sequence used Enter with visible focus to open DORA Metrics, Code Quality, Overview and ROI. The 1440px light ROI Retry link returned to the populated fixture. DORA, Quality and full ROI mounted 3, 1 and 2 Recharts plots respectively on the sampled populated views. Overview uses its own SVG plots, which were visible in the 1440px capture. Partial-baseline ROI mounted one Recharts plot at 375px light. All three populated ROI measurements showed one visible “124% of monthly cap · $24.42 over cap” label with $124.42 against $100.00. The meter exposed 100 as the bounded value and the actual 124% in its description. The empty DORA tier and ROI tooltip issues are W2-003, W2-002 and W2-012.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Security                                   | Enter on View Details opened the sheet for both roles at 375px light and 1440px dark, focused PR #142, kept the sampled Tab sequence in the sheet and returned focus to View Details on Escape. The sheet measured 375px wide on mobile and 576px on desktop. Owner saw Manage Guardrails and Fix with AI, and the two remediation attempts received the preview 405 and displayed the error. Viewer saw neither action and retained access to evidence and the PR link. W2-004 covers the fixture verdict while data is unavailable.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Wave 2 form and Wave 1 Dependency findings | At 375px light, the preview cancelled a synthetic Reject submit event and kept the filled reason. At 375px dark, Welcome sent a preview-handled PATCH to `/api/orgs/preview-workspace`, received 405, displayed Rename Failed, retained the typed name and stayed on the same URL. At 375px light, Dependency findings intercepted the server-action POST to `/ui-preview` with 405. The seeded row stayed Open with four table rows including the header, and the screenshot shows the Network Error toast. The network guard observed no application write in these checks. [Welcome error](screenshots/qa-w2/targeted-welcome-write-375-dark.png), [Dependency status after the blocked write](screenshots/qa-w2/targeted-dependency-write-375-light.png)                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Recovery and browser titles                | At 375px light and 1440px dark the missing root URL returned HTTP 404. Enter on Return to Dashboard reached `/sign-in?callbackUrl=%2Fdashboard`. Invalid Track also returned HTTP 404. Both showed the shared 404 screen. The root and invalid Approve/Reject routes retained the marketing title, while invalid Track settled on “My Claim not-a-uu \| DevOrbyx” (W2-015 and W2-016). Privacy, Terms and Network Denied had one correct branded browser title each. Network Denied returned HTTP 200 and displayed 403. The rate-limit route returned HTTP 200 and used “Too Many Requests (429) \| DevOrbyx”. The zero-second variant showed 1m 00s on the server and recovered to Try Again Now on the client in all three JavaScript cases (W2-001).                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Contrast, motion and layout                | The 202 page scans plus 4 sheet scans measured 101,209 text candidates and 2,953 control samples and skipped 6 candidates with uncertain compositing. The returned text samples below 4.5:1 were deletion warnings and error toasts (W2-013 and W2-014). Sampled enabled field edges or fills and Recharts labels met their thresholds. The 1:1 chart results measure bar outlines that match the backdrop. The 1:1 billing track results measure interior fill. These readings leave the bar fills and track edges to be verified separately. At 720 CSS px and 2× device scale, the five sampled Settings, Team, Analytics, Security and Admin cases fit the document. Every targeted case had one H1. The two initially open Data & Retention confirmation cases exposed the modal with the background outside the accessibility tree. Onboarding settled to full opacity in both motion settings (W2-008). The Security sheet had no active transition under reduced motion, and the rate-limit fill used a 1s transform transition with standard motion and a 0.01ms transition under reduced motion. The layout-shift field reported zero but also defaults to zero if the recorder is absent. |

### Unverified

- Full reload after a live root crash, workspace-specific not-found, authenticated nested server errors and reset behavior, and live dashboard, repository, settings, token and admin loading boundaries. The gallery supplied representative failure states and the shared Analytics loading component.
- Authenticated server-side role and token enforcement, successful Approve, Reject or Invite state changes, live Track redaction on an authenticated session, and live maintainer behavior in the Security sheet. The shared Security predicate includes maintainers. The initiator check covers the fixture HTML and DOM.
- Production preview 404, authenticated service-backed destinations, external links, mail delivery and real mutations or side effects in GitHub, Temporal, Stripe, the database and other services.
- Selection from the open mobile Settings picker with a full keyboard sequence. The saved probe captured Tab, plain ArrowDown and browser-API selection. The supplementary native keyboard attempt stopped on an ambiguous selector.
- Exhaustive contrast across all states and the hover, focus and disabled treatments, assistive technology announcements, physical touch, browser zoom and browsers beyond Chromium. The 720px and 2× cases emulate a narrow layout at a higher device scale. The saved layout-shift values do not establish whether the recorder was present in every context. Full Onboarding transitions after changing steps were outside the initial motion probes.

## Wave 2 merged recheck · 30 December 2026

Rechecked `origin/v2.1.0` at `82cb40c1c3f2d52f94c6f889b512c12141f3def0` with Chromium 161.0.8219.4. The targeted `ui-audit.ts --wave 2 --screens workspace-roi,workspace-dora,workspace-security,workspace-settings-costs,workspace-settings-api-keys,workspace-settings-audit-logs,workspace-settings-audit-export,workspace-settings,account-privacy,workspace-onboarding,workspace-onboarding-step,admin-features,reject-link,approve-link,invite-landing,rate-limited --out /tmp/ui-audit-w2-recheck` selection covers 640 cases across 16 screens, 4 widths and 2 themes. Targeted browser checks used one UTC Chromium instance with reduced motion, plus a no-preference onboarding spot check. All 17 Wave 2 issues passed the merged recheck.

**17 closed · 0 open.**

| Wave 2 targeted audit |   Cases | Failed cases | Overflow | Console errors | Hydration warnings | Page errors | Broken links |
| --------------------- | ------: | -----------: | -------: | -------------: | -----------------: | ----------: | -----------: |
| 16 selected screens   | 640/640 |            0 |        0 |              0 |                  0 |           0 |            0 |

The closing captures are in [screenshots/qa-w2](screenshots/qa-w2/). The rendered Danger Zone text measured 5.17:1 in light and 6.39:1 in dark for organization settings, and 6.23:1 in light and 6.23:1 in dark for account privacy. The Audit Export error toast measured 4.99:1 in light and 5.25:1 in dark.

## Wave 2 findings

### W2-001 · P1 · A zero-second rate limit recovers by replacing server HTML

- **Status** — **CLOSED** · Verified on merged `origin/v2.1.0` in the 30 December 2026 targeted recheck.
- **Closing recheck** — Server HTML and hydrated DOM both rendered the zero-second completed state in light and dark at 375px and dark at 1440px with zero hydration warnings. The absent and invalid query fallback consistently rendered 60 seconds.
- **Screen and state** — Public `/too-many-requests?retryAfter=0`, 375px light and dark and 1440px dark, reduced motion. Also captured at 375px dark with JavaScript disabled.
- **Reproduce** — Open the URL directly and compare navigation HTML with the hydrated page. The server displays “Retry available in: 1m 00s”, a progress bar and Retry Request. React reports a hydration recovery and the client displays “Cool-down period completed” and Try Again Now without a progress bar.
- **Cause and expected fix** — The server's numeric fallback treats zero as missing. The client independently reads zero from the query. Normalize the value once on the route, preserve zero and initialize both renders from that value. [Route fallback](../../../apps/web/src/app/too-many-requests/page.tsx#L19), [client initializer](../../../apps/web/src/components/rate-limit/too-many-requests-view.tsx#L26).
- **Evidence** — [375px server view](screenshots/qa-w2/w2-001-retry-zero-server-375-dark.png), [375px hydrated view](screenshots/qa-w2/w2-001-retry-zero-client-375-dark.png).

### W2-002 · P1 · ROI methodology tooltip causes a hydration recovery

- **Status** — **CLOSED** · Verified on merged `origin/v2.1.0` in the 30 December 2026 targeted recheck.
- **Closing recheck** — Populated and stress ROI fixtures hydrated with zero warnings or recoveries at the sampled widths and themes.
- **Screen and state** — Execution ROI and budget health, `populated/owner` and `stress/owner`, 375, 768, 1280 and 1440px, both themes.
- **Reproduce** — Open `/ui-preview?screen=workspace-roi&state=populated&role=owner` or change to `state=stress`. React regenerates the subtree because the first client render expects a tooltip anchor `span` where the server sent the methodology `button`.
- **Cause and expected fix** — Tooltip conditionally omits its wrapper when it cannot resolve the trigger passed across the server/client boundary. Keep the server and first client DOM structure identical and verify methodology focus after hydration. These cases also log React's inert script-tag message during gallery recovery, the same message family as W1-016. [ROI trigger](../../../apps/web/src/components/analytics/roi-metrics-grid.tsx#L28), [conditional fallback and wrapper](../../../apps/web/src/components/ui/tooltip.tsx#L210), [preview bootstrap host](../../../apps/web/src/app/ui-preview/preview-gallery.tsx#L49).
- **Evidence** — [375px ROI after React recovery](screenshots/qa-w2/w2-002-roi-hydration-375-dark.png).

### W2-003 · P2 · DORA assigns an Elite change failure rating with no deployments

- **Status** — **CLOSED** · Verified on merged `origin/v2.1.0` in the 30 December 2026 targeted recheck.
- **Closing recheck** — The empty DORA fixture showed an em dash/unavailable change-failure value and omitted the Elite tier for 0 of 0 deploys.
- **Screen and state** — DORA metrics, `empty/owner`, 375px in both themes.
- **Reproduce** — Open `/ui-preview?screen=workspace-dora&state=empty&role=owner`. Change Failure Rate shows “0.0%” and “Elite” above “0 of 0 deploys caused outages”.
- **Cause and expected fix** — The tier and percentage use the zero fallback without checking the denominator. Show the rate as unavailable and omit the tier for zero observed deployments. Preserve Elite for measured low failure rates. [DORA tier input](../../../apps/web/src/components/analytics/dora-kpis.tsx#L71), [rate and denominator](../../../apps/web/src/components/analytics/dora-kpis.tsx#L97).
- **Evidence** — [375px DORA with no deployments](screenshots/qa-w2/w2-003-dora-no-deployments-375-light.png).

### W2-004 · P2 · Security preview reports a clean result while loading or failing

- **Status** — **CLOSED** · Verified on merged `origin/v2.1.0` in the 30 December 2026 targeted recheck.
- **Closing recheck** — Loading showed skeleton content, error showed Unavailable, and only the successful empty fixture showed Clean.
- **Screen and state** — Security Insights, `loading/owner` and `error/owner`, 375px in both themes.
- **Reproduce** — Open `/ui-preview?screen=workspace-security&state=error&role=owner`. The KPI strip promises all active policies passed and says Clean while the violation log shows a load error. The loading variant shows the same verdict above the skeleton.
- **Cause and expected fix** — The fixture treats unavailable logs as an empty array and feeds its length to the regular summary cards. Use a skeleton or unavailable summary when data is pending or failed. Show the clean result after a successful empty response. [Fixture state](../../../apps/web/src/lib/ui-preview/fixtures-w2a-1.tsx#L325), [summary cards](../../../apps/web/src/lib/ui-preview/fixtures-w2a-1.tsx#L338).
- **Evidence** — [375px clean verdict and log error](screenshots/qa-w2/w2-004-security-error-clean-375-dark.png).

### W2-005 · P2 · Repository spend exceeds the monthly total in the Costs fixture

- **Status** — **CLOSED** · Verified on merged `origin/v2.1.0` in the 30 December 2026 targeted recheck.
- **Closing recheck** — The populated and stress cost fixtures reconciled repository spend with the monthly total. The closing populated sample is $19.561700 + $19.561700 = $39.1234.
- **Screen and state** — LLM spend, `populated/owner` and `stress/owner`, 375 and 1440px in both themes.
- **Reproduce** — Open `/ui-preview?screen=workspace-settings-costs&state=populated&role=owner`. Spend this month shows $39.1234. The two repository amounts are $39.123400 and $19.561700, which add to $58.685100.
- **Cause and expected fix** — The fixture assigns the entire monthly total to the first repository and adds positive costs for other repositories. Derive the summary and breakdown from one consistent synthetic dataset. [Costs fixture](../../../apps/web/src/lib/ui-preview/fixtures-w2a-2.tsx#L154).
- **Evidence** — [375px Costs fixture](screenshots/qa-w2/w2-005-costs-breakdown-375-light.png).

### W2-006 · P2 · Developer API key names wrap to one or two letters per line

- **Status** — **CLOSED** · Verified on merged `origin/v2.1.0` in the 30 December 2026 targeted recheck.
- **Closing recheck** — At 375px and 768px the key names remained readable in the horizontal table region, with no one- or two-character-per-line wrapping and no document overflow.
- **Screen and state** — Developer API Keys, `populated/owner` and `stress/owner`, 375 and 768px in both themes.
- **Reproduce** — Open `/ui-preview?screen=workspace-settings-api-keys&state=populated&role=owner`. “Review automation” uses 14 lines, 280px high, in a 12px text box at both sampled widths and in both themes.
- **Cause and expected fix** — The text can shrink next to a nonshrinking icon and the other table columns, and the break-anywhere rule splits at each glyph. Give the name a usable minimum width inside the scrollable table or use a mobile row with readable name and metadata. [Name cell and wrapping](../../../apps/web/src/components/settings/api-keys-manager.tsx#L135).
- **Evidence** — [375px key name](screenshots/qa-w2/w2-006-key-name-375-light.png).

### W2-007 · P1 · The Audit Logs preview replaces seeded rows with a missing-response error

- **Status** — **CLOSED** · Verified on merged `origin/v2.1.0` in the 30 December 2026 targeted recheck.
- **Closing recheck** — Strict Mode refresh settled without No preview response errors. Row counts were 2 populated, 0 empty, 200 stress and 2 read-only maintainer.
- **Screen and state** — Organization Audit Logs, `populated/owner`, `empty/owner`, `stress/owner` and `read-only/maintainer`. Populated, empty and read-only captures show the issue across all widths and themes. Stress captures vary with timing. The error settled in the 375px dark and 768px light stress probes.
- **Reproduce** — Open `/ui-preview?screen=workspace-settings-audit-logs&state=populated&role=owner` and wait for the table to settle. Activity Trail shows “No preview response is registered” and a failure toast while the footer still says “2 events loaded”. The stress probes had zero rendered table rows and “Page 1 · 200 events loaded”.
- **Cause and expected fix** — The table's first development effect pass skips refresh for seeded rows and clears the guard. The next pass fetches a page of audit logs. The fixture supplies seed rows, and the separately registered audit export endpoint serves a different read. Register ledger pagination reads for the relevant variants and check the populated, empty and restricted views after refresh settles. [Fixture seed](../../../apps/web/src/lib/ui-preview/fixtures-w2a-2.tsx#L605), [table request](../../../apps/web/src/components/audit-logs/audit-table.tsx#L73), [refresh effect](../../../apps/web/src/components/audit-logs/audit-table.tsx#L90).
- **Evidence** — [375px Audit Logs after hydration](screenshots/qa-w2/w2-007-audit-logs-375-dark.png).

### W2-008 · P1 · Workspace onboarding renders different motion styles at hydration

- **Status** — **CLOSED** · Verified on merged `origin/v2.1.0` in the 30 December 2026 targeted recheck.
- **Closing recheck** — Reduced-motion onboarding and onboarding-step fixtures hydrated without warnings and settled at full opacity. The no-preference spot check also completed without warnings.
- **Screen and state** — Workspace onboarding, `populated/owner`, `empty/owner`, `error/owner`, `stress/owner`. Activate a repository, `populated/owner`, `error/owner`, `stress/owner`. All four widths and both themes with reduced motion.
- **Reproduce** — Emulate reduced motion and open `/ui-preview?screen=workspace-onboarding-step&state=populated&role=owner`. React reports differing attributes for the top bar, stepper and step body. The focused probe recorded server opacity 0 and vertical offsets of −6px, 8px and 12px. All three blocks settled at opacity 1 with no transform.
- **Cause and expected fix** — The initial entrance styles vary with `useReducedMotion` before hydration has reconciled the two environments. Render a stable and readable first frame in both environments and apply entrance motion after hydration for users who allow it. [Motion preference and top bar](../../../apps/web/src/components/onboarding/onboarding-view.tsx#L19), [stepper and step initialization](../../../apps/web/src/components/onboarding/onboarding-view.tsx#L64).
- **Evidence** — [375px activation with the hydration warning indicator](screenshots/qa-w2/w2-008-onboarding-motion-375-dark.png).

### W2-009 · P2 · Reject pushes Cancel past the confirmation card and viewport

- **Status** — **CLOSED** · Verified on merged `origin/v2.1.0` in the 30 December 2026 targeted recheck.
- **Closing recheck** — Populated and empty reject fixtures at 375, 768, 1280 and 1440px had document scroll width equal to the viewport. The confirmation actions and focus rings stayed inside the card.
- **Screen and state** — Reject run, `populated/owner` and `empty/owner`, 768 and 1280px in both themes.
- **Reproduce** — Open `/ui-preview?screen=reject-link&state=populated&role=owner` and compare the footer to the card. Cancel extends to x=1085 at 768px and x=1341 at 1280px. The matching document widths are 1085px and 1341px. The 375 and 1440px matrix captures had no document overflow.
- **Cause and expected fix** — The footer stops wrapping at the small breakpoint while both actions are full-width and the shared Button cannot shrink. Use a responsive stack or share the row between the actions while keeping both controls and focus rings within the card. [Confirmation footer](../../../apps/web/src/app/reject/%5Btoken%5D/rejection-client.tsx#L98), [nonshrinking button](../../../apps/web/src/components/ui/button.tsx#L12).
- **Evidence** — [768px populated light](screenshots/qa-w2/w2-009-reject-cancel-768-light.png), [1280px empty dark](screenshots/qa-w2/w2-009-reject-cancel-1280-dark.png).

### W2-010 · P1 · The decision success link points to an unregistered run route

- **Status** — **CLOSED** · Verified on merged `origin/v2.1.0` in the 30 December 2026 targeted recheck.
- **Closing recheck** — Enter on the approve success dashboard link landed on the registered workspace overview preview without a missing-preview error. The reject link target also resolved.
- **Screen and state** — Approve run, `populated/owner`, all four widths and both themes. The Reject success variant shares the same URL construction in source.
- **Reproduce** — Open `/ui-preview?screen=approve-link&state=populated&role=owner` and activate View Run in Dashboard. Its href is `/runs/preview-run`. The route checker could not match it in any of the eight cases. At 375px light, Enter left the URL unchanged and the gallery displayed “This destination has no registered preview.”
- **Cause and expected fix** — Both decision clients construct `/runs/{runId}`. The registered dashboard review requires the workspace slug and repository ID. Build the link from authorized route context, provide a valid dashboard fallback when that context is unavailable and register the matching preview destination. [Approve link](../../../apps/web/src/app/approve/%5Btoken%5D/approval-client.tsx#L122), [Reject link](../../../apps/web/src/app/reject/%5Btoken%5D/rejection-client.tsx#L161), [registered review route](../../../apps/web/src/app/dashboard/%5Bslug%5D/repos/%5BrepoId%5D/runs/%5BrunId%5D/page.tsx#L31).
- **Evidence** — [375px Approve after keyboard activation](screenshots/qa-w2/w2-010-approve-run-link-375-light.png).

### W2-011 · P1 · Feature Previews table wrapper classes disagree at hydration

- **Status** — **CLOSED** · Verified on merged `origin/v2.1.0` in the 30 December 2026 targeted recheck.
- **Closing recheck** — Populated and stress admin fixtures hydrated without warnings. The named Global Flags and Org Overrides regions remained focusable and horizontally scrollable at 375px.
- **Screen and state** — Admin Feature Previews, `populated/owner` and `stress/owner`, all four widths and both themes.
- **Reproduce** — Open `/ui-preview?screen=admin-features&state=populated&role=owner` or change to `state=stress`. React logs one attribute warning per case. Its diff names the Global Flags and Org Overrides wrapper regions. The server emits `relative w-full overflow-x-auto` while the client expects the custom AdminTable classes beginning with `max-w-full rounded-lg`.
- **Cause and expected fix** — The server-rendered AdminTable override passes its class name through a rendered element to the shared Table wrapper, which also supplies a class name. Compose both sets on a stable element so the server and client preserve local scrolling, the region label and keyboard focus styles. [Admin wrapper](../../../apps/web/src/components/admin/admin-table.tsx#L13), [shared Table wrapper](../../../apps/web/src/components/ui/table.tsx#L32).
- **Evidence** — [375px tables with the warning indicator](screenshots/qa-w2/w2-011-admin-tables-375-light.png). The named regions still scrolled with a keyboard in a targeted 375px probe.

### W2-012 · P2 · ROI methodology is unavailable on a touch-only viewport

- **Status** — **CLOSED** · Verified on merged `origin/v2.1.0` in the 30 December 2026 targeted recheck.
- **Closing recheck** — Touch tap opened the ROI methodology disclosure with a 44px target. Enter and Space keyboard activation opened the readable explanation, with no dangling aria-describedby.
- **Screen and state** — Execution ROI and budget health, `populated/owner`, 375px light with emulated touch and no hover. Keyboard focus tested at the same width and theme with hover capability.
- **Reproduce** — Tap the named ROI methodology button beside Estimated Dev Hours Saved. The 28×28px button receives focus but shows zero tooltips. Its `aria-describedby` points to an absent element. The desktop-style keyboard focus probe on the same layout opened the explanation.
- **Cause and expected fix** — The shared tooltip gates both hover and focus on hover capability and only mounts its description when open. Expose the method through a tap- and keyboard-operable disclosure or persistent visible text. Keep the description association valid, allow a readable text width and preserve a 44px coarse-pointer hit area. [ROI trigger](../../../apps/web/src/components/analytics/roi-metrics-grid.tsx#L28), [hover gate](../../../apps/web/src/components/ui/tooltip.tsx#L173), [conditional description](../../../apps/web/src/components/ui/tooltip.tsx#L212).
- **Evidence** — [375px after a touch tap](screenshots/qa-w2/w2-012-roi-touch-375-light.png), [375px after keyboard focus](screenshots/qa-w2/w2-012-roi-keyboard-375-light.png).

### W2-013 · P1 · Deletion warnings fall below the text contrast target

- **Status** — **CLOSED** · Verified on merged `origin/v2.1.0` in the 30 December 2026 targeted recheck.
- **Closing recheck** — Rendered Danger Zone text met 4.5:1 in both themes. Organization settings measured 5.17:1 light and 6.39:1 dark. Account privacy measured 6.23:1 in light and dark.
- **Screen and state** — Organization Settings, `populated/owner`, 375, 720 and 1440px light. Account Data & Privacy, `populated/owner`, 375px light and dark.
- **Reproduce** — Open `/ui-preview?screen=workspace-settings&state=populated&role=owner` or `/ui-preview?screen=account-privacy&state=populated&role=owner`. Measure the descriptive text in the Danger Zone against its rendered card. Organization deletion measures 3.76:1 in light. Account deletion measures 4.00:1 in light and 4.22:1 in dark.
- **Cause and expected fix** — Both descriptions reduce the opacity of the destructive text. Use a semantic foreground and surface pairing that reaches 4.5:1 while retaining clear destructive action labels. [Organization deletion description](../../../apps/web/src/components/settings/danger-zone.tsx#L97), [account deletion description](../../../apps/web/src/components/settings/privacy-settings.tsx#L209).
- **Evidence** — [375px account deletion in dark](screenshots/qa-w2/w2-013-account-deletion-375-dark.png).

### W2-014 · P2 · Error toast text falls below the text contrast target

- **Status** — **CLOSED** · Verified on merged `origin/v2.1.0` in the 30 December 2026 targeted recheck.
- **Closing recheck** — Rendered Audit Export error title and description met 4.5:1 in both themes. The toast measured 4.99:1 light and 5.25:1 dark.
- **Screen and state** — Organization Audit Logs, `populated/owner` at 375px in both themes and `stress/owner` at 375px dark and 768px light. Audit Log Export, `error/owner` at 375px in both themes.
- **Reproduce** — Open `/ui-preview?screen=workspace-settings-audit-export&state=error&role=owner` and sample the toast title and description. Both measure 4.35:1 with RGB(230, 0, 0) against RGB(255, 240, 240). The separate Audit Logs fixture read error produces the same colors.
- **Cause and expected fix** — The shared toaster enables Sonner's rich error colors. Map the error toast to semantic foreground and surface tokens with at least 4.5:1 and verify both app themes. [Shared toaster](../../../apps/web/src/components/ui/toast.tsx#L44), [shared error toast](../../../apps/web/src/lib/utils/error-handler.ts#L55), [audit export error](../../../apps/web/src/components/audit/preview-table.tsx#L58).
- **Evidence** — [375px dark audit export error toast](screenshots/qa-w2/w2-014-audit-export-toast-375-dark.png), [375px dark audit log toast](screenshots/qa-w2/w2-007-audit-logs-375-dark.png).

### W2-015 · P2 · Root 404 and invalid decision links inherit the marketing browser title

- **Status** — **CLOSED** · Verified on merged `origin/v2.1.0` in the 30 December 2026 targeted recheck.
- **Closing recheck** — The missing root returned a contextual Page Not Found title. Invalid Approve and Reject returned contextual titles with one brand suffix each.
- **Screen and state** — Public missing root URL and invalid Approve/Reject tokens, 375px light and 1440px dark.
- **Reproduce** — Open `/wave-2-qa-definitely-missing`, `/approve/preview-only` or `/reject/preview-only`. Each has one relevant on-page heading, while the navigation HTML and browser tab use “DevOrbyx — AI Agents Write Code. Your Team Writes the Rules.”
- **Cause and expected fix** — The fallback and both decision segments rely on the root default title. Provide context-specific titles for missing pages and decision flows, and confirm the final rendered title has one brand suffix. [Root default](../../../apps/web/src/app/layout.tsx#L30), [not-found view](../../../apps/web/src/app/not-found.tsx#L4), [Approve route](../../../apps/web/src/app/approve/%5Btoken%5D/page.tsx#L20), [Reject route](../../../apps/web/src/app/reject/%5Btoken%5D/page.tsx#L20).
- **Evidence** — [375px 404 viewport](screenshots/qa-w2/w2-015-root-404-375-light.png). The title was captured separately from the DOM.

### W2-016 · P2 · Invalid Track URLs display a claim title on a 404

- **Status** — **CLOSED** · Verified on merged `origin/v2.1.0` in the 30 December 2026 targeted recheck.
- **Closing recheck** — `/track/not-a-uuid` returned HTTP 404 with Page Not Found | DevOrbyx and no claim-derived title.
- **Screen and state** — Public `/track/not-a-uuid`, 375px light and 1440px dark.
- **Reproduce** — Open the URL directly. The response returns HTTP 404 and renders Page not found (404). The browser title settles to “My Claim not-a-uu | DevOrbyx”.
- **Cause and expected fix** — Track metadata slices the raw path param into a title while the page rejects it as a malformed ID. Apply the same validity check before generating a claim title and verify that the 404 receives an appropriate title. [Track title and early not-found](../../../apps/web/src/app/track/%5BrunId%5D/page.tsx#L23).
- **Evidence** — Both targeted browsers recorded the same status, heading and single final title. Two blocked Next development stack-frame POSTs and the ordinary 404 resource error were recorded separately.

### W2-017 · P2 · Invite acceptance repeats the assigned role in the same row

- **Status** — **CLOSED** · Verified on merged `origin/v2.1.0` in the 30 December 2026 targeted recheck.
- **Closing recheck** — Accepted and populated invite fixtures showed one Assigned Role value for Maintainer with no duplicate badge text.
- **Screen and state** — Workspace invitation, `populated/owner` at 375px light and 1440px dark, and `accepted/owner` at 375px dark.
- **Reproduce** — Open `/ui-preview?screen=invite-landing&state=accepted&role=owner` or the populated variant. Assigned Role presents “Maintainer” next to the shield icon and again as a badge on the same row.
- **Cause and expected fix** — The invitation view renders both a formatted role label and the same role in a badge. Consolidate the role into one labeled value with any necessary visual status treatment. [Role label and badge](../../../apps/web/src/components/invites/invite-acceptance-view.tsx#L70).
- **Evidence** — [375px accepted invitation](screenshots/qa-w2/w2-017-invite-role-375-dark.png).
