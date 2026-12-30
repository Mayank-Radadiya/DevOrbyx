# P2-03 · Inspect the gate

V2 applies the owner's Direction B choice to a [public landing page](prototypes-v2/landing.html), an [Orchard Lab overview](prototypes-v2/overview.html) and the [Gate 2 review for run-1840](prototypes-v2/review.html). Each uses the same seven-step Run Track and diff renderer. The clock is frozen at 15 December 2026, 14:00 UTC.

Serve the redesign directory so the three pages can load the existing Geist 1.7.2 Sans and Mono WOFF2s and the mark. The font files remain under the [SIL OFL 1.1 license](prototypes/fonts/OFL.txt).

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory docs/agent/redesign
```

Open `http://127.0.0.1:8080/prototypes-v2/landing.html`. **Sign in** and **Start building** both lead to the local overview. **Pricing**, **Developers** and **Status** lead to the fixture spend, review and activity views. In the review, append `?viewer=Jules` for the maintainer or `?viewer=Bea` for the contributor. Acknowledging the block changes only the current preview page.

## Changes from v1

| Area | V2 |
| --- | --- |
| Borders and depth | Hairline section separators and tonal surfaces replace control borders around cards and buttons. The light canvas carries white panels with a small shadow. Dark panels have a raised slate surface and an inset top highlight. |
| Typography and chrome | The desktop headline uses 500-weight Geist at 56–58px with tight tracking. Quiet 13–14px controls, neutral CTAs and purpose-built labels keep the run evidence prominent. The workspace name sits in a switcher with an avatar and chevron. The header opens local search with ⌘K or Ctrl+K. The footer contains local navigation. |
| Scenario controls | Four native radios share a single segmented track. The selected pill changes surface and retains a visible keyboard focus ring. The track keeps 22px state nodes, a 2px traveled connector and the evidence immediately under the selected or blocked stage. |
| Diff | A file header, diff type, line numbers, change counts and lightly tinted rows make the proposed and observed changes easy to distinguish. Code and identifiers use bundled Geist Mono. |
| Spend | The Overview pairs a 6px meter and cap tick with the December spend, cap and remaining amount. The what-if stops at $500.00 and identifies the $10.00 refused increment. The Overview fixture shows $420.00 settled. |
| Composition | The landing pairs left-aligned copy with one vertical inspector and a three-step governance walkthrough. The Overview uses a stable 42/58 queue on desktop and keeps both selectors above one evidence region on phones. The review carries the same inspector into a dedicated view with the scope check and a role-gated decision. |
| Approval evidence | `run-1844` has Mina Patel in its fixture. The Approval step displays her name and the reviewed file. |

## Screenshot index

All 15 final PNGs were inspected directly and total 2.0 MiB. Desktop captures used a 1440×900 viewport, phone captures used 375×812, and all include the full document. The standard landing capture shows the terminal Safe change state, and the Overview opens on the first proposal.

| Screen and state | 1440 light | 1440 dark | 375 light | 375 dark |
| --- | --- | --- | --- | --- |
| Landing · Safe change | [PNG](screenshots/prototypes-v2/v2-landing-1440-light.png) | [PNG](screenshots/prototypes-v2/v2-landing-1440-dark.png) | [PNG](screenshots/prototypes-v2/v2-landing-375-light.png) | [PNG](screenshots/prototypes-v2/v2-landing-375-dark.png) |
| Landing · No-Go Zone | [PNG](screenshots/prototypes-v2/v2-landing-nogo-1440-light.png) | — | — | — |
| Landing · Over budget | [PNG](screenshots/prototypes-v2/v2-landing-budget-1440-light.png) | — | — | — |
| Landing · Diff drift | — | [PNG](screenshots/prototypes-v2/v2-landing-drift-1440-dark.png) | — | — |
| Overview · `run-1842` selected | [PNG](screenshots/prototypes-v2/v2-overview-1440-light.png) | [PNG](screenshots/prototypes-v2/v2-overview-1440-dark.png) | [PNG](screenshots/prototypes-v2/v2-overview-375-light.png) | [PNG](screenshots/prototypes-v2/v2-overview-375-dark.png) |
| Overview · `run-1843` selected | — | — | [PNG](screenshots/prototypes-v2/v2-overview-selected-2nd-375-light.png) | — |
| Review · `run-1840` blocked | [PNG](screenshots/prototypes-v2/v2-review-1440-light.png) | [PNG](screenshots/prototypes-v2/v2-review-1440-dark.png) | [PNG](screenshots/prototypes-v2/v2-review-375-light.png) | — |

## Verification

The temporary audit used a loopback server and one headless Chromium instance after checking memory pressure. It waited for the local fonts before measuring or capturing each page.

| Check | Result |
| --- | --- |
| DOM and overflow | 24 combinations passed, covering three pages, four widths (375, 768, 1280, 1440px) and both themes. Each page's scroll width was at most its viewport width. All 13 unique rendered internal link destinations resolved. Both local fonts loaded in every baseline. |
| Console and network | 0 console errors, 0 page errors, 0 external requests and 0 failed local responses. |
| Text contrast | Minimum 4.86:1 for the light Safe change verdict. Checked 2,693 text instances across 35 page and overlay states against computed, composited solid backgrounds. Coverage includes muted labels, selected tabs, diff lines and semantic badges. |
| Landing keyboard and motion | Tab and the skip link reached the content. Scenario radios used arrows, Space and Enter with a visible ring. Run Track used Home, arrows, Space and Enter to reveal evidence. Replay, pause/resume, theme persistence and the reduced-motion final states passed. |
| Overview keyboard and review | Tab and Enter opened evidence. Escape closed the drawer and returned focus. ⌘K and Ctrl+K opened search, Escape returned focus, and arrow and Enter navigation opened the dedicated review. Switching proposals preserved the position of the Runs section at 1440px. |
| `run-1844` | The v1 browser check reproduced `Reviewer undefined`. The v2 drawer displayed `Reviewer Mina Patel` with no `undefined`. |
| Spend and roles | The meter stayed blue at 84%, warned at 94%, and turned red at and above cap. The budget scenario stopped at the Sandbox with $10.00 refused. The owner could acknowledge the block, the maintainer could see the action, and the contributor saw read-only evidence. |
| Repository checks | ESLint passed on all eight prototype scripts. The web type-check and `git diff --check` passed. All PNG links resolved and the raw-color scan found no hex values outside `tokens.css`. |

## Before and after

At 1440px, the [v1 Direction B landing](screenshots/prototypes/b-landing-1440-light.png) gives the segmented-control area two rows of radios and separates each stage with its own rule. V2 puts the four scenarios on one track and uses the blue connector to carry the eye down to the evidence. The [v1 Direction A Overview](screenshots/prototypes/a-overview-1440-light.png) expands the first proposal between the two rows. V2 keeps both rows together and shows the current proposal alongside them. The [v1 Direction B phone Overview](screenshots/prototypes/b-overview-375-light.png) already had the right evidence order. V2 retains it and compacts the chrome, diff and decision details.

At 375px, Gate 2 and its diff take a scroll on the landing and review. The full stage sequence and 44px touch targets remain legible, at the cost of a longer first read. Long or multifile diffs and real touch behavior need a separate product pass. This pass covered local populated, search-empty and acknowledgement states. Live loading, service errors, persistence, real role enforcement, screen readers, Safari and Firefox remain unverified. The repository build and full test suites were outside the local prototype run.

Skills read from the repository were `frontend-design`, `web-design-guidelines` (including its bundled reference) and `ui-quality`.
