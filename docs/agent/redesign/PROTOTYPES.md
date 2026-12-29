# P2-02 prototype comparison

**Recommend Direction B, Inspect the gate, for owner approval.** At 375px both approval selectors stay adjacent and the evidence directly below them identifies the selected run. On desktop the evidence changes in place and the next section keeps its position. The largest trade-off is the landing hero. A's horizontal track makes the whole governance sequence easier to scan left to right. B spends more vertical space to put the exact file and verdict under the step that produced them.

The four previews use Orchard Lab's single synthetic workspace, frozen at **15 December 2026, 14:00 UTC**. `sim-1845` is the only what-if. It reaches the simulated $500.00 cap and refuses $10.00. The overview continues to show $420.00 settled and $80.00 remaining in December 2026.

## Preview files

| Direction | Landing | Overview |
| --- | --- | --- |
| A · Follow the run | [a-landing.html](prototypes/a-landing.html) | [a-overview.html](prototypes/a-overview.html) |
| B · Inspect the gate | [b-landing.html](prototypes/b-landing.html) | [b-overview.html](prototypes/b-overview.html) |

Serve the directory locally to preview the bundled fonts and theme persistence over HTTP. Start at either landing page and use **Start building** to open its corresponding overview.

```sh
python3 -m http.server 0 --bind 127.0.0.1 --directory docs/agent/redesign/prototypes
```

The browser audit served the directory on loopback using a temporary capture script. It opened one Chromium instance and one context and page at a time, waited for the two local fonts, and stopped the server when finished. The asset bundle uses the Geist 1.7.2 variable Sans and Mono WOFF2s from an existing local `node_modules/geist` installation with the [SIL OFL 1.1 license](prototypes/fonts/OFL.txt). The [mark](prototypes/mark.svg) keeps the geometry of `apps/web/public/icons/logo.svg` and is colored by `--brand-blue`. The browser made zero external requests.

## Screenshot index

All 32 PNGs were inspected visually. Baselines are viewport captures at 1440×900 and 375×812 with the standard simulation at its Safe change terminal state. The overview starts with `run-1842` selected.

| Baseline | A · Follow the run | B · Inspect the gate |
| --- | --- | --- |
| Safe change · baseline | [1440 light](screenshots/prototypes/a-landing-1440-light.png) · [1440 dark](screenshots/prototypes/a-landing-1440-dark.png) · [375 light](screenshots/prototypes/a-landing-375-light.png) · [375 dark](screenshots/prototypes/a-landing-375-dark.png) | [1440 light](screenshots/prototypes/b-landing-1440-light.png) · [1440 dark](screenshots/prototypes/b-landing-1440-dark.png) · [375 light](screenshots/prototypes/b-landing-375-light.png) · [375 dark](screenshots/prototypes/b-landing-375-dark.png) |
| Overview · first approval | [1440 light](screenshots/prototypes/a-overview-1440-light.png) · [1440 dark](screenshots/prototypes/a-overview-1440-dark.png) · [375 light](screenshots/prototypes/a-overview-375-light.png) · [375 dark](screenshots/prototypes/a-overview-375-dark.png) | [1440 light](screenshots/prototypes/b-overview-1440-light.png) · [1440 dark](screenshots/prototypes/b-overview-1440-dark.png) · [375 light](screenshots/prototypes/b-overview-375-light.png) · [375 dark](screenshots/prototypes/b-overview-375-dark.png) |

