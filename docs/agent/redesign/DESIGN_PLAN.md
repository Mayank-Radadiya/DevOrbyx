# DevOrbyx design plan

Phase 2 proposal for owner review on `v2.1.0`. P2-02 builds only the standalone comparison in section 8. Product work and the rewrite of [DESIGN.md](../../DESIGN.md) start after approval. The [redesign brief](../REDESIGN_PROMPT.md) governs the scope. [SCREENS.md](SCREENS.md) is the source and contract index. [REFERENCES.md](REFERENCES.md) supplies patterns only. No reference code, copy or assets transfer.

## 1. Design thesis and signature element — The Run Track

An engineering lead should be able to point to **who dispatched the agent, what code it may touch, and what it can spend** before making a decision. A developer following the same run should be able to explain why it stopped. DevOrbyx is the governance and trust layer for AI coding agents. Put the proposed change, policy verdict and cost on the same reading path.

Build `RunTrack` once. Render one ordered list with seven stable positions, one evidence region and an optional group of simulation controls. The same layout accepts a landing example or the existing run review data. Only the adapter knows where the data came from.

**Trigger → Draft Plan → Gate 1 Intent → Approval → Sandbox → Gate 2 Outcome → PR Created**

| Stage | Evidence to expose when available | Current status inputs |
|---|---|---|
| Trigger | Actor, issue, repository, creation time | `queued` |
| Draft Plan | Proposed files, edits and estimate | `plan_generating`, `plan_generated` |
| Gate 1 Intent | Proposed scope against No-Go Zones and budget | `gate_a_checking`, documented intent rejection |
| Approval | Who can decide, waiting age, decision, reason | `awaiting_approval`, `approved`, `rejected` |
| Sandbox | Execution, tests, spend so far | `sandbox_provisioning`, `executing`, `testing`, `test_failed` |
| Gate 2 Outcome | Actual changes against approved scope, findings, actual cost | `gate_b_checking`, documented outcome rejection or rollback |
| PR Created | Opening in progress, then verified pull request number and link | `pr_opening`, `pr_opened` or supplied PR evidence |

Use `lib/runs/status-meta.ts` for the original status label. These positions organize evidence, they do not redefine execution. For `auto_rejected`, `paused_budget_exceeded`, `paused_rogue_agent_rollback`, `paused_awaiting_clarification`, `paused_conflict_handoff`, `human_takeover`, `cancelled`, `sandbox_teardown` and `completed`, keep the exact outcome above the last evidenced step. Without a known stage leave the position unspecified. Never infer seven passes from completion, a PR from teardown, an actual diff from a plan, or a rejection from an estimate. Preserve existing intervention controls and their eligibility.

