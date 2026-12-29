# DevOrbyx design system

**Direction B · Inspect the gate** puts the proposed change, policy verdict and cost together. An engineering lead should be able to see who may dispatch an AI coding agent, what code it may touch and what it may spend. A developer should be able to explain why a run stopped.

Use the [v2 landing, overview and review prototypes](agent/redesign/PROTOTYPES_V2.md) for composition and [globals.css](../apps/web/src/app/globals.css) for implementation. The Linear × Vercel × Stripe influence shows in the tight Geist headings, tonal layers and thin separators. Give the Run Track the most visual weight. Avoid glass, gradients, beams, decorative grids, all-caps eyebrows and repeated grids of cards.

## Inspect a run

Use the same ordered Run Track on the landing page and in review.

**Trigger → Draft Plan → Gate 1 Intent → Approval → Sandbox → Gate 2 Outcome → PR Created**

- Keep seven positions with 22px nodes. A 2px blue line connects reached stages and ends at the stopping point. Leave future segments muted. Pair every state with words and a shape. Use a check for passed, a clock for waiting, a stop sign for blocked, a play icon for running and an open circle for unreached steps.
- Mark current progress with `aria-current="step"`. Let people inspect a reached step with a named button, visible focus and an expanded state. Support arrows, Home, End, Enter and Space. Place the selected evidence directly below the step on phones. Keep the current verdict visible during inspection.
- Show proposed paths and estimates separately from observed changes and settled spend. Give each diff a file header, type, line numbers, counts and explicit addition and deletion marks. Pair the 6px spend meter and cap tick with period, amount, cap and remaining or refused amount. Clamp only the fill. Label unavailable caps and preserve actual overages.
- On the landing page, pair left-aligned copy and **Start building** with one vertical inspector. Label the example as simulated. On the overview, lead with a plain summary and approvals waiting, then active runs, spend, blocked actions and recent activity. Use a stable 42/58 queue and evidence split on desktop. Stack the selectors above the evidence on phones.
- In review, show the exact reported outcome and only evidence the viewer may access. Preserve inspected steps, focus and scroll during live updates. Mark unknown stages explicitly. Completion alone cannot prove a pass or a PR. Keep decisions on the authorized form and simulation controls off real runs.

## Color and contrast

Use semantic tokens in components. Define colors once in the stylesheet. The root uses the light palette and `.dark` sets the dark palette, including native controls. Resolve derived colors at both boundaries.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--bg` | `#FFFFFF` | `#0F1217` | Page and content on neutral solid actions |
| `--surface` | `#F6F7F9` | `#171B23` | Secondary plane, evidence and tracks |
| `--border` | `#E3E6EB` | `#2A303C` | Nonessential 1px hairline |
| `--border-control` | `#868E9C` | `#697283` | Essential input or meter boundary at full opacity |
| `--text` | `#161A22` | `#E9ECF2` | Reading, headings and neutral solid actions |
| `--text-muted` | `#586173` | `#9AA4B5` | Secondary labels and context |
| `--accent` | `#3451D1` | `#8B9DFF` | Focus, selection and primary emphasis |
| `--on-accent` | `#FFFFFF` | `#0F1217` | Text and icons on solid accent |
| `--success` | `#0F7A55` | `#4CC38A` | Passed or confirmed |
| `--warning` | `#8F5400` | `#E5A84B` | Waiting for intervention or near cap |
| `--danger` | `#C22F45` | `#F2778A` | Blocked, failed or destructive |
| `--brand-blue` | `#4D85FF` | `#4D85FF` | Logo and progress graphics only |