| Interaction or state | A · Follow the run | B · Inspect the gate |
| --- | --- | --- |
| Gate 1 block | [1440 light](screenshots/prototypes/a-landing-nogo-1440-light.png) | [1440 light](screenshots/prototypes/b-landing-nogo-1440-light.png) |
| Sandbox budget block | [1440 light](screenshots/prototypes/a-landing-budget-1440-light.png) | [1440 light](screenshots/prototypes/b-landing-budget-1440-light.png) |
| Gate 2 drift block | [1440 dark](screenshots/prototypes/a-landing-drift-1440-dark.png) | [1440 dark](screenshots/prototypes/b-landing-drift-1440-dark.png) |
| Safe change held at Approval | [1440 light](screenshots/prototypes/a-landing-approval-hold-1440-light.png) | [1440 light](screenshots/prototypes/b-landing-approval-hold-1440-light.png) |
| Immediate budget verdict with reduced motion | [1440 light](screenshots/prototypes/a-landing-reduced-motion-1440-light.png) | [1440 light](screenshots/prototypes/b-landing-reduced-motion-1440-light.png) |
| Second approval selected | [1440 light](screenshots/prototypes/a-overview-selected-2nd-1440-light.png) | [1440 light](screenshots/prototypes/b-overview-selected-2nd-1440-light.png) |
| Second approval selected on a phone | [375 light](screenshots/prototypes/a-overview-selected-2nd-375-light.png) | [375 light](screenshots/prototypes/b-overview-selected-2nd-375-light.png) |
| Drift evidence open | [1440 light](screenshots/prototypes/a-overview-blocked-evidence-1440-light.png) | [1440 light](screenshots/prototypes/b-overview-blocked-evidence-1440-light.png) |

The A phone frame for the second approval is scrolled just far enough to show the full expanded proposal. The B phone frame captures the complete second proposal from the top of the page.

## Side-by-side observations

| Area | A · Follow the run | B · Inspect the gate |
| --- | --- | --- |
| Landing hero | The centered 72/76 headline leads into one open horizontal trace. All seven positions, the stopping node and the rest of the path can be scanned in one pass. | The left-aligned 56/60 headline sits next to a 688px inspector. Evidence opens directly beneath the selected row, keeping the rule, file and verdict attached to the gate that produced them. |
| Overview | The 224px rail and continuous list expose both reviewers, ages and estimates at once on desktop. The proposal expands in place and changes the vertical position of rows below it. | The 192px rail and 42/58 queue keep both selectors fixed and show the selected diff, reviewer, estimate and Review button in one place. Comparing the other reviewer's context requires switching selection. |
| Mobile at 375px | The vertical trace preserves stage order. On Overview, the first expanded proposal sits between the two selectors. Reaching the second selection takes a longer scroll through the first proposal. | The vertical inspector retains the step-level proof. On Overview, both selectors precede one evidence region with the run ID and a Review action after the evidence. |
| Dark mode | One reading surface leaves the blue connector and semantic verdicts easy to follow. | The surface and evidence panel separate the inspector from the page. Selected labels and outlined controls stay legible across the two planes. |
| Blocked states | The muted remainder emphasizes how far the run traveled. The ruled evidence row gives the exact policy or amount in one horizontal scan. The modal keeps the compact horizontal sequence for a blocked run. | Evidence opens directly under the stopped gate. The drawer shows the approved and extra paths, the exact drift diff and $4.80 incurred in the same reading path as the stop. |
| Reduced motion | Selecting Over budget immediately shows the sandbox stop and a full cap meter. Reached steps still open their evidence. | The same immediate verdict appears inline under Sandbox. The position, $80.00 available before the run and $10.00 refused are readable together. |

## Browser audit

Each row covers four pages, the two directions' landing pages and overviews. The table reports the lowest measured contrast in the inspected default, keyboard-selected and blocked states for that width and theme. Text was checked against its actual opaque CSS background with a 4.5:1 threshold. Outlined controls and meter boundaries were checked at 3:1. Structural divider lines are excluded from the control measurement.