| State | Visible icon and words | Token and line treatment |
|---|---|---|
| Passed | Check in circle, “Passed” | `--success` |
| Waiting for a person | Clock, “Awaiting approval” or named handoff | `--warning` |
| Blocked | Stop octagon, “Blocked” and reason | `--danger` |
| Running | Play triangle, current operation | `--text`, `aria-current="step"` |
| Inactive | Hollow circle, “Not reached” or “Unknown” for missing evidence | `--border` for separator, `--text-muted` for readable icon and text |
| Traversed path | Solid 2px connector up to the current or stopping node | `--brand-blue` (#4D85FF), graphics only. Future segments stay muted |

The line shows progress. Never extend it beyond a block or use it as ornament. Hide redundant icons and SVG from assistive technology. Keep labels visible, with the active evidence directly below the step on phones. Distinguish selected evidence from current progress with an accent outline and a separate expanded state.

**Landing.** Label the simulation as a synthetic single-workspace preview. Default to Safe change, play once after hydration, allow Pause, Resume and Replay. Four native radios in a labeled group support click, touch, arrows and Space. Changing scenario cancels prior timers, resets evidence and plays the new sequence once. Enter or Space on a reached step pauses and reveals that step's evidence. Resume continues where paused. Replay restarts only the selected case. Never move keyboard focus automatically. Announce the final verdict once via polite status. Keep the initial static sequence and summary readable without animation.

| Selection | Stop or finish | Visible proof |
|---|---|---|
| Safe change | Wait briefly at Approval, show the simulated reviewer decision, pass Gate 2 and finish at PR Created | Planned and actual path agree, cost and PR number |
| Touches a No-Go Zone | Block at Gate 1 Intent | Matching path, rule and excluded scope. No approval or execution |
| Over budget | Reach the cap during Sandbox, pause there with further execution blocked | Settled balance, attempted additional amount and cap. No Gate 2 or PR |
| Diff drifts from plan | Block at Gate 2 Outcome | Extra file beside approved path, diff and cost already incurred. No PR |

**Real runs.** Member Run Review and member `/track/[runId]` consume the existing scoped snapshot and live event stream through `RunReviewView`. Key updates by event ID, preserve tab, scroll and inspected evidence on refresh. Only follow the current step when the user has not selected another. Keep decisions on the authorized form. No simulation controls. A stale stream keeps the last known status and existing reconnect behavior.

**Initiator only.** Preserve the early server return in `app/track/[runId]/page.tsx`. Use the static summary variant of RunTrack with only the existing status and optional PR link/number, “My claim”, “Back to explore” and the existing missing-PR message. No inferred history, private labels, buttons, serialized member props, snapshots, logs, budget queries, client fetches, live hook or review mount. Other nonmembers get the existing 404. Redaction happens before rendering.

## 2. Tokens and contrast

### Color definitions

Keep the contrast-corrected `app/globals.css` values. Add the last token in both themes. These values also define the standalone prototypes.

| Token | Light | Dark | Role |
|---|---|---|---|
| `--bg` | `#FFFFFF` | `#0F1217` | Page, unraised content and popovers |
| `--surface` | `#F6F7F9` | `#171B23` | Secondary plane and hover |
| `--border` | `#E3E6EB` | `#2A303C` | Nonessential dividers |
| `--border-control` | `#868E9C` | `#697283` | Required input outlines and meter boundary |
| `--text` | `#161A22` | `#E9ECF2` | Body and headings |
| `--text-muted` | `#586173` | `#9AA4B5` | Secondary readable text |
| `--accent` | `#3451D1` | `#8B9DFF` | Primary action, selected item and focus |
| `--on-accent` | `#FFFFFF` | `#0F1217` | Content on solid accent |
| `--success` | `#0F7A55` | `#4CC38A` | Passed or confirmed |
| `--warning` | `#8F5400` | `#E5A84B` | Waiting for intervention |
| `--danger` | `#C22F45` | `#F2778A` | Block, failure or destructive confirmation |
| `--brand-blue` | `#4D85FF` | `#4D85FF` | Logo and progress graphics only |

Resolve aliases at both theme boundaries. Keep `--color-primary → --primary → --accent` and `--color-primary-foreground → --on-accent` for filled actions. Preserve legacy `--color-accent → --surface` and `--color-accent-foreground → --text` for neutral hover utilities. Raw `--accent-foreground` still means `--on-accent`. New hover code names surface/text directly. Audit existing hover, selected, focus and sidebar consumers in both themes before any alias removal.

Carry forward every other alias and chart value from [the 146-token baseline](SCREENS.md#full-appswebsrcappglobalscss-token-table) unless superseded here. Card, muted, secondary, info and sidebar use surface, popover uses bg, ring uses accent and input uses border-control. Status fills use bg as foreground. Retire landing ink and signal consumers in favor of these theme roles, then remove only unused aliases. Keep chart series distinct with labels, dashes and symbols, use neutral lines for comparisons and semantic hues only for actual states. Verify plotted marks separately. Section 5 assigns all 21 files.

### Contrast verification matrix

Python calculation on opaque sRGB definitions. For each normalized channel c use c/12.92 through 0.04045, otherwise ((c+0.055)/1.055)^2.4. Relative luminance is 0.2126R + 0.7152G + 0.0722B. Divide lighter luminance plus 0.05 by darker plus 0.05. Values below are ratios to 1 rounded to four decimals after testing at full precision. T requires 4.5 for text, U requires 3 for essential graphics and controls. Reversed pairs have identical contrast.

| Foreground | Background | Light | Dark | Result |
|---|---|---:|---:|---|
| `--border` | `--bg` | 1.2512 | 1.4175 | Light fails T and U, Dark fails T and U |
| `--border` | `--surface` | 1.1672 | 1.3031 | Light fails T and U, Dark fails T and U |
| `--border-control` | `--bg` | 3.3004 | 3.8736 | Light fails T only, Dark fails T only |
| `--border-control` | `--surface` | 3.0789 | 3.5609 | Light fails T only, Dark fails T only |
| `--text` | `--bg` | 17.4278 | 15.8550 | Pass T and U |
| `--text` | `--surface` | 16.2583 | 14.5753 | Pass T and U |
| `--text-muted` | `--bg` | 6.2271 | 7.4619 | Pass T and U |
| `--text-muted` | `--surface` | 5.8092 | 6.8596 | Pass T and U |
| `--accent` | `--bg` | 6.4741 | 7.4737 | Pass T and U |
| `--accent` | `--surface` | 6.0397 | 6.8704 | Pass T and U |
| `--success` | `--bg` | 5.3363 | 8.4706 | Pass T and U |
| `--success` | `--surface` | 4.9782 | 7.7869 | Pass T and U |
| `--warning` | `--bg` | 6.1117 | 8.9655 | Pass T and U |
| `--warning` | `--surface` | 5.7015 | 8.2419 | Pass T and U |
| `--danger` | `--bg` | 5.5462 | 6.9524 | Pass T and U |
| `--danger` | `--surface` | 5.1740 | 6.3912 | Pass T and U |
| `--brand-blue` | `--bg` | 3.4344 | 5.4633 | Light fails T only |
| `--brand-blue` | `--surface` | 3.2040 | 5.0223 | Light fails T only |
| `--on-accent` | `--accent` | 6.4741 | 7.4737 | Pass T and U |
| `--surface` | `--bg` | 1.0719 | 1.0878 | Light fails T and U, Dark fails T and U |
| `--on-accent` | `--brand-blue` | 3.4344 | 5.4633 | Light fails T only |
| `--text` | `--accent` | 2.6919 | 2.1215 | Light fails T and U, Dark fails T and U |

Thus ordinary text on a primary fill fails even for icons. Pair it with on-accent instead. The weakest intended text is success on light surface (4.9782). Control outlines pass narrowly on light surface (3.0789), so use full opacity. Surface changes and dividers alone cannot identify a control or selection. Keep graphic blue off text and button fills in both themes. Test actual compositing, zoom, focus and disabled states again in Phase 5.

### Typography, spacing and depth

Self-host only Geist Sans (`--font-geist-sans`) and Geist Mono (`--font-geist-mono`). Remove `Instrument_Serif`, its font variable, italic half-headline, serif wordmark, section and closing heading styles together. Map heading and wordmark to Sans 600. Mono is reserved for paths, identifiers, code, terminal output and diffs. Use sentence case except literal product names, acronyms, identifiers and locked test text. Tabular figures for amounts, counts and time. Use locale-aware formatting with a stable server/client timestamp, preserve exact currency precision and wrap prose at 75ch maximum.

| Proposed token | Size / line height in px | Weight and use |
|---|---|---|
| `--text-meta` | 12 / 16 | 400, timestamp or unit |
| `--text-caption` | 13 / 20 | 400 or 500, row context and code |
| `--text-ui` | 14 / 20 | 400 default, 500 controls |
| `--text-body` | 16 / 24 | 400 prose and mobile fields, 600 subheads |
| `--text-section` | 20 / 28 | 600 section heading |
| `--text-title` | 24 / 32 | 600 compact page heading |
| `--text-display` | 32 / 40 | 600 app H1 |
| `--text-hero-sm/md/lg/xl` | 40 / 44, 48 / 52, 56 / 60, 72 / 76 | 600 marketing only |

Implement in rem at a 16px root. Replace old eyebrow/lede uses with meta/body after checking consumers. Retain normal tracking, use tight only on display, normal letter spacing for code. Balance headings without clipping zoomed text.

- `--spacing` is 4px. Use 4, 8, 12, 16, 24, 32, 48, 64px for icon gaps through section breaks. Page gutters 16 at 375, 24 at 768, 32 at 1280 and above. Use 44px minimum touch targets, 36px desktop controls and 16px icons. Allow rows to grow.
- `--radius-control` 6px, `--radius-panel` 10px, `--radius-dialog` 14px. Space groups first, add a 1px border for scanning or a required control edge. No elevated static cards. `--shadow-floating → --elevation` only on floating surfaces including menus, dialogs and toasts. Light `0 4px 16px rgb(15 18 23 / 14%)`, dark `0 6px 24px rgb(0 0 0 / 36%)`.
- Set native color scheme to theme. Use a 2px accent focus-visible ring offset 2px against bg or surface, with a contrasting gap around solid buttons. Keep sticky chrome clear of anchors and focus. Honor safe areas, zoom and forced colors. Use intrinsic grid columns, min-width zero, wrapping long names and locally scrollable code.

### Motion contract

| Scope | Duration tokens | Behavior |
|---|---|---|
| App and shared controls | `--duration-press` 120ms, `--duration-menu` 160ms, `--duration-dialog` 220ms | Press feedback and number swaps at 120, menus, new live rows and diff reveal at 160, drawer/dialog at 220. Enter `cubic-bezier(0.2, 0, 0, 1)`, exit `cubic-bezier(0.4, 0, 1, 1)` |
| Marketing demonstration only | `--dur-fast` 180ms, `--dur-base` 320ms, `--dur-slow` 700ms | Evidence fade, step cadence, meter movement respectively. `--ease-out-cubic` is `cubic-bezier(0.16, 1, 0.3, 1)` |

Keep existing names, scope marketing timings to the demonstration and keep app defaults everywhere else. No global duration remap. The first step appears immediately. In the prototypes and product use the same timing. Advance every 320ms with an extra 700ms hold for the named human decision. Freeze at the first block. Under `#how-it-works` one scroll-linked walkthrough pairs intent, decision and outcome text with the selected example. Map the three passages to the corresponding evidence as they cross viewport center. Keep normal document flow, no forced scroll or second autoplay. The spend example scales its fill from the start edge to the cap, then reveals the blocked amount. Label actual versus projected values throughout.

In the app, insert live rows with a 4px translation and fade, keep focus and reading position stable. Swap final tabular numbers without counting through false values. Approve/reject shows pending, then confirmed receipt or inline failure only after the response. Expand diffs in normal flow and fade their contents. Never animate height, width, colors or layout. Only `transform` and `opacity`, including SVG wrappers. No continuous shimmer, sheen, beam, theme wipe or decorative loops.

**Navigation enhancement.** Follow the installed Next 16.3.1 App Router guide (`next/dist/docs/01-app/02-guides/view-transitions.md`) and React 19.2.8 project types. Try React View Transitions only for explicit Runs list → review and return links. Use page-level boundaries before DOM nodes, stable unique run identity only when both titles exist together, typed forward/back enter and exit (8px over 160ms), default none. A later Suspense resolution may fade independently once. No lateral slide on tabs, browser history without a type, revalidation or the persistent shell. No snapshots across permission changes or secret displays. Let the router initiate transitions. No manual browser transition call, canary dependency, type suppression or key-driven remount. If types or browser features are missing, Safari produces artifacts, or focus breaks, use immediate ordinary navigation. Retain skip target, route heading focus and return-to-row behavior regardless of animation.

Use installed `motion` 13.1.1 and `lenis` 1.3.26 only for enhanced product animation. Load scrolling support only within the marketing walkthrough if it preserves native keyboard, anchor and touch behavior. Lazy-load heavy demos and plots. With `prefers-reduced-motion: reduce` cancel timers, smooth scrolling and transition pseudo-element animations, show final verdict and meter immediately, retain manual evidence navigation and read the walkthrough as static sections. Inspect `@beui` action swaps and `@coss` menu, dialog and switch candidates against existing Base UI 1.7.0 primitives for focus, keyboard, bundle cost and token compatibility. Registry configuration alone proves no provenance. Prefer installed components, no registry code or new dependency in prototypes.

## 3. Navigation and information architecture

### Public Chrome

Use `PublicHeader` and `PublicFooter` across `/`, `/pricing`, `/explore/**`, `/developers/api`, `/status`, `/users/**` and `/legal/*`. Keep one DevOrbyx home link, How it works, Explore, Pricing, Developers, Status, theme and existing session-aware action. Collapse secondary links under “Open menu” on mobile. Footer repeats stable destinations and both legal links. Remove the dead `/#architecture` and redundant feature links. Use `/#how-it-works` cross-page and “Watch the governance loop” → `#how-it-works` on home. Keep Developers → `/developers/api`. Omit generic GitHub, GitHub App and Twitter homepages. Only publish a verified project repository URL or verified official social profile with the correct label.

Use the same governance framing for the root, landing and social previews. Set the root default title to “DevOrbyx — AI Agents Write Code. Your Team Writes the Rules.” State the three constraints explicitly. Keep the root title template `%s | DevOrbyx`, plain unbranded child titles and a single already-branded home title. Check resolved titles for pricing, profile and claim pages, including removal of legacy DevOrbit branding. Never emit “DevOrbyx | DevOrbyx”. Preserve crawl directives, sitemap, social card shape and tested metadata subject to the conflicts in section 6.

### App Shell

- `AppShell` composes one purpose-grouped `Sidebar` and `MobileNav` from `nav-config.ts`. Workspace switcher first. Review groups Overview, Approvals with waiting count and Activity. Code groups Repos and its existing connect path. Oversight groups Analytics and Security. Administration groups Settings and role-appropriate shortcuts. Approvals links to the workspace overview `#approvals`. No new inbox route.
- Slim `Header` exposes global search via the single existing `CommandMenu` and shortcut, Ask for the active repo or a permitted repo picker leading to its Ask page, notifications, theme and account. Do not invent a workspace AI endpoint. Mobile keeps workspace identity, menu, approvals and labeled search visible. Minimal `Footer` retains existing support/legal destinations. Preserve ReportIssueButton, cookie controls and providers.
- `RepoSubnav` keeps Overview, Issues, Runs, Remediations, Dependencies, Chat, Ask, Code, Analytics, Secrets and Settings with descendant matching. Preserve the separate chat history landmark. `AnalyticsHeader` links overview, DORA, quality and ROI. Wrap or disclose overflow links on small screens without hiding the current destination.
- `SettingsShell` uses grouped rail and equivalent labeled mobile select. Workspace groups general, team and GitHub. Policy groups guardrails, custom rules and network access. Spend groups billing, costs, budgets and provider keys. Access groups SSO, SCIM and organization API keys. Evidence groups audit logs, export, streaming, webhooks and data. Keep personal profile, privacy and tokens in a separate account scope. Keep `AdminHeader` inside the super-admin layout only.
- `/dashboard/[slug]/security` shows posture. `/dashboard/[slug]/settings/security` is owner-only network access. Link `/dashboard/[slug]/settings/security/rules` directly for maintainers and owners, pending owner confirmation. Preserve member read access and maintainer management on the child. Never put the parent's role check in a shared layout.
- Keep the root layout's single `<main>` and focusable `#workspace-content`. Remove nested mains in `approve/[token]`, `reject/[token]`, `invites/[token]`, `dashboard/new`, `dashboard/github/install`, `developers/api`, `pricing`, `users/[username]`, `legal/*` (both documents), `settings/layout.tsx`, `settings/privacy` and `track/[runId]`. Use sections or divs with one page H1. Global error supplies its own document and main.

### Route tree and redirect map

Braces enumerate siblings. A branch with its own page is marked “index”. Section 6 expands every leaf to its full path.

```text
/  index
  pricing   developers/api   status   users/[username]
  explore  index
    [repoId]
  legal/{privacy,terms}   legal-consent   sign-in
  invites/[token]   approve/[token]   reject/[token]   track/[runId]
  network-denied   too-many-requests
  onboarding  index (completed workspace -> /dashboard/[slug])
  settings  index -> /settings/profile
    profile   privacy   tokens
  admin  index -> /admin/overview
    features   overview
  dashboard  index -> first membership /dashboard/[slug] or /onboarding
    settings/privacy -> /settings/privacy
    github/install   new
    [slug]  index
      onboarding  index and [step] (completed -> /dashboard/[slug])
      welcome   activity   security
      analytics  index
        dora   quality   roi
      settings  index
        audit   audit-logs   audit-streaming   billing   budgets   costs   data
        developer/api-keys   github   guardrails   keys   scim   sso   team   webhooks
        security  index
          rules
      repos  index (new, 1B)
        connect
        [repoId]  index
          analytics   ask   code   dependencies   remediations   secrets
          chat  index and [sessionId]
          issues  index and [issueId]
          runs  index and [runId]
          settings  index
            guardrails -> same repo /settings?tab=guardrails
  ui-preview/  index (new, Foundation, production notFound())
```

Keep proxy order and responses. Rate limit and network denial rewrite pages to 429 and 403 respectively. Maintenance redirects nonexempt traffic to `/status`. Preserve API response behavior. Signed-in guests at home/sign-in go to `/dashboard`. Dashboard, consent, admin and onboarding require sign-in with existing local callbacks. Personal settings and claim tracking retain their own sign-in callbacks. Dashboard consent redirects to `/legal-consent` then returns via the existing validated destination. Keep all server rechecks, installation authority, token purpose, expiry and email checks.

Preserve successful invite acceptance and organization creation → the target workspace, workspace setup completion → its overview, self-serve completion → the existing dashboard URL with the onboarding completion query, self-removal → dashboard, self-demotion → workspace, and disconnect → the new repo index. Missing workspace → 404, missing membership → dashboard. Incomplete setup substitutes OnboardingView before slug children. Maintain existing 404s for inaccessible resources, sessions and admin routes. Under workspace settings preserve lower-role redirects from general, costs, data and GitHub to overview, from audit, audit logs, streaming, developer keys, network, SCIM, SSO and webhooks to settings, and from budgets and provider keys to costs (which can redirect again). Keep analytics denial branches and direct links intact. Menu visibility never grants access.

## 4. ASCII wireframes

Desktop at 1440px. Left-align text and right-align comparable numbers. Keep DOM order through all breakpoints. Below 1280 collapse optional context columns, at 768 use compact navigation and below 768 use stacked rows. Section 8 tests two compositions of the same hierarchy.

### Landing

```text
DevOrbyx       How it works    Explore    Pricing    Developers    Status      Start building
AI agents write code. Your team writes the rules.                  [Start building] [Watch...]
Who may dispatch, what may change and how much it may cost.
Synthetic preview    (Safe change) (Touches a No-Go Zone) (Over budget) (Diff drifts from plan)
Trigger -- Draft Plan -- Gate 1 Intent -- Approval -- Sandbox -- Gate 2 Outcome -- PR Created
[Pause] [Replay]     Selected gate | rule | proposed file | observed diff | cost
#how-it-works        Intent / decision / outcome     | scroll-linked evidence
Spend example        [======================| cap]  | additional execution blocked
Policy events        Filter   Simulate              | before / after
Plans and pricing    FAQ    Join waitlist           | public footer
```

375px — Stack headline, action, watch link, wrapping two-by-two scenario controls and vertical track. Put proof under the active node, then walkthrough, labeled meter, policy table, plans, FAQ, waitlist and footer. Keep both existing waitlist placements.

### Dashboard Overview

```text
Workspace    | Search / Commands                                  Ask    Account
Overview     | Workspace name
Approvals    | [One sentence describing what is waiting and what is running.]
Activity     | 1  Approvals waiting       Repo / proposal    Reviewer   Age    Review
Repos        |                            Scope / reason               Estimate
Analytics    | 2  Runs in progress        Run / repo         Stage      Next   Elapsed
Security     | 3  Spend against cap       Period [=========|] Spent     Cap    Left
Settings     | 4  Blocked actions         Repo / rule        Gate       Age    Evidence
             | 5  Recent activity         Date / actor       Event             Open run
             | Activated repositories     Existing metrics and top repositories
```

375px — Menu, workspace, approvals and search share the first row. Sentence wraps, queue precedes all measures. Each item stacks identity, reason, age, cost and Review. Keep the five sections in order. Never pin a decision over the next row.

### List / Table

```text
Workspace / Repos or repository / Runs                              [Connect or Start run]
All (count)   Active (count)   Waiting (count)      Search     Filter     Sort
Identity / title                     Status          Last change        Cost      Actions
owner/repo or run ID                 Stage           Actor / age        Amount    Open  ...
Reason or ingestion detail           Next action
Showing range and scope                                           Previous    Next
```

375px — Wrap counted scopes and filters, keep search full width. Two-line identity with labeled state, amount and age below. Preserve primary link and named overflow trigger. Counts, sort and local search explicitly state “on this page” for partial sets. Only show supported scopes and fields.

### Detail

```text
Breadcrumb / owner / object                                  [Primary action]
Name and status             context links / repo subnav where applicable
Main evidence (two thirds)                         | Context (one third)
Repo failures / issue description / public issues  | Repository, owner, dates
Profile contributions / dated activity             | Real counts and source
Next related item                                  | Permitted related links
```

375px — Identity, eligibility and action precede evidence. Fold secondary details into named sections. Keep public navigation distinct from workspace membership. Profiles never get a synthetic score.

### Run Review

```text
Repository / Runs / Run Review                  ID   Status   Last event   PR link
Trigger -- Draft Plan -- Gate 1 Intent -- Approval -- Sandbox -- Gate 2 Outcome -- PR Created
Run detail views                                 | Decision
Before / approved scope    After / observed diff  | Policy, path and reason
Changed file and source evidence                 | Estimate, spend, remaining budget
Tests / activity / snapshots                     | [Approve plan] [Reject] when allowed
```

375px — Status and vertical track, policy reason, before/after, risk, cost, then permitted decision and activity. Keep code scroll local. Claim-only viewers see just the restricted summary in section 1. No action bar for read-only roles.

### Settings

```text
Workspace / Settings / Current section
Grouped rail          | Section heading                 Scope and role
Workspace             | Description and impact
Policy                | Label   [Control]               Inline feedback
Spend                 | [Save changes]                  Current result
Access                | Enterprise requirement and eligible billing link when gated
Evidence              | Separate destructive action and confirmation
```

375px — Replace rail with a labeled section picker carrying the same options. Stack labels, controls, feedback and action. One non-billing frame serves policy, access and evidence. Preserve existing billing return banners. Explain plan eligibility without presenting an inoperable form.

### Auth and token flows

```text
Back to site                                                        Theme
                     +--------------------------------------+
                     | Sign-in / invite / decision / setup  |
                     | Account, purpose, scope and expiry   |
                     | Plan, reason or consent when needed  |
                     | Inline alert or receipt              |
                     | [Single eligible action]             |
                     +--------------------------------------+
```

375px — Flat 16px gutters, natural height, full-width action above safe area, no glass or gradients. Keep wrong-account, expired, consumed, invalid and signed-out states distinct where supplied. Preserve separate onboarding step schemes.

### Error and recovery

```text
Existing shell if available             (global error supplies the whole document)
Status and one plain heading
What failed / network instructions / time until retry
[Retry when supported]     [Existing safe return]            Support if verified
```

375px — Keep heading, next step, timer and recovery controls in flow. Route `error.tsx` uses reset, `global-error.tsx` reloads independently, `not-found.tsx` offers safe navigation. Keep `/network-denied` instructions and `/too-many-requests` retry behavior. Known bug — `retryAfter=0` becomes 60 via the server's falsy fallback while the client accepts zero. Record the hydration risk, include both states in preview and defer the parser change to a separately authorized bug fix.

## 5. Component inventory and consolidation

The [section 4 inventory](SCREENS.md#4-component-inventory) covers 251 shared files plus local helpers. Compose existing `components/ui` primitives first. Props here describe the view contract, preserving existing public signatures through adapters. Each row gives **hover / focus / disabled** then **loading / empty / error / success** in that order. “Static” means no hit area, focus stop or disabled behavior on the container. “Absent” renders nothing. Children retain their own interaction contracts. Motion codes P, M and D mean 120, 160 and 220ms from section 2. “Still” means no transition.

All controls use native semantics where available, visible names or object-specific aria-labels, focus-visible rings, keyboard activation and disabled action suppression. Link destinations remain links. Use descriptive labels and names, appropriate type, autocomplete and input mode, allow paste, connect errors with `aria-describedby` and focus the first invalid field. Reserve geometry and mark busy regions. Announce confirmations politely, actionable errors once, and keep drafts through recoverable failures. Dialogs trap focus, close on Escape where allowed and restore the trigger. No shortcut while typing unless required by an existing control.

### Controls and overlays

| Component, props and variants | Hover / Focus / Disabled | Loading / Empty / Error / Success | Motion and accessibility | Reuse and load boundary |
|---|---|---|---|---|
| Button — label, type, busy, onPress, primary/secondary/destructive/icon | Emphasis / ring / locked with reason | Busy verb / omit missing action / inline retry / past-tense verb | P, native button, Enter and Space | ui/button and motion/action-swap across forms |
| Input — name, label, value, hint, text/email/search/textarea | Strong edge / ring / readonly or locked | Keep value / hint / invalid description / accepted value | Still, linked label, native editing | ui/input, label, textarea, waitlist and code path |
| Select — options, value, change, native/custom | Highlight option / ring / skip disabled | Busy list / no options / retry options / chosen label | M, native or combobox/listbox, arrows, Escape | ui/select, report range and settings picker |
| Checkbox — checked, mixed, label, change | Emphasize label / ring / locked | Hold / unchecked / group error / check | P, Space, mixed state, clickable label | ui/checkbox, consent and policy forms |
| Switch — checked, label, change, preference/flag | Thumb emphasis / ring / explain lock | Lock pending / off / restore and explain / synced | P transform, switch, aria-checked, Space | ui/switch, feature-toggle-switch and preferences |
| Tabs — items, selected, ids, manual/automatic | Underline / roving ring / skip | Busy panel / empty panel / panel retry / selected panel | P, tablist, arrows, Home/End, aria-controls and labelled panel | ui/tabs, review and repo settings. Route links stay nav |
| Dialog — title, open, trigger, form/inspection | Trigger emphasis / trap / trigger locked | Reserve body / instructions / retain input / close with receipt | D, named dialog and description | ui/dialog, invites, metadata, key/token generation. Load bodies on open, isolate one-time secrets |
| AlertDialog — subject, consequence, confirm, cancel | Trigger emphasis / Cancel first / block repeats | Pending confirm / omit invalid target / retry in place / close and restore | D, alertdialog, explicit confirmation | ui/alert-dialog, revoke-token, repo-deactivate and danger zones |
| Sheet — title, open, side, detail/navigation | Trigger emphasis / trap / lock trigger | Shaped rows / no detail / retry / content | D, modal dialog, close button, contained scroll | ui/sheet, violation-detail, delivery-logs and MobileNav. Defer details |
| Popover — anchor, content, information/filter | Trigger highlight / enter content / unavailable | Reserve / absent / retry / applied | M, expanded trigger, Escape returns | ui/popover, provenance and filters. Lazy provenance |
| Tooltip — trigger, description, side | Show / same on focus / use adjacent help | Absent / absent / inline help / description | M, tooltip, describedby, Escape, no essential hover-only text | ui/tooltip on compact controls |
| CommandMenu — open, session, groups, query, search/Ask | Highlight / input then active item / omit denied | Busy results / no matches / retry partial / navigate | M, named dialog and combobox, Ctrl/Meta+K, arrows, Enter, Escape | ui/command and layout/command-menu*. One listener, import content and fetch only on demand |
| OverflowMenu — object, items, row/page | Highlight / roving / skip unavailable | Busy trigger / absent / keep context / close | M, named menu button, arrows, Enter, Escape | Shared menu over existing primitives for active-repos, findings and audit rows |
| FilterBar — query, scopes, counts, sort, compact/full | Highlight / ring / lock dependent filters | Preserve query / clear filters / retry / result count | P, search landmark, pressed scopes, keyboard sort | repo-connect-filters, runs-list, analytics-controls and activity-feed |
| Toast — id, message, action, confirmation/failure | Pause timeout / pause / lock pending action | Progress / absent / persistent recovery / receipt | M, status or urgent alert, labeled dismiss | ui/toast and audit/settings-feedback. One existing host |

### Data, feedback and shell

| Component, props and variants | Hover / Focus / Disabled | Loading / Empty / Error / Success | Motion and accessibility | Reuse and load boundary |
|---|---|---|---|---|
| Table / DataTable — caption, columns, rows, sort, page, static/interactive | Row surface / link ring / lock actions | Row skeleton / clear or create / retry body / results | Still, table, scope, aria-sort and native links | ui/table, ui/data-table, audit/settings-table, admin-table, secrets and vulnerability-table. Defer interactive sorting where needed |
| ListRow — identity, href, status, meta, action, compact/stacked | Underline / link ring / plain text | Two lines / parent empty / row warning / updated | M on insert, list item, separate menu button | Activity, recent-activity-list, ci-failures and pending-invites |
| Badge / StatusBadge — label, icon, tone, neutral/state | Static | Pending label / Unknown / named failure / named pass | Still, readable text, hidden duplicate icon | ui/badge, repo-connect-status, repo-status, run-status and role badges retain status mappings |
| Skeleton — shape, label, rows, line/table/panel | Static | Reserved shape / hand off / hand off / replace | Still, one parent status and hidden shapes | ui/skeleton, chart-loading, table-skeleton, billing/security and overview placeholders |
| EmptyState — title, reason, action, first-use/filtered | Action underline / ring / omit denied action | Skeleton / guidance / ErrorState / replace | Still, heading and one reachable action | ui/empty-state for overview, chat and audit |
| ErrorState — heading, detail, reset, inline/page | Retry emphasis / ring / lock retry | Retrying / safe fallback / actionable message / restore | Still, alert and named recovery | errors/error-state, billing/security errors, audit feedback. Global fallback independent |
| PageHeader — title, crumb, description, action, compact/full | Crumb underline / ring / omit denied | Reserve action / title only / local alert / current title | Still, H1, named Breadcrumb nav | admin-page-heading, org-overview-frame and duplicate repo headings |
| KpiStrip / Metric — label, value, unit, period, comparison, compact/report | Static | Reserved digits / no sample / unavailable / formatted result | P swap, dl, tabular labels and numbers | org-overview-metrics, admin kpi-cards, org/dora/quality/roi KPIs, stats-cards, stats-grid. Plots separate |
| SpendCapMeter — spent, cap, period, scope, proposed, actual/demo | Static | Reserve bar / cap unset / unavailable / headroom or exceeded | M or demo slow, labeled meter and exact text, accessible excess | budget-spend-progress, usage-card, review estimate and overview. No chart dependency |
| RunTrack — mode, steps, current, selected, events, simulation/member/summary | Evidence emphasis / ring / unreachable step static | Stage skeleton / no evidence / last known status / verdict | Section 1, ordered list, labeled buttons, polite result | hero, governance-loop, run-review-overview and track. Static core, separate demo and member subscriptions |
| ApprovalQueue — rows, scope, selected, list/split | Row surface / Review ring / omit unauthorized decisions | Row skeleton / no waiting in scope / retry / review link | M on change, named list and count, preserve focus | org-overview-view and run links. Reuse run-decision-form only in review |
| DiffEvidence — path, before, after, policy, cost, proposed/actual | Toggle underline / ring / no toggle if absent | Reserve hunk / no diff supplied / show reason / marked lines | M, disclosure, pre/code, explicit added/removed labels | run-review-plan, review activity, policy-showcase and snapshots. Defer large viewer |
| CodeBlock / Viewer — path, ref, source, language, plain/interactive | Copy emphasis / ring / lock unavailable | Reserve lines / empty file / binary or truncated notice / source | Still, named scroll region, keyboard copy feedback | interactive-viewer, chat-markdown, policy-terminal. Lazy highlight, markdown, Swagger separately |
| PublicHeader — links, session, theme, wide/compact | Underline / ring / omit unavailable | Stable account slot / guest / sign-in fallback / account | M mobile menu, named navigation, aria-current | landing/nav and marketing-header, preserve tested exports |
| PublicFooter — links, legal, verified social, wide/stack | Underline / ring / omit unverified | Static links / omit group / keep safe links / destinations | Still, labeled footer navigation | landing/footer, marketing-footer and repeated legal links |
| AppShell — scope, nav, count, children, workspace/personal/admin | Highlight / skip and ring / filter by role | Stable shell / onboarding branch / parent fallback / workspace | D mobile, named nav and focusable content | layout header, sidebar, mobile-nav, footer, repo-subnav, analytics-header, admin-header. Defer menu |
| SettingsShell — scope, groups, current, entitlement, rail/picker | Underline / ring / explanatory lock | Matched frame / setup / retry section / saved state | M picker, navigation, current link, labeled select | billing-settings-frame, audit/settings-screen, SSO/SCIM headings, user-nav and repeated account tabs |

Keep approval and rejection clients distinct behind a common feedback frame. Share chat composer styling while preserving one-off versus session history. Share plan presentation and FAQ disclosure styling while preserving different plan data, destinations and questions. Share step indicators across onboarding flows without combining their state machines. For a zero cap, show the recorded policy meaning explicitly and never divide by zero. Keep negative headroom visible as overage and clamp only the visual fill.

### Color cleanup by owner

The 120 matches in 21 files include valid token definitions, comments and email markup. Paths below are relative to `apps/web/src/`. These are cleanup batches, with Wave 3 reserved for non-product email follow-up. Phase 4 has only two parallel screen waves.

| Owner and timing | File | Matches | Disposition |
|---|---|---:|---|
| Wave 1 prerequisite, Foundation | `app/globals.css` | 24 | Preserve paired definitions, remove stale color comments, add brand token |
| Wave 1 prerequisite, Foundation | `components/motion/theme-toggle.tsx` | 1 | Retire mask and slat transition |
| Wave 1 prerequisite, Foundation | `components/motion/infinite-grid-integration.tsx` | 1 | Replace glass with surface or retire after caller check |
| Wave 1A | `styles/swagger-theme.css` | 22 | Map scoped viewer background, method, syntax, focus and edge overrides to theme tokens in both modes |
| Wave 2A | `components/analytics/security-trend-chart-plot.tsx` | 6 | Remove gradient stops, use labeled token strokes |
| Wave 2A | `components/analytics/approval-rate-chart-plot.tsx` | 1 | Token stroke and direct label |
| Wave 2B | `app/invites/[token]/page.tsx` | 6 | Auth frame |
| Wave 2B | `app/approve/[token]/page.tsx` | 4 | Decision frame |
| Wave 2B | `app/approve/[token]/approval-client.tsx` | 1 | Action feedback |
| Wave 2B | `app/reject/[token]/page.tsx` | 4 | Decision frame |
| Wave 2B | `app/reject/[token]/rejection-client.tsx` | 2 | Field and feedback |
| Wave 2B | `app/dashboard/new/new-org-card.tsx` | 3 | Flat panel |
| Wave 2B | `app/dashboard/new/page.tsx` | 3 | Page background |
| Wave 2B | `app/dashboard/[slug]/welcome/page.tsx` | 2 | Welcome surface |
| Wave 2B | `components/onboarding/onboarding-view.tsx` | 4 | Shell and stepper |
| Wave 2B | `components/onboarding/self-serve/wizard.tsx` | 3 | Wizard shell |
| Wave 2B | `components/onboarding/step-welcome.tsx` | 1 | Step surface |
| Wave 2B | `components/onboarding/step-activate-repo.tsx` | 1 | Step surface |
| Wave 2B | `components/onboarding/step-finish.tsx` | 1 | Step surface |
| Wave 2B | `components/onboarding/step-first-interaction.tsx` | 1 | Step surface |
| Wave 3, separate email owner | `lib/email.ts` | 29 | Inventory inline email colors separately. If approved, resolve named palette constants to inline values for mail clients. No email edits in screen PRs |

Recount matches by file and classify definitions separately at review. `apps/web/src/styles/swagger-theme.css` belongs to the API page. `apps/web/src/lib/email.ts` remains outside the UI change set.

### Rendering, preview and audit contract

1. Split direct-query pages into server loaders and their real typed views. Retain authentication, ownership, query constraints, limits, redirects and notFound before passing minimal allowed props. Never serialize secrets or unauthorized evidence. Keep server-rendered headings, links and initial track markup. Use local client islands for interactions. After gates, start independent reads together, stream independent slow regions under matched Suspense fallbacks and preserve existing client request ordering where behavior depends on it.
2. Import components directly. Defer Recharts plot modules, Swagger, large diff and markdown renderers, dialog bodies and below-fold demonstrations until visible or requested. Keep required text and summaries immediately available. Use stable keys and reserved dimensions. For long lists retain pagination and consider content visibility without losing keyboard access.
3. Foundation creates `apps/web/src/app/ui-preview/page.tsx`. Return `notFound()` in production before importing any gallery fixture. In development select a registered screen, state and role via query parameters. A local manifest maps stable IDs to real views and deterministic fixtures. Collocate additions with each owning screen, integrate the shared manifest serially. Mock client fetches, actions, clocks, events and session data only in preview. Reject unmatched requests, prevent writes and avoid live loaders or a database. Show redirects as source/target records in the gallery only.
4. Register loading, empty, error and populated/success for every view, plus restricted, partial, stale, pending, long unbroken names, huge amounts, zero items and 200 rows. Exercise both track visibility branches, owner/maintainer/member, insufficient plan, invalid tokens and all simulator stops. Static and redirect variants illustrate enclosing boundaries, never add artificial runtime states.
5. `apps/web/scripts/ui-audit.ts` uses installed Playwright 1.62.1. Enumerate manifest × states × **375, 768, 1280, 1440px × light and dark**. Set theme before capture, use fixed clock and seeded responses, wait for fonts and a deterministic state-ready marker including intentional loading. Record a full-page image and viewport image keyed by screen/state/width/theme. Check document scroll width against viewport, report offending selectors and rectangles, allow local code scroll only. Collect page errors, console errors and hydration warnings before navigation.
6. Resolve same-origin anchors, fragments, query links and parameterized paths against fixture bindings and the route manifest, follow safe local preview equivalents and flag missing anchors, loops or absent routes. Do not execute mutations, external links or protected loaders. Record service-dependent links as unverified. Emit a machine-readable report and nonzero exit on missing captures, broken internal links, page overflow or console/hydration failures. Reviewer checks keyboard order, focus return, accessible names, both motion modes, contrast and load-to-content shifts manually.

## 6. Screen-by-screen specification

Each row identifies an exact route and source file, layout and change, primary action, and four states in **loading / empty / error / success** order. Empty includes a valid initial or no-selection state. Success means populated for read-only views. Redirects use the existing parent and destination states with no interstitial UI. A service named in the last column is explicitly **unverified without live service**. “Static” still needs visual QA. Each wave excludes all special files and shared modules assigned separately in section 9. All screens are unchecked.

### Test contract key

Every row inherits **Base** from [SCREENS.md section 5](SCREENS.md#test-contracts-to-preserve). Search tests again before editing each component. Preserve names, IDs, roles, heading order, selectors, shortcuts, endpoint behavior, gates and imports. Record risks in `docs/agent/redesign/TEST_NOTES.md` through its dedicated owner. Never weaken or bypass an assertion.

| Key | Contracts in addition to Base |
|---|---|
| Base | One main and one page H1 where rendered, keyboard focus, labeled controls, `aria-labelledby`, existing time range select and Run tablist where used. No new test assertion implied by an unlisted page |
| Public | DevOrbyx home, Open menu, Developers, Pricing, Status, Start building, legal and status hrefs. Keep Nav/Footer exports as adapters |
| Home | Exact H1 in section 8, Now in early access, both plan links, five independent closed FAQs, two waitlist-form and Email address inputs, waitlist-success inside status, Policy events table, Blocked and Simulate controls, polite event count and SEO contracts |
| Auth | Welcome back H1, Back to site, Continue with GitHub, G shortcut, alert and github-auth-error described-by |
| W | Dashboard main, Skip to main content and focus on `#workspace-content`, workspace H1, Breadcrumb navigation and Billing Org link where present |
| Overview | overview-loading, overview-stats and existing stat IDs, overview-activated-repos, overview-recent-runs, overview-top-repos and overview-error |
| Runs | Issues heading, start-run-button, start-run-wizard, run-title-input, wizard-next, issue-search-input, wizard-start, run-cost-estimate, Run Review H1, run-decision-form, live-activity-indicator with `bg-emerald-500` hook and run-pr-link. Preserve hook while rendering via state tokens |
| Review | Run detail views tablist with selected tab and linked panel IDs, Loading activity busy, Loading run details status, Run details could not be loaded alert, testing-section, test output, Awaiting approval, Context Snapshots, My claim and restricted query/prop exclusions |
| Chat | Chat history complementary landmark and Start a conversation heading |
| Connect | repo-connect-container, `active-repo-row-${repoId}` and Disconnect billing-org/sample-repo button |
| Explore | explore-grid links and Next page |
| Setup | step-org-name-input, Create an organization for GitHub heading and installation authority alert |
| Team | Invite Member button and dialog, Email address label |
| Billing | Billing & Subscription heading and Upgrade to Pro |
| Settings | W plus Delete all organization data? alertdialog, Create Custom Guardrail dialog and Enforcement Severity group where applicable |
| Admin | Admin navigation landmark and single H1 |
| Status | System Status heading and Services region |
| Profile | Issues solved, PRs merged, AI-assisted PRs merged, Runs triggered, no score |

**Conflicting literals.** `landing-redesign.test.ts` and `landing-page-seo.test.ts` explicitly assert that Watch goes to `/developers/api`. The brief requires `#how-it-works`. SEO tests also compare a branded pricing title, the exact home metadata including share image path, and “autonomous AI” in root copy. Use “Control who can dispatch autonomous AI coding agents, what code they can touch and what they can spend” in the root description, preserve share metadata where possible and distinguish social preview files from the removed on-page beam. Keep the H1 text unchanged. Obtain explicit reconciliation of incompatible assertions before landing those product edits. Keep coverage for both destinations and resolved title uniqueness. No hidden duplicate links or test changes in this plan.

### Data limits for the overview and lists

`dashboard/[slug]/page.tsx` supplies at most ten recent active-repo runs and twenty activated repositories. Count `awaiting_approval` within those runs, oldest first by supplied creation time, labeled “created” unless a decision timestamp exists. Give the sidebar count the same scope and accessible description. Show it only when that workspace's data is available, otherwise keep the link without a number. Separate ongoing work from waits and confirmed blocks. Retain recent runs, metrics and top repos even on partial failure. Never label aggregate violations as blocked actions. Use the run link when evidence is available only in review. Map confirmed auto-rejections and evidenced policy stops to Blocked actions. Keep ordinary cancellations and unrelated test failures out of the policy count. If no reason is supplied, display the exact status and “Open run” without attributing a rule.

`metrics?days=30` provides monthly run spend, not a matching cap. Pair cap and settled spend only when the same authorized billing scope and period are supplied. Otherwise show existing spend with “Cap unavailable” and the permitted costs or budgets link. Hide unauthorized fields. Do not extrapolate reviewers, costs, reasons, diffs or global counts from limited rows. Preview demonstrates the fully populated design. Preserve server filters, pagination and existing query strings. For the new repository index reuse the authorized repository source, show active repositories, and scope local filters to loaded data. No new API.

M means maintainer or owner, O means owner. Permissions below qualify actions unless a page gate is named. Section 3 governs redirects.

### Foundation

| Route and source | Layout and changes | Primary action | Loading / Empty / Error / Success | Contracts | Unverified without live service |
|---|---|---|---|---|---|
| `/ui-preview/`<br>`apps/web/src/app/ui-preview/page.tsx` | List and view canvas, development only, production 404 | Choose view and state | Frame skeleton / select screen / unknown fixture report / real view with seeded props | Base and selected keys | Static, production guard requires later verification |

### Wave 1A

| Route and source | Layout and changes | Primary action | Loading / Empty / Error / Success | Contracts | Unverified without live service |
|---|---|---|---|---|---|
| `/`<br>`apps/web/src/app/page.tsx` | Landing, replace beams with RunTrack and working watch anchor | Start building, retain Join waitlist | Static track / untouched email / inline submission retry / waitlist receipt | Public, Home | Waitlist, session |
| `/pricing`<br>`apps/web/src/app/pricing/page.tsx` | Detail, align plan comparison, billing toggle and FAQ with landing | Choose plan | Reserve comparison / default period / retain plan on failure / plan-specific sign-in or contact | Public, Home pricing and SEO | Sales, sign-in |
| `/sign-in`<br>`apps/web/src/app/sign-in/page.tsx` | Auth, flat GitHub handoff with visible shortcut | Continue with GitHub | Pending provider / signed out / described alert / existing callback | Auth | GitHub OAuth |
| `/explore`<br>`apps/web/src/app/explore/page.tsx` | List, public search and reachable pagination | Find repository | Grid skeleton / clear query / retry search / linked public repos | Public, Explore | DB |
| `/explore/[repoId]`<br>`apps/web/src/app/explore/[repoId]/page.tsx` | Detail, foreground issue eligibility and separate member links | Claim issue | Issue rows / no open issues / claim error or 404 / existing claim handoff | Public, Explore, Review claim | DB, identity, claim |
| `/developers/api`<br>`apps/web/src/app/developers/api/page.tsx` | Detail, auth guide before deferred Swagger, themed viewer | Inspect endpoint | Viewer skeleton / no matching operation / retry spec load / operation details | Public | OpenAPI delivery |
| `/status`<br>`apps/web/src/app/status/page.tsx` | Detail, plain maintenance summary and grouped services | Inspect services | Status lines / no service entries / status unavailable / named service states | Public, Status | Maintenance and provider |
| `/users/[username]`<br>`apps/web/src/app/users/[username]/page.tsx` | Detail, contribution list with four labeled counts and dated events | Read activity | Profile skeleton / no contributions / missing user 404 / public history | Public, Profile | DB |

### Wave 1B

| Route and source | Layout and changes | Primary action | Loading / Empty / Error / Success | Contracts | Unverified without live service |
|---|---|---|---|---|---|
| `/dashboard`<br>`apps/web/src/app/dashboard/page.tsx` | Redirect, preserve first membership resolution | Continue to workspace | Dashboard boundary / onboarding / dashboard error / first workspace | W, Setup | Session, DB |
| `/dashboard/[slug]`<br>`apps/web/src/app/dashboard/[slug]/page.tsx` | Overview, five sections in order, retain all existing repository and metric links | Review waiting run | Queue and metric skeleton / connect or no waits / metrics alert with usable rows / scoped triage | W, Overview, Runs | DB, metrics |
| `/dashboard/[slug]/repos`<br>`apps/web/src/app/dashboard/[slug]/repos/page.tsx` | List, new active repo index for Sidebar and post-disconnect return, counted ingestion scopes, search and sort | Open repository | Row skeleton / connect if eligible / retry list / linked repo rows | W, Overview, Connect entry points | DB, GitHub sync |
| `/dashboard/[slug]/repos/connect`<br>`apps/web/src/app/dashboard/[slug]/repos/connect/page.tsx` | List, preserve active and available tabs, separate installation and pipeline states | Activate repository (M) | Pipeline skeleton / no available repos / permissions or sync retry / active row | W, Connect | GitHub, repos API |
| `/dashboard/[slug]/repos/[repoId]`<br>`apps/web/src/app/dashboard/[slug]/repos/[repoId]/page.tsx` | Detail, prioritize failures then issues and recent runs under one subnav | Inspect failure or run | Health skeleton / no failures / retry details / linked evidence | W, Runs | DB, CI |
| `/dashboard/[slug]/repos/[repoId]/issues`<br>`apps/web/src/app/dashboard/[slug]/repos/[repoId]/issues/page.tsx` | List, remove duplicate crumb, keep issue filters | Open issue | Issue rows / clear filters / retry list / linked matches | W, Runs | DB |
| `/dashboard/[slug]/repos/[repoId]/issues/[issueId]`<br>`apps/web/src/app/dashboard/[slug]/repos/[repoId]/issues/[issueId]/page.tsx` | Detail, explain eligibility for open named issues and DECIDER_FREE_ROLES | Generate plan when allowed | Issue skeleton / no description / missing issue or action error / generated plan handoff | W, Runs | DB, plan service |
| `/dashboard/[slug]/repos/[repoId]/runs`<br>`apps/web/src/app/dashboard/[slug]/repos/[repoId]/runs/page.tsx` | List, counted status scopes and separate wizard, active repo contributor+ start | Start or inspect run | Run rows / clear status or start / retry history / paged history | W, Runs | DB, run service |
| `/dashboard/[slug]/repos/[repoId]/runs/[runId]`<br>`apps/web/src/app/dashboard/[slug]/repos/[repoId]/runs/[runId]/page.tsx` | Run Review, live track, policy evidence and cost beside role-gated interventions | Review plan, decide when eligible | Detail status / no events yet / existing alert and reset / updated verdict and PR if available | W, Runs, Review | DB, events, agent, GitHub |
| `/dashboard/[slug]/repos/[repoId]/analytics`<br>`apps/web/src/app/dashboard/[slug]/repos/[repoId]/analytics/page.tsx` | Detail, time window and summary precede deferred plots | Change time range | Plot skeleton / no samples / retry metrics / scoped trends | W, Base range | Metrics API |
| `/dashboard/[slug]/repos/[repoId]/ask`<br>`apps/web/src/app/dashboard/[slug]/repos/[repoId]/ask/page.tsx` | Detail, distinguish one-off question from saved chat | Send question | Pending answer / question guidance / preserve draft and retry / answer with source if supplied | W, Base | Chat service |
| `/dashboard/[slug]/repos/[repoId]/chat`<br>`apps/web/src/app/dashboard/[slug]/repos/[repoId]/chat/page.tsx` | Detail, history alongside clear new thread entry | Start conversation | History skeleton / first prompt / creation alert / session opens | W, Chat | DB, chat |
| `/dashboard/[slug]/repos/[repoId]/chat/[sessionId]`<br>`apps/web/src/app/dashboard/[slug]/repos/[repoId]/chat/[sessionId]/page.tsx` | Detail, collapse history on mobile, preserve session ownership | Continue thread | Message skeleton / no messages / retry send or missing session / appended reply | W, Chat | DB, chat |
| `/dashboard/[slug]/repos/[repoId]/code`<br>`apps/web/src/app/dashboard/[slug]/repos/[repoId]/code/page.tsx` | Detail, flexible path and ref controls, local code scroll | Load path | Code lines / choose file / binary, truncated or fetch notice / file contents | W, Base | GitHub |
| `/dashboard/[slug]/repos/[repoId]/dependencies`<br>`apps/web/src/app/dashboard/[slug]/repos/[repoId]/dependencies/page.tsx` | List, sentence-case severity, shared finding menu | Triage vulnerability (contributor+) | Finding rows / clear scope / update error / changed disposition | W, Base | DB, findings |
| `/dashboard/[slug]/repos/[repoId]/secrets`<br>`apps/web/src/app/dashboard/[slug]/repos/[repoId]/secrets/page.tsx` | List, align findings and hide sensitive values as today | Triage secret (M) | Redacted rows / no findings / retry update / disposition confirmed | W, Base | DB, findings |
| `/dashboard/[slug]/repos/[repoId]/remediations`<br>`apps/web/src/app/dashboard/[slug]/repos/[repoId]/remediations/page.tsx` | List, remove redundant breadcrumb, show task context | Trigger fix (M) | Task rows / no tasks / fix error / accepted task status | W, Base | DB, agent |
| `/dashboard/[slug]/repos/[repoId]/settings`<br>`apps/web/src/app/dashboard/[slug]/repos/[repoId]/settings/page.tsx` | Settings, preserve guardrails tab, model choices and disconnect confirmation | Save repo policy (M) | Policy skeleton / no rules / keep invalid fields / saved or disconnect to index | W, Settings, Connect | DB, repo actions |
| `/dashboard/[slug]/repos/[repoId]/settings/guardrails`<br>`apps/web/src/app/dashboard/[slug]/repos/[repoId]/settings/guardrails/page.tsx` | Redirect, preserve legacy guardrails deep link | Open guardrails tab | Parent boundary / target empty rules / parent recovery / settings with tab query | W, Settings | Workspace session |

### Wave 2A

| Route and source | Layout and changes | Primary action | Loading / Empty / Error / Success | Contracts | Unverified without live service |
|---|---|---|---|---|---|
| `/dashboard/[slug]/activity`<br>`apps/web/src/app/dashboard/[slug]/activity/page.tsx` | List, dated actor and action rows with repo filters, load feed independently | Filter activity | Feed skeleton / clear filters / retry feed / matching events | W | DB, activity API |
| `/dashboard/[slug]/analytics`<br>`apps/web/src/app/dashboard/[slug]/analytics/page.tsx` | Overview, align report navigation and subordinate token tracker, M page with O spend | Compare repositories | Rollup skeleton / no reviews / report retry or denial / metrics and rankings | W, Base range | DB, usage |
| `/dashboard/[slug]/analytics/dora`<br>`apps/web/src/app/dashboard/[slug]/analytics/dora/page.tsx` | Detail, M delivery measures above incident table | Inspect incident | Metric strips / no incidents / report error or denial / delivery trends | W, Base range | DORA metrics |
| `/dashboard/[slug]/analytics/quality`<br>`apps/web/src/app/dashboard/[slug]/analytics/quality/page.tsx` | Detail, M quality trends with consistent restricted header | Compare quality | Plot skeleton / no reviews / retry or denial / labeled trends | W, Base range | Quality metrics |
| `/dashboard/[slug]/analytics/roi`<br>`apps/web/src/app/dashboard/[slug]/analytics/roi/page.tsx` | Detail, M return breakdown, separate partial baseline | Inspect PR breakdown | Chart and rows / missing baseline / report error or denial / PR comparison | W, Base range | ROI metrics |
| `/dashboard/[slug]/security`<br>`apps/web/src/app/dashboard/[slug]/security/page.tsx` | List, counted violation scopes with contextual sheet, M management | Investigate violation | Finding rows / no violations / retry list / linked rule evidence | W | DB, policy logs |
| `/dashboard/[slug]/settings`<br>`apps/web/src/app/dashboard/[slug]/settings/page.tsx` | Settings, M general page, group integration status without duplicate installation actions | Open configuration | Settings frame / no integration / retry details / configured links | Settings | DB, Slack |
| `/dashboard/[slug]/settings/team`<br>`apps/web/src/app/dashboard/[slug]/settings/team/page.tsx` | Settings, reserve members and pending invites separately | Invite member (M) | Twin lists / no pending invites / field or invite failure / pending invitation | Settings, Team | DB, mail |
| `/dashboard/[slug]/settings/github`<br>`apps/web/src/app/dashboard/[slug]/settings/github/page.tsx` | Settings, M integration page, show installation authority and sync | Install GitHub App (O) | Sync skeleton / no installation / sync or authority notice / connected repos | Settings, Setup | GitHub |
| `/dashboard/[slug]/settings/guardrails`<br>`apps/web/src/app/dashboard/[slug]/settings/guardrails/page.tsx` | Settings, policy impact within non-billing frame | Create guardrail (M) | Policy skeleton / no guardrails / validation alert / saved rule | Settings | DB, policy actions |
| `/dashboard/[slug]/settings/security/rules`<br>`apps/web/src/app/dashboard/[slug]/settings/security/rules/page.tsx` | Settings, direct custom rules link, member read view distinct from M editing | Edit rule (M) | Rule rows / no custom rules / keep invalid draft / updated rules | Settings | DB, rules |
| `/dashboard/[slug]/settings/security`<br>`apps/web/src/app/dashboard/[slug]/settings/security/page.tsx` | Settings, O network controls with Enterprise eligibility | Edit allowlist | Network skeleton / no entries / invalid address alert / saved list | Settings | DB, network policy |
| `/dashboard/[slug]/settings/sso`<br>`apps/web/src/app/dashboard/[slug]/settings/sso/page.tsx` | Settings, O federation details and Enterprise gate | Configure SSO | Provider skeleton / no connections / configuration error / listed connection | Settings | Identity provider |
| `/dashboard/[slug]/settings/scim`<br>`apps/web/src/app/dashboard/[slug]/settings/scim/page.tsx` | Settings, O provisioning and Enterprise gate, protect token display | Configure SCIM | Token skeleton / no token / generation failure / existing secure reveal | Settings | Provisioning service |
| `/dashboard/[slug]/settings/billing`<br>`apps/web/src/app/dashboard/[slug]/settings/billing/page.tsx` | Settings, retain usage, owner action and separate return banners | Manage plan (O) | Usage skeleton / no usage / canceled or failed handoff / verified return state | Settings, Billing | Stripe, usage |
| `/dashboard/[slug]/settings/costs`<br>`apps/web/src/app/dashboard/[slug]/settings/costs/page.tsx` | Settings, M breakdown and period before deferred series | Inspect spend | Breakdown skeleton / no charges / retry chart / period totals | Settings, Base range | DB, costs |
| `/dashboard/[slug]/settings/budgets`<br>`apps/web/src/app/dashboard/[slug]/settings/budgets/page.tsx` | Settings, O caps with period, headroom and redirect unchanged | Update cap | Meter skeleton / cap unset / validation or write error / saved threshold | Settings | Budget API |
| `/dashboard/[slug]/settings/keys`<br>`apps/web/src/app/dashboard/[slug]/settings/keys/page.tsx` | Settings, O provider keys distinct from API credentials | Manage provider key | Masked rows / no providers / key error without value / configured provider | Settings | BYOK service |
| `/dashboard/[slug]/settings/developer/api-keys`<br>`apps/web/src/app/dashboard/[slug]/settings/developer/api-keys/page.tsx` | Settings, M organization credentials with one-time display | Generate API key | Key rows / no keys / validation retry / single reveal | Settings | API key service |
| `/dashboard/[slug]/settings/data`<br>`apps/web/src/app/dashboard/[slug]/settings/data/page.tsx` | Settings, M footprint, retention and separately confirmed destruction | Review retention | Footprint skeleton / no stored data / update alert / retention summary | Settings | Storage, DB |
| `/dashboard/[slug]/settings/audit-logs`<br>`apps/web/src/app/dashboard/[slug]/settings/audit-logs/page.tsx` | Settings list, M events, metadata dialog and O export link | Inspect event | Ledger rows / clear filters / retry history / selected metadata | Settings | Audit DB |
| `/dashboard/[slug]/settings/audit`<br>`apps/web/src/app/dashboard/[slug]/settings/audit/page.tsx` | Settings, O range preview distinct from browser | Download records | Preview skeleton / no records / export failure / download handed off | Settings | Ledger, download |
| `/dashboard/[slug]/settings/audit-streaming`<br>`apps/web/src/app/dashboard/[slug]/settings/audit-streaming/page.tsx` | Settings, O SIEM destinations with Enterprise gate | Add destination | Destination rows / none configured / retain failed form / listed destination | Settings | SIEM |
| `/dashboard/[slug]/settings/webhooks`<br>`apps/web/src/app/dashboard/[slug]/settings/webhooks/page.tsx` | Settings, M webhooks and delivery logs, no deferred resend/test controls | Configure webhook | Endpoint rows / no endpoints / save error / endpoint listed | Settings | Webhook delivery |

### Wave 2B

| Route and source | Layout and changes | Primary action | Loading / Empty / Error / Success | Contracts | Unverified without live service |
|---|---|---|---|---|---|
| `/onboarding`<br>`apps/web/src/app/onboarding/page.tsx` | Auth, retain self-serve wizard and resume logic | Create or resume organization | Step frame / first organization / keep draft and show failure / next step or completed redirect | Setup | Session, DB, GitHub |
| `/dashboard/[slug]/onboarding`<br>`apps/web/src/app/dashboard/[slug]/onboarding/page.tsx` | Auth, workspace setup with existing query step and layout precedence | Continue setup | Step frame / welcome / activation retry / next step or overview | W, Setup | Repos API, GitHub |
| `/dashboard/[slug]/onboarding/[step]`<br>`apps/web/src/app/dashboard/[slug]/onboarding/[step]/page.tsx` | Auth, named step with same parent substitution | Resume requested step | Step frame / default step / existing invalid-step handling / resumed or completed | W, Setup | Repos API, GitHub |
| `/dashboard/[slug]/welcome`<br>`apps/web/src/app/dashboard/[slug]/welcome/page.tsx` | Auth, flat naming form inside workspace | Save name (M) | Name skeleton / blank name / field error / saved name | W, Setup | Organization API |
| `/dashboard/new`<br>`apps/web/src/app/dashboard/new/page.tsx` | Auth, slim creation form and back link | Create workspace | Busy form / initial fields / inline validation / created workspace handoff | Setup | Organization API |
| `/dashboard/github/install`<br>`apps/web/src/app/dashboard/github/install/page.tsx` | Auth, show installation authority before submit | Create organization | Authority check / missing installation guidance / authority alert / callback result | Setup | GitHub callback |
| `/dashboard/settings/privacy`<br>`apps/web/src/app/dashboard/settings/privacy/page.tsx` | Redirect, retain dashboard consent gate | Open account privacy | Parent boundary / privacy initial / parent recovery / personal privacy | Base | Session, consent |
| `/settings`<br>`apps/web/src/app/settings/page.tsx` | Redirect, preserve account entry | Open profile | Parent boundary / profile initial / account recovery / profile shown | Base | Session |
| `/settings/profile`<br>`apps/web/src/app/settings/profile/page.tsx` | Settings, shared account nav, separate profile and preference forms | Save profile | Field skeleton / optional details unset / field-specific alert / saved form only | Base | User APIs |
| `/settings/privacy`<br>`apps/web/src/app/settings/privacy/page.tsx` | Settings, distinct export and deletion sections | Export personal data | Account skeleton / no export yet / download error / export initiated | Base, destructive confirmation | Privacy APIs |
| `/settings/tokens`<br>`apps/web/src/app/settings/tokens/page.tsx` | Settings, distinguish personal tokens and one-time reveal | Generate token | Token rows / none generated / create or revoke error / single reveal or revocation | Base | Token service |
| `/admin`<br>`apps/web/src/app/admin/page.tsx` | Redirect, retain super-admin gate | Open overview | Admin boundary / destination empty / admin recovery / overview shown | Admin | Session, DB |
| `/admin/overview`<br>`apps/web/src/app/admin/overview/page.tsx` | Overview, independent operational panels and incident detail | Inspect queues | Panel skeletons / no incidents / partial telemetry error / reported health | Admin | Telemetry, Temporal |
| `/admin/features`<br>`apps/web/src/app/admin/features/page.tsx` | List, keep additional organization owner requirement | Toggle flag | Flag skeleton / no overrides / failed toggle or 404 / persisted flag | Admin | DB, flag service |
| `/invites/[token]`<br>`apps/web/src/app/invites/[token]/page.tsx` | Auth, separate signed-out, mismatch, expired and accepted states | Accept invite with matching email | Token check / sign in / invalid or mismatched invitation / existing acceptance result | Base, Team | Session, invites |
| `/approve/[token]`<br>`apps/web/src/app/approve/[token]/page.tsx` | Auth, signed approval scope and plan before confirmation | Approve run | Verify token / no actionable plan / expired or failed action / approved receipt | Base, Review terms | Magic link, runs |
| `/reject/[token]`<br>`apps/web/src/app/reject/[token]/page.tsx` | Auth, signed rejection scope with reason beside action | Submit rejection reason | Verify token / blank reason / invalid token or reason / rejection receipt | Base, Review terms | Magic link, runs |
| `/track/[runId]`<br>`apps/web/src/app/track/[runId]/page.tsx` | Run Review, member live track or initiator-only early return | Inspect claim and open available PR | Member detail skeleton / no PR yet / safe 404 or member retry / permitted status and link | Review, Runs | DB, events, GitHub |
| `/legal/privacy`<br>`apps/web/src/app/legal/privacy/page.tsx` | Detail, public chrome and narrow legal article, retain exact policy | Read privacy policy | Static document / no section selected / root recovery / policy visible | Public | Static |
| `/legal/terms`<br>`apps/web/src/app/legal/terms/page.tsx` | Detail, align legal sibling links, preserve terms verbatim | Read terms | Static document / no section selected / root recovery / terms visible | Public | Static |
| `/legal-consent`<br>`apps/web/src/app/legal-consent/page.tsx` | Auth, group consent controls and legal links, preserve hard return | Accept policies | Pending submission / unchecked / retain choices on failure / validated callback | Base | Session, consent API |
| `/network-denied`<br>`apps/web/src/app/network-denied/page.tsx` | Error, flat 403 explanation and existing network instructions | Read access instructions | Static heading / no network details / denial guidance / access only after permitted navigation | Base | Network enforcement |
| `/too-many-requests`<br>`apps/web/src/app/too-many-requests/page.tsx` | Error, 429 timer, keep server and client zero discrepancy recorded | Retry when ready | Timer / zero remaining / continued rate limit / reload available | Base | Rate limiter, support |

### Special files and gaps — Wave 2B

The [52-file ledger](SCREENS.md#2-special-files-and-recovery-coverage) has nine layouts, 18 loading boundaries, 22 error boundaries, one global error and two not-found files. Foundation owns the nine layouts. Reserve the other 43 files and new boundary files for 2B alone, including those within 2A directories. Use existing components for earlier wave previews.

| File | Existing coverage | Gap and work |
|---|---|---|
| `loading.tsx` | Slug overview, activity, four analytics reports and twelve settings views | Match each final shape. Add scoped fallbacks for repo index, repo detail, runs and review, general settings, team, audit family and webhooks. Reuse inline skeletons for Explore, admin and connect. Provide personal, tracking and token pending states without leaking data or delaying redirects |
| `error.tsx` | Root, dashboard, admin, analytics, run review and seventeen workspace settings boundaries | Align retry and heading contracts. Fill repository-wide, slug, activity, posture, general settings, personal, Explore, tracking, onboarding and token recovery gaps at nearest useful parent. Preserve ancestor handling for layout failures and grouped analytics errors |
| `not-found.tsx` | Root and workspace | Align safe links, add repository-context recovery within authorized shell where useful. Missing and unauthorized remain indistinguishable. Avoid echoing token or private IDs |
| `global-error.tsx` | Root replacement | Independent html, body, main, minimal theme fallback and keyboard reload. No provider or session dependency |

Use root recovery for remaining static public pages. Validate every inherited state in the gallery. No `template.tsx` or `default.tsx` needed. Add boundaries only where they preserve current HTTP responses, redirects and access checks.

## 7. Self-critique and revisions

**Which parts would look identical on any generic SaaS template?** Remove the logo and read the first viewport. If it could describe a CRM, the revision has failed.

| Rejected draft choice | Why it fails here | Revision already specified |
|---|---|---|
| Beam hero with an animated line over it | It looks expensive and explains no enforcement decision | Remove the image. The only line connects seven actual stages and stops exactly where policy stops work |
| Italic serif second sentence | It visually discounts the sentence about human authority | Give both sentences equal Geist Sans weight, including the wordmark. Let line breaks carry emphasis |
| Uppercase labels above headings | “Overview” above “Overview” costs a mobile row without identifying risk | Start with the workspace and a sentence counting waiting and executing runs. Use the space for the reviewer and age |
| Identical KPI cards | A critical pending approval competes with lifetime totals | Put the oldest waiting proposal first. Retain required metrics after the five operational sections |
| Gradient washes and glass on decision pages | They obscure boundaries between the signed request, scope and action | Place the actor, change and consequence on an opaque panel, with a separate reason field for rejection |
| Customer logos, testimonials or platform counters | They would substitute invented popularity for evidence | Label a single synthetic workspace and show the path, rule and cost that caused the stop |
| A green Approve button on every queue row | It suggests the verdict before the reviewer sees the plan and implies permission | Use Review to reach scoped evidence. Only the authorized form can decide. Green follows a confirmed pass |
| Generic progress percentage or spinning activity | A run at Approval may be waiting for a person indefinitely | Name the stage, next actor and age. Preserve unknown evidence and distinguish waiting from running |
| A huge budget percentage without its denominator | It confuses settled spend, estimates and sponsor billing | Show period, payer scope, amount, cap and headroom together. Keep the attempted overage outside settled spend |
| Desktop inspector simply clipped on phones | The blocked file can vanish while the decision stays visible | Place evidence below the selected step and before the action at 375px. Test with long paths and keyboard focus |

## 8. Two visual directions for P2-02

Build standalone HTML, CSS, SVG and plain JS only under `docs/agent/redesign/prototypes/`. Use `a-landing.html`, `a-overview.html`, `b-landing.html`, `b-overview.html`, shared `tokens.css`, `fixtures.js` and `run-track.js`, and one style sheet per direction. No app imports, product edits, external requests, analytics or submissions. Use local Geist Sans and Geist Mono files with available redistribution rights. Use the existing logo if available locally, otherwise the DevOrbyx wordmark. Keep SVG graphics original. Copy the section 2 definitions exactly into both themes. Use the graphic blue only on the mark and traveled line. Green, amber and red encode actual simulated states.

### Shared synthetic single-workspace preview fixtures

Show **“Synthetic preview · One workspace”** beside the demo and in the overview header in every capture. Every actor, identifier, rule, amount and timestamp below is fictional preview data for a single workspace, never a customer, testimonial, benchmark or platform total. Freeze the clock at **2026-12-15 14:00 UTC**. Workspace `orchard-lab`, display name “Orchard Lab”. Current viewer Mina Patel (owner), Jules Park (maintainer), Ivo Chen and Bea Ortiz (contributors). Repositories `orchard-lab/api`, `orchard-lab/web` and `orchard-lab/worker`. Short names below expand to those exact full names. IDs are display IDs for the standalone demo.

December 2026 workspace cap is **$500.00**, settled spend **$420.00**, headroom **$80.00**, fill **84%**. Estimates and unposted running amounts are excluded. Settled total already includes the completed and drift examples. Do not add them again. No sponsor in this fixture.

| Rule ID | Synthetic rule and evidence |
|---|---|
| `scope-01` | Gate 1 forbids edits matching `infra/prod/**`. Show the exact proposed file on a match |
| `review-02` | A maintainer or owner reviews the proposed edit before sandbox execution. Show the named reviewer |
| `cap-03` | Pause further sandbox work at the monthly cap. Show the refused increment separately |
| `drift-04` | Gate 2 blocks a PR if the observed diff includes any path outside the approved list |

Overview sentence in both directions — **“Two runs need approval and one is running.”** Use the following rows in order. The age is relative to the frozen clock. Label waiting age as time awaiting review in this fixture.

| Group and run | Repository, actor and time | Proposal, evidence and next action |
|---|---|---|
| Approval `run-1842` | api, Ivo, 13:42, 18m | “Limit webhook retries”, `src/hooks/retry.ts`, 5 to 3 retries, Gate 1 passed, review-02 awaits Mina, estimated $6.40, projected headroom $73.60 |
| Approval `run-1843` | web, Bea, 13:53, 7m | “Label the retry button”, `src/views/Retry.tsx`, Retry to Retry request, Gate 1 passed, review-02 awaits Jules, estimated $2.10, projected headroom $77.90 |
| In progress `run-1844` | worker, Jules, 13:56, 4m | “Check queue backoff”, `src/queue/backoff.ts`, Sandbox testing, $1.20 so far, next Gate 2 Outcome by the agent |
| Blocked `run-1841` | api, Bea, 13:36, 24m | “Change production replicas”, `infra/prod/api.yaml`, scope-01 at Gate 1 Intent, no execution, $0.00 sandbox spend |
| Blocked `run-1840` | api, Ivo, 13:19, 41m | “Adjust hook timeout”, only `src/hooks/timeout.ts` approved by Jules, extra `src/auth/session.ts`, drift-04 at Gate 2 Outcome, $4.80 incurred |
| Completed `run-1839` | api, Ivo, 13:08, 52m | “Limit webhook retries in tests”, `test/hooks/retry.ts` only, Mina approved, $3.20 settled, PR 318 |

Recent activity is a dated list for 15 December, newest first. Show Jules starting `run-1844` at 13:56, Bea requesting review on `run-1843` at 13:53, Ivo requesting review on `run-1842` at 13:42 and the agent opening PR 318 at 13:08. Count two approvals, one active, two blocked. The same run may appear in history without increasing any queue count.

Use these exact excerpts in the evidence panes. The first two are proposals, the third is observed drift and the last is the safe completed change.

```diff
run-1842   src/hooks/retry.ts
-const maxRetries = 5
+const maxRetries = 3
run-1843   src/views/Retry.tsx
-<button>Retry</button>
+<button>Retry request</button>
run-1840   src/auth/session.ts
-const ttlMinutes = 30
+const ttlMinutes = 90
run-1839   test/hooks/retry.ts
-expect(attempts).toBe(5)
+expect(attempts).toBe(3)
```

The simulator replays Safe change = `run-1839`, Touches a No-Go Zone = `run-1841` and Diff drifts from plan = `run-1840`. Over budget is a clearly labeled **what-if** `sim-1845`, worker, Jules dispatching at 14:00, Mina approving `src/queue/backoff.ts`, estimated $90.00. Starting at $420.00 the hypothetical sandbox uses the last $80.00. Stop at $500.00, label $10.00 refused and $0.00 remaining. Never show $510.00 as settled or mutate Overview. For the other replays show the row's own cost separately from the current workspace balance.

### Shared prototype behavior

- Use the literal H1 “AI agents write code. Your team writes the rules.” and supporting line “Decide who can dispatch an agent, which files it can change, and what it can spend.” Start building opens the corresponding local overview with a visible preview explanation. In the product it remains `/sign-in`. Watch the governance loop scrolls to a real `#how-it-works` evidence section. Keep a local return link and accessible light/dark toggle. Show only working controls. No simulated login, external sales links or inert menu icons.
- Use all seven labels, states and four radio options from section 1. Animate one step per 320ms, with the approval hold and interrupt rules in section 2. Over budget adds a 700ms meter fill at Sandbox. On Replay reset only that demo. Switching themes preserves current selection and progress. Selecting evidence at a stopped run never marks later steps reached.
- Both dashboards use sentence → Approvals waiting → Runs in progress → Spend against cap → Blocked actions → Recent activity, visually and in DOM order. Start with the first approval selected. “Review” opens local read-only evidence for that ID, Escape restores the trigger. No approve-all or write actions. Blocked rows open their exact reason and evidence. Sidebar links scroll to actual sections, search filters local run identities and titles with a clear action, no external calls. Keep preview navigation separate from the product sitemap.
- At 375px use 16px gutters, 44px targets, two columns of wrapping scenario labels, a vertical track and inline evidence. At 768 use a compact header and one reading column. At 1280 and 1440 use the direction-specific geometry below. No page overflow or horizontal scenario carousel.

### Direction A — Follow the run

**Hero.** On bg, center a 1200px content area under a 64px flat header. Leave 64px above a centered 72/76 headline with a line break between the two sentences. Set both lines at 600, no highlighted word. Center the supporting copy at 16/24 with a 64ch measure. Put the solid primary and quiet watch link together 24px below it. After 48px use the entire width for one open horizontal trace. Four compact radio labels sit left and replay controls right above the line. Seven equal columns align 24px nodes, labels and status below. The blue connector crosses node centers, interrupted by each opaque node. A ruled evidence row underneath aligns step, file, verdict and amount with the track. Keep all labels visible from first paint. Mobile uses 40/44 centered type, then a left-aligned vertical track.

**Overview.** A 224px surface rail borders a bg reading area, 56px header, 32px inset and up to 1088px of working width. Sentence at 24/32. Use one continuous, airy list, no right inspector. Each approval takes at least 72px, with repository and title on the left, reviewer and age middle, tabular estimate and Review right. Expand the selected row in place on surface, with a 2-column proposal and cost breakdown. Opening another collapses the first. The running item, full-width meter, blocked rows and dated history follow at 24px intervals. Mobile disclosure stays in the same list position.

**Question to test.** Does a reviewer understand the whole sequence and compare both waiting items without losing the second below the expanded first?

### Direction B — Inspect the gate

**Hero.** Left-align a 1216px canvas. Below a 56px header, use 480px of copy, a 48px gap and a 688px surface inspector with a control edge and 24px padding. At 1280 shrink both columns proportionally. Use 56/60 type at 1440 and 48/52 at 1280 with deliberate lines “AI agents” / “write code.” / “Your team” / “writes the rules.” Keep the supporting text at 40ch and stack the watch link under the primary. In the inspector put two-by-two scenario choices above seven 48px vertical rows. Nodes run down the left edge. Each row aligns step and state. The selected row opens its path and verdict directly underneath against bg, shifting later rows down. Place playback controls at the top so that they stay put. No centered horizontal diagram. At 375px use 40/44 left-aligned type, natural wrapping and a full-width vertical inspector with 12px inset.

**Overview.** Use a 192px bg navigation rail, 48px header and surface working area with 24px gutters. Sentence at 20/28. The first section is a single split approval queue on bg. Left 42% contains both 56px proposal rows, selected by an accent leading edge and visible “Selected” text. Right 58% uses a stable position within normal grid flow for the chosen reviewer, age, rule, two-line diff, estimate and Review. Selection swaps evidence without moving the next row. Keep the section at least 200px tall and allow growth. Follow with compact 48px runs, a labeled meter with aligned amounts, blocked action rows and timestamped activity, 16px apart. No secondary column alongside later sections. At 768 and below replace the split with the two proposal selectors and a shared evidence region immediately after them, identified by run ID. Preserve keyboard selection and focus.

**Question to test.** Does seeing the exact file and cost in a stable position make switching approvals faster, and can a phone user still connect evidence to the selected run?

### Comparison and recommendation

Capture both pages for both directions at 1440×900 and 375×812 in light and dark (16 baseline viewport images). Also capture all blocked states, the approval hold, the second selected proposal and reduced-motion terminal state. Save frames after fonts settle with the same fixture clock. Check 768 and 1280 for clipping. Record interaction and keyboard observations separately from still images.

Reject a direction with a hidden stop reason, missing step, displaced primary action, inaccessible control, contrast failure, accidental write or unlabeled fixture. Score each remaining direction 1–5 per criterion, with 1 requiring searching, 3 requiring one extra reveal and 5 immediately clear. Multiply by weight divided by five.

| Criterion | Weight | Observable task |
|---|---:|---|
| Governance comprehension | 25 | Locate the exact blocked gate and explain the path mismatch |
| Approval ergonomics | 25 | Compare both reviewers, ages, proposed changes and estimates, then return to the first |
| Mobile reading order | 20 | Reach the second decision and its evidence without sideways scrolling or obscured focus |
| Spend comprehension | 15 | Distinguish $80.00 available from $10.00 refused and identify the period |
| Distinctive and legible presentation | 15 | Identify the product from the unbranded workflow, read both themes and replay without motion |

Recommend the higher total with paired screenshots and the largest observed trade-off. Break ties by mobile decision clarity, then approval ergonomics. No winner before P2-02 evidence and owner approval.

## 9. Phase 3–5 handoff and owner questions

### Owner gate after P2-02

1. Which composition should ship, A or B, after comparing the same states at both widths?
2. Is `https://github.com/Mayank-Radadiya/DevOrbyx` the intended public repository, and is there an official Twitter profile? Omit each unverified social destination.
3. Which contacts are correct for sales at `devorbit.io`, support at `devorbit.com` and engineering at `devorbyx.io`? Retain existing contact behavior until verified.
4. Confirm direct maintainer navigation to custom rules while network access stays owner-only. Keep current authorization either way.
5. Confirm the scoped recent-run count and missing-cap treatment when data is unavailable. Complete workspace counts and additional data access need separate scope.
6. Resolve the hero destination and metadata assertion conflicts in section 6 before product changes. Confirm whether the existing share image should also be replaced in a separately reviewed change.

### Sequencing and exclusive ownership

After approval a single Foundation builder merges small dedicated tasks in order. First rewrite `docs/DESIGN.md`, tokens, font imports and aliases. Then consolidate primitives, RunTrack, evidence, spend, queues and feedback. Next unify chrome, nav configuration, metadata, shared layouts and settings frames. Coordinate Watch and footer fixes with the home anchor. Then establish the guarded preview, mock adapters, audit script and initial fixtures. Keep the actual repo index in 1B as its first dependency for both entry points. Do not mark the missing link resolved until Sidebar and post-disconnect reach that list.

| Wave | Builder A exclusive files | Builder B exclusive files |
|---|---|---|
| 1 | Section 6 Wave 1A pages and local views, landing, marketing, explore, developers, users, pricing and Swagger theme | Section 6 Wave 1B pages and local views, dashboard overview, repos, runs, issues, chat, code-viewer, dependencies, remediations, repo-specific analytics-view |
| 2 | Section 6 Wave 2A pages and local views, activity, workspace reports, security, audit, guardrails, team, billing and workspace-only settings modules | Section 6 Wave 2B pages and local views, control flows, onboarding, invites, personal-only settings modules, admin, rate-limit and all special recovery/loading files |

Only the exact page rows confer route ownership. Directory descriptions exclude layouts, shared files, special boundaries and other rows. Keep `components/settings/{profile-form,notification-preferences,privacy-settings,token-list,generate-token-dialog,revoke-token-dialog}` in 2B. Keep workspace API key, budget, cost, retention, SSO and SCIM implementations in 2A. Foundation owns shared credentials presentation, org installation controls, user-nav, RunReviewView interface, shell and nav, all tokens, common primitives and gallery registry. Wave 1B owns member review internals, 2B consumes them unchanged. Any shared change goes into a separate serial task before parallel work resumes. Compare proposed file lists for an empty intersection before each dispatch. One PR per screen group.

**Phase 5 after each wave.** An independent reviewer audits every registered state at all widths and themes with builders idle. Compare captures against this plan and the reference patterns. Check overflow, keyboard-only use, focus rings and return, icon names, contrast, touch, layout shift, replay, reduced motion and links including redirects. Log screen, state, width, theme, screenshot and reproduction in `ISSUES.md`. Fix and recheck to zero open issues before starting the next wave. Track coverage against all 75 routes including redirect destinations. Run only authorized changed-file lint and web type-check for implementation PRs. Leave builds, tests and workflows to the owner.

In `REPORT.md` include the preview instructions, evidence index, remaining service checks and owner-run commands. Fixture captures cannot verify GitHub, live events, payments, identity providers, email, persistence or production access enforcement. Keep these explicitly unverified until real evidence exists. Stop after the prototype recommendation for approval before any of this implementation work.