Require **4.5:1 for text** and **3:1 for essential graphics, focus and control edges** against the adjacent rendered color. On the light surface, success text reaches 4.98:1, the control edge 3.08:1 and graphic blue 3.20:1. The hairline reaches only 1.17:1. A separator or shift in tone alone cannot identify a control or selection. Use a visible label, checked mark or contrasting indicator. Test actual composited tints, hover, focus and disabled states in each theme. The [contrast matrix](agent/redesign/DESIGN_PLAN.md#contrast-verification-matrix) covers opaque pairs. The [v2 prototype audit](agent/redesign/PROTOTYPES_V2.md#verification) measured a 4.86:1 minimum for sampled text.

Neutral primary actions pair `--text` with `--bg`. For an accent fill use `bg-primary text-primary-foreground`. The raw `--accent-foreground` maps to `--on-accent`. Preserve legacy Tailwind `--color-accent` → `--surface` and `--color-accent-foreground` → `--text` for neutral hovers. New code names the surface and text roles directly.

## Surfaces and depth

Separate groups with space first. Prefer rows and tables for repeated data. Use `--hairline` (`--border`) on sections and panels. Keep `--border-control` off cards, tabs, pills and buttons. Give related choices one shared track. Raise only the selected choice and retain a separate focus indicator.

| Token | Light | Dark |
| --- | --- | --- |
| `--panel` | `--bg` | 96% surface, 4% text |
| `--surface-raised` | `--bg` | 94% surface, 6% text |
| `--evidence-surface`, `--segmented-track` | `--surface` | `--surface` |
| `--shadow-card` | 1px/2px and 4px/12px offset/blur at 4% and 3% | 1px inset top highlight at 4% white |
| `--shadow-float` | 12px/36px at 14% | 12px/36px at 36% black |

Use `--shadow-card` sparingly on a panel or raised selection. Reserve `--shadow-float` for menus, dialogs, drawers and toasts. Use `--scrim` behind modal surfaces (12% background mixed with 46%-opaque dark ink).

Mix the following in sRGB with `--panel` as the remainder. Use tints behind labels and full-strength ink for the text. Keep comparison series neutral and distinguish chart series with labels, symbols and dashes.

| Background | Contribution |
| --- | --- |
| `--surface-hover` | 5% text |
| `--tint-accent`, `--tint-warning` | 8% accent or warning |
| `--tint-success`, `--tint-danger` | 7% success or danger |
| `--diff-add-bg`, `--diff-del-bg` | 6% success or 5% danger |

## Type, space and shape

Self-host Geist Sans and Geist Mono through `next/font/google`. The build fetches the variable fonts and the app serves them locally. Use Sans throughout the interface, including the wordmark and the entire headline. Reserve Mono for paths, identifiers, code, terminal output and diffs. Write in sentence case. Keep prose within 75ch. Use tabular figures for comparisons, amounts and time, and retain currency precision.

| Token | Size / line height in px at a 16px root | Role |
| --- | --- | --- |
| `--text-meta` | 12 / 16 | Units and timestamps |
| `--text-caption` | 13 / 20 | Row context, compact controls and code |
| `--text-ui` | 14 / 20 | Default interface |
| `--text-body` | 16 / 24 | Prose and mobile fields |
| `--text-section` | 20 / 28 | Section heading |
| `--text-title` | 24 / 32 | Compact page title |
| `--text-display` | 32 / 40 | App H1 |
| `--text-hero-sm`, `-md`, `-lg`, `-xl` | 40 / 44, 48 / 52, 56 / 60, 72 / 76 | Marketing only |

Use rem units. Set body and code at 400 with normal tracking. Use 500 for controls and balanced headings, with −0.025em on headings and −0.035em on display type. Reserve 550–600 for short emphasis. The desktop landing headline typically sits at 56–58px. Allow wrapping at narrow widths and zoom.

- Use a 4px grid with steps of 4, 8, 12, 16, 24, 32, 48 and 64px. Page gutters grow from 16px at 375 to 24px at 768 and 32px at 1280 and above.
- Use 7px control, 12px panel and 14px dialog radii. Standard icons are 16px. Use `--target` for minimum hit areas, 36px on desktop and 44px at widths up to 768px or with a coarse pointer.
- Let rows grow. Use shrinkable grid columns, `min-width: 0`, wrapping names and locally scrollable code. Respect safe areas and keep focused controls and anchor targets clear of sticky headers.

## Motion

Animate **transform and opacity only**. Keep actions interruptible. Use the installed `motion` library for enhanced interactions and load `lenis` only in the marketing walkthrough if keyboard, touch and anchors retain native behavior. Lazy-load heavy demos, plots and viewers. Avoid WebGL, new animation dependencies, theme wipes, decorative loops and repeated section entrances.

### Marketing — expressive

Play the simulated Run Track once after hydration. Offer Pause, Resume and Replay. Start immediately, advance every `--dur-base` (320ms), hold an extra `--dur-slow` (700ms) for the human decision and fade evidence over `--dur-fast` (180ms). Use `--ease-out-cubic` (`cubic-bezier(0.16, 1, 0.3, 1)`). Announce the final verdict once without moving focus.

Use four labeled native radios. Safe change reaches PR Created. A No-Go Zone stops at Gate 1. Over budget stops at Sandbox. Diff drift stops at Gate 2. A new choice cancels the previous sequence. Inspecting a reached step pauses playback. Keep the summary readable before hydration.

Use one scroll-linked walkthrough at `#how-it-works`. As intent, decision and outcome cross the viewport center, show the corresponding evidence in normal document flow. Never force scroll or start a second autoplay. Scale the example spend fill from its start edge over 700ms, stop at the cap and show the refused increment.

### App — calm and responsive

Use the same timings for shared controls on public pages. Enter with `cubic-bezier(0.2, 0, 0, 1)` and exit with `cubic-bezier(0.4, 0, 1, 1)`.

| Duration | Feedback |
| --- | --- |
| `--duration-press` · 120ms | Hover, press, approve/reject feedback and a direct swap to the final number |
| `--duration-menu` · 160ms | Menus, popovers, new live rows (4px and fade) and diff contents revealed in normal flow |
| `--duration-dialog` · 220ms | Dialogs and drawers |

Show pending decisions until the server responds. Preserve the shell, reading position and focus. Change themes immediately. Default to ordinary navigation. Only enhance explicit Runs list ↔ review links when the installed router, React types and browsers support it cleanly. Avoid snapshots across permission changes or secret displays.

**Reduced motion in both modes.** Honor `prefers-reduced-motion: reduce` in CSS and JavaScript. Cancel timers, smooth scrolling and view transitions. Show the final verdict and meter immediately. Keep manual selection and evidence navigation usable and present the walkthrough as static sections.

## Shared components and states

Compose shared primitives for buttons, fields, tabs, menus, dialogs, tables, feedback and disclosures. Keep one root main landmark, one page H1 and a focusable skip target. Use links for destinations and buttons for actions. Give every icon button a name and hide duplicate icons. Use a 2px accent focus-visible ring with a 2px contrasting gap. Support forced colors. Trap focus in modal dialogs, allow Escape where appropriate and restore the trigger.

| State | What people need |
| --- | --- |
| Loading | Reserve the final layout with static skeletons and one busy or status announcement. |
| Empty | Explain what belongs here and offer one permitted action or a way to clear filters. |
| Error | Say what failed, retain drafts and provide a safe retry. Associate field errors and focus the first invalid field. |
| Success | Confirm the result politely with the same verb as the action, such as “Save” and “Saved”. |

## Review checklist

- [ ] Check 375, 768, 1280 and 1440px in light and dark, including zoom, long names, large numbers and zero items. Keep horizontal scrolling local to code.
- [ ] Check keyboard order, skip links, focus visibility and return, icon labels and touch targets.
- [ ] Measure text and essential control contrast in every rendered state. Verify status without color.
- [ ] Exercise loading, empty, error and populated or success states. Check layout stability as fonts and data arrive.
- [ ] Inspect both motion modes, reduced motion, playback controls, spend limits and every stop on the Run Track.