| Width | Theme | Maximum page overflow | Console / page errors | Keyboard | Min. text contrast | Min. control contrast |
| --- | --- | ---: | ---: | --- | ---: | ---: |
| 375px | Light | 0px | 0 / 0 | Pass | 4.98:1 | 3.08:1 |
| 375px | Dark | 0px | 0 / 0 | Pass | 6.39:1 | 3.56:1 |
| 768px | Light | 0px | 0 / 0 | Pass | 4.98:1 | 3.08:1 |
| 768px | Dark | 0px | 0 / 0 | Pass | 6.39:1 | 3.56:1 |
| 1280px | Light | 0px | 0 / 0 | Pass | 4.98:1 | 3.08:1 |
| 1280px | Dark | 0px | 0 / 0 | Pass | 6.39:1 | 3.56:1 |
| 1440px | Light | 0px | 0 / 0 | Pass | 4.98:1 | 3.08:1 |
| 1440px | Dark | 0px | 0 / 0 | Pass | 6.39:1 | 3.56:1 |

- **Landing.** Tab reaches the native radio group. Arrow and Space select scenarios. Arrow keys move among reached steps, and Space or Enter opens step evidence. The timed check confirmed 320ms stage cadence, the extra 700ms approval hold, the 700ms sandbox fill, resumable playback, and Replay. Each blocked capture was checked for the exact stop index and number of traveled segments. Watch reaches the scroll-linked walkthrough. Changing the theme preserves scenario and progress.
- **Overview.** Tab reaches search and the proposal selectors. Typing filters by run ID, repository or title. Escape and the Clear search button restore the full list. Enter opens Review, Escape closes the dialog or drawer and returns focus to its trigger. Arrow and Space inspect an earlier reached step inside read-only evidence. The mobile selection retains visible focus and the B desktop evidence swap leaves the next section at the same document position.
- **Design checklist.** All four widths and both themes pass overflow checks. Icon-only controls have accessible names, keyboard focus has a visible ring, and no queue action submits. The search has an empty state and the simulation has waiting, blocked and successful states. The previews read from in-page fixtures, so there is no asynchronous loading state. Captures wait for fonts to settle.

## Section 8 scoring

Each 1–5 rating contributes `rating × weight ÷ 5`. The scale uses 1 for evidence that takes searching, 3 for one extra reveal, and 5 for immediate clarity. These scores come from the walkthrough and paired viewport checks with the same fixtures.

| Criterion | Weight | Observable task | A rating / weighted | B rating / weighted |
| --- | ---: | --- | ---: | ---: |
| Governance comprehension | 25 | Locate the exact blocked gate and explain the path mismatch | 5 / 25 | 5 / 25 |
| Approval ergonomics | 25 | Compare both reviewers, ages, proposed changes and estimates, then return to the first | 4 / 20 | 4 / 20 |
| Mobile reading order | 20 | Reach the second decision and its evidence without sideways scrolling or obscured focus | 4 / 16 | 5 / 20 |
| Spend comprehension | 15 | Distinguish $80.00 available from $10.00 refused and identify the period | 5 / 15 | 5 / 15 |
| Distinctive and legible presentation | 15 | Identify the product from the unbranded workflow, read both themes and replay without motion | 5 / 15 | 5 / 15 |
| **Total** | **100** | | **91** | **95** |

Both directions make the exact stop and spend visible without opening another panel. Approval comparison costs one selection change in each direction. A gives both reviewers and estimates first, while B keeps the selected proof fixed for repeated switches. The 375px comparison separates the scores. B keeps both decisions above the evidence, and the selected run ID sits beside its diff. [A at 375px](screenshots/prototypes/a-overview-selected-2nd-375-light.png) · [B at 375px](screenshots/prototypes/b-overview-selected-2nd-375-light.png)

## Unverified

The previews use fixture evidence. Live GitHub data, application permissions and writes, live event updates, production font delivery, and Next.js View Transitions still need product verification. The visual and keyboard checks cover headless Chromium and do not establish behavior in Safari, Firefox or a screen reader. Production builds and repository test suites were outside the prototype scope.

Skills read: repo `frontend-design`, `web-design-guidelines` and its bundled reference, `ui-quality`, and `orca-cli` with its version-matched guide.
