# Redesign reference study

DevOrbyx gives engineering leads and developers three things to find quickly: decisions waiting on them, what policy blocked, and what a run cost. The references below inform layout and behavior. Screenshots are research evidence. Use DevOrbyx’s own interface, wording, tokens and assets in the redesign.

## Capture inventory

Every listed URL returned HTTP 200 in Chromium. All nine references were captured, with no partial or blocked sites. The table links each of the 68 PNGs.

| Reference | Status | Pages and states visited | Screenshots saved | Primary mode |
| --- | --- | --- | --- | --- |
| [Rapport](https://demo.shadcnstore.com/rapport/) | Captured | Today; Review queue and inline draft; Deals list; Linked deal and history tabs; General settings | [home 1440px](screenshots/refs/rapport-home-1440.png) / [home 375px](screenshots/refs/rapport-home-375.png)<br>[review 1440px](screenshots/refs/rapport-review-1440.png) / [review 375px](screenshots/refs/rapport-review-375.png)<br>[deals 1440px](screenshots/refs/rapport-deals-1440.png) / [deals 375px](screenshots/refs/rapport-deals-375.png)<br>[deal-detail 1440px](screenshots/refs/rapport-deal-detail-1440.png) / [deal-detail 375px](screenshots/refs/rapport-deal-detail-375.png)<br>[settings 1440px](screenshots/refs/rapport-settings-1440.png) / [settings 375px](screenshots/refs/rapport-settings-375.png) | Light |
| [Emporium](https://demo.shadcnstore.com/emporium/) | Captured | Overview; Needs attention on Overview, scrolled; Orders list; Order detail; Order detail with actions menu open | [home 1440px](screenshots/refs/emporium-home-1440.png) / [home 375px](screenshots/refs/emporium-home-375.png)<br>[waiting 1440px](screenshots/refs/emporium-waiting-1440.png) / [waiting 375px](screenshots/refs/emporium-waiting-375.png)<br>[orders 1440px](screenshots/refs/emporium-orders-1440.png) / [orders 375px](screenshots/refs/emporium-orders-375.png)<br>[order-detail 1440px](screenshots/refs/emporium-order-detail-1440.png) / [order-detail 375px](screenshots/refs/emporium-order-detail-375.png)<br>[order-actions 1440px](screenshots/refs/emporium-order-actions-1440.png) / [order-actions 375px](screenshots/refs/emporium-order-actions-375.png) | Light |
| [Mainline](https://square-ui-mainline.vercel.app/) | Captured | Home and pins; Contribution activity on Home, scrolled; Repositories list; Repository detail | [home 1440px](screenshots/refs/mainline-home-1440.png) / [home 375px](screenshots/refs/mainline-home-375.png)<br>[activity 1440px](screenshots/refs/mainline-activity-1440.png) / [activity 375px](screenshots/refs/mainline-activity-375.png)<br>[repositories 1440px](screenshots/refs/mainline-repositories-1440.png) / [repositories 375px](screenshots/refs/mainline-repositories-375.png)<br>[repo-detail 1440px](screenshots/refs/mainline-repo-detail-1440.png) / [repo-detail 375px](screenshots/refs/mainline-repo-detail-375.png) | Light |
| [Maestro](https://square-ui-maestro.vercel.app/) | Captured | Today; Correspondence and selected message; Season calendar | [home 1440px](screenshots/refs/maestro-home-1440.png) / [home 375px](screenshots/refs/maestro-home-375.png)<br>[correspondence 1440px](screenshots/refs/maestro-correspondence-1440.png) / [correspondence 375px](screenshots/refs/maestro-correspondence-375.png)<br>[season 1440px](screenshots/refs/maestro-season-1440.png) / [season 375px](screenshots/refs/maestro-season-375.png) | Light |
| [Tribune](https://square-ui-tribune.vercel.app/) | Captured | Home; Home after theme toggle; Activity; Statistics | [home 1440px](screenshots/refs/tribune-home-1440.png) / [home 375px](screenshots/refs/tribune-home-375.png)<br>[dark 1440px](screenshots/refs/tribune-dark-1440.png) / [dark 375px](screenshots/refs/tribune-dark-375.png)<br>[activity 1440px](screenshots/refs/tribune-activity-1440.png) / [activity 375px](screenshots/refs/tribune-activity-375.png)<br>[statistics 1440px](screenshots/refs/tribune-statistics-1440.png) / [statistics 375px](screenshots/refs/tribune-statistics-375.png) | Light by default, dark after toggle |
| [Linear](https://linear.app) | Captured | Landing hero; Workflow section, scrolled; Reviews feature | [home 1440px](screenshots/refs/linear-home-1440.png) / [home 375px](screenshots/refs/linear-home-375.png)<br>[scroll 1440px](screenshots/refs/linear-scroll-1440.png) / [scroll 375px](screenshots/refs/linear-scroll-375.png)<br>[reviews 1440px](screenshots/refs/linear-reviews-1440.png) / [reviews 375px](screenshots/refs/linear-reviews-375.png) | Dark hero, light announcement |
| [Vercel](https://vercel.com) | Captured | Landing hero; Product examples, scrolled; Sandbox feature | [home 1440px](screenshots/refs/vercel-home-1440.png) / [home 375px](screenshots/refs/vercel-home-375.png)<br>[scroll 1440px](screenshots/refs/vercel-scroll-1440.png) / [scroll 375px](screenshots/refs/vercel-scroll-375.png)<br>[sandbox 1440px](screenshots/refs/vercel-sandbox-1440.png) / [sandbox 375px](screenshots/refs/vercel-sandbox-375.png) | Light |
| [Resend](https://resend.com) | Captured | Landing hero; Integrations selector, scrolled; Pricing | [home 1440px](screenshots/refs/resend-home-1440.png) / [home 375px](screenshots/refs/resend-home-375.png)<br>[scroll 1440px](screenshots/refs/resend-scroll-1440.png) / [scroll 375px](screenshots/refs/resend-scroll-375.png)<br>[pricing 1440px](screenshots/refs/resend-pricing-1440.png) / [pricing 375px](screenshots/refs/resend-pricing-375.png) | Dark |
| [Trigger.dev](https://trigger.dev) | Captured | Landing hero; Default example and proof section, scrolled; Human approval example selected; AI agents feature | [home 1440px](screenshots/refs/trigger-home-1440.png) / [home 375px](screenshots/refs/trigger-home-375.png)<br>[scroll 1440px](screenshots/refs/trigger-scroll-1440.png) / [scroll 375px](screenshots/refs/trigger-scroll-375.png)<br>[scenario 1440px](screenshots/refs/trigger-scenario-1440.png) / [scenario 375px](screenshots/refs/trigger-scenario-375.png)<br>[ai-agents 1440px](screenshots/refs/trigger-ai-agents-1440.png) / [ai-agents 375px](screenshots/refs/trigger-ai-agents-375.png) | Dark |

Playwright drove one headless Chromium instance at a time, with one page and one context open at a time. PNGs are viewport captures at 1440 × 900 and 375 × 812 CSS pixels. Both widths were navigated independently. I visually inspected every saved PNG at its original size or in a contact sheet and compared it with rendered headings and controls, HTTP responses and the browser’s animation inventory. Color and density notes are qualitative. A scroll screenshot shows one position; an animation reported by the browser may belong to a small element elsewhere on that page.

## App references

### 1. Rapport

| Page or state | Chromium URL | 1440px | 375px |
| --- | --- | --- | --- |
| Today | [/](https://demo.shadcnstore.com/rapport/) | [1440px](screenshots/refs/rapport-home-1440.png) | [375px](screenshots/refs/rapport-home-375.png) |
| Review queue and inline draft | [/rapport/review](https://demo.shadcnstore.com/rapport/review) | [1440px](screenshots/refs/rapport-review-1440.png) | [375px](screenshots/refs/rapport-review-375.png) |
| Deals list | [/rapport/deals](https://demo.shadcnstore.com/rapport/deals) | [1440px](screenshots/refs/rapport-deals-1440.png) | [375px](screenshots/refs/rapport-deals-375.png) |
| Linked deal and history tabs | [/rapport/deals/deal_001](https://demo.shadcnstore.com/rapport/deals/deal_001) | [1440px](screenshots/refs/rapport-deal-detail-1440.png) | [375px](screenshots/refs/rapport-deal-detail-375.png) |
| General settings | [/rapport/settings](https://demo.shadcnstore.com/rapport/settings) | [1440px](screenshots/refs/rapport-settings-1440.png) | [375px](screenshots/refs/rapport-settings-375.png) |

- **Layout and navigation.** The desktop workspace sidebar promotes Today, For review and Tasks, groups pipeline, records and reporting, and puts Settings near the account. A slim header retains search and the ask shortcut. Today opens with a dated sentence, a large ask composer and four KPI tiles; the review queue sits farther down. At 375px the sidebar gives way to a header toggle, search and ask become icons, KPIs sit in a horizontal strip, and settings groups become a selector.
- **Type, density and color.** The roughly 30px heading, 13–14px interface text and monospaced-looking figures make the summary easy to scan. Deal rows use two text lines and thin rules. Mobile swaps columns for labeled rows that still show amount, stage and risk. White panels sit on pale gray-green. Green carries brand and approval controls, amber explains a review caveat and red calls out specific exceptions.
- **Components and motion.** The ask entry point offers suggested queries and a record-mention control. KPIs pair deltas with named comparison periods. The queue groups proposals by agent. Its inline draft shows the source, age, warning, before/after values, evidence for each edit, a projected impact strip and approve/dismiss controls. Deals adds counted scopes, search and sortable headings. Its detail view puts a stage strip above amount, forecast and next step, with separate activity and history tabs. The current stage can sit outside the visible portion of the strip on mobile. Chromium reported CSS entrance/pulse animations on Today. The queue and settings screenshots show resting states; approval was not submitted.
- **Borrow.** Put an approval count in navigation and the queue above the ask tool on Overview. In Run Review, show the policy reason and evidence adjacent to each proposed change, then show the expected spend impact next to the decision. A lead can review scope and cost together; a developer can trace a block back to a concrete change.
- **Leave behind.** The four interchangeable KPI tiles, fixed demo bar, horizontally clipped tabs and blanket approval affordance. Approval scope should follow DevOrbyx policy, and every decision needs a reachable control at 375px.

### 2. Emporium

| Page or state | Chromium URL | 1440px | 375px |
| --- | --- | --- | --- |
| Overview | [/](https://demo.shadcnstore.com/emporium/) | [1440px](screenshots/refs/emporium-home-1440.png) | [375px](screenshots/refs/emporium-home-375.png) |
| Needs attention on Overview, scrolled | [/emporium](https://demo.shadcnstore.com/emporium) | [1440px](screenshots/refs/emporium-waiting-1440.png) | [375px](screenshots/refs/emporium-waiting-375.png) |
| Orders list | [/emporium/orders](https://demo.shadcnstore.com/emporium/orders) | [1440px](screenshots/refs/emporium-orders-1440.png) | [375px](screenshots/refs/emporium-orders-375.png) |
| Order detail | [/emporium/orders/ord_3606](https://demo.shadcnstore.com/emporium/orders/ord_3606) | [1440px](screenshots/refs/emporium-order-detail-1440.png) | [375px](screenshots/refs/emporium-order-detail-375.png) |
| Order detail with actions menu open | [/emporium/orders/ord_3606](https://demo.shadcnstore.com/emporium/orders/ord_3606) | [1440px](screenshots/refs/emporium-order-actions-1440.png) | [375px](screenshots/refs/emporium-order-actions-375.png) |

- **Layout and navigation.** A sidebar separates operational objects, tools and account settings. The slim top bar makes search global. Overview leads with a sentence about the current period, while the waiting-work widget groups items by task type. Orders puts search, scopes and filters above the rows. The detail starts with state and action buttons, then splits line items and totals from notes and customer context. At 375px navigation collapses behind a toggle, filters wrap, order rows keep state and amount, and detail panels stack.
- **Type, density and color.** Bold heading and large figures contrast with small comparison labels and compact operational rows. The surface is mostly neutral with fine rules and low-emphasis panels. Monetary values use a fixed-width treatment; colored deltas and status pills stand out against otherwise grayscale charts.
- **Components and motion.** Overview uses counted waiting-work tabs, sparklines and a previous-period baseline. Orders offers searchable, sortable rows and column controls. I opened the order detail’s overflow menu at both widths. It keeps secondary actions together and separates the destructive action with a divider and danger text. Initial chart and value rendering varied between frames. The table and record are more useful as static reading surfaces than as animation references.
- **Borrow.** Add counted decision scopes above Runs and Security, place row actions where the object and current state are visible, and summarize cost for the same filtered population. A lead can triage waiting work and a developer can move from an exception to its evidence. Emporium’s order list offers named scope tabs; the numeric scope counts come from its waiting-work widget.
- **Leave behind.** Tall mobile metric cards, the fixed demo promotion and miniature charts wherever a labeled comparison or a cap meter answers the question.

### 3. Mainline

| Page or state | Chromium URL | 1440px | 375px |
| --- | --- | --- | --- |
| Home and pins | [/](https://square-ui-mainline.vercel.app/) | [1440px](screenshots/refs/mainline-home-1440.png) | [375px](screenshots/refs/mainline-home-375.png) |
| Contribution activity on Home, scrolled | [/](https://square-ui-mainline.vercel.app/) | [1440px](screenshots/refs/mainline-activity-1440.png) | [375px](screenshots/refs/mainline-activity-375.png) |
| Repositories list | [/repositories](https://square-ui-mainline.vercel.app/repositories) | [1440px](screenshots/refs/mainline-repositories-1440.png) | [375px](screenshots/refs/mainline-repositories-375.png) |
| Repository detail | [/repositories/ln-dev7/thresholdctl](https://square-ui-mainline.vercel.app/repositories/ln-dev7/thresholdctl) | [1440px](screenshots/refs/mainline-repo-detail-1440.png) | [375px](screenshots/refs/mainline-repo-detail-375.png) |

- **Layout and navigation.** The sidebar places repository and review destinations first, pins next and discovery lower down. Home uses a metric row, a wider contribution panel beside a language breakdown and pinned repositories before the dated activity feed. The 375px header keeps the sidebar toggle and utilities. The metric grid becomes two columns and the heatmap shows a much narrower time window.
- **Type, density and color.** A roughly 30px overview headline sits over compact UI text. Repository cards separate owner metadata from the name and description. Pale surfaces and thin dividers support dense scanning. Language colors encode categories and the heatmap uses neutral intensity. Those are distinct from governance states.
- **Components and motion.** Pins have a customization control and drag handles, and the contribution calendar has a year selector with a dated activity history below it. The repository list has visibility and pinned filters, language and sort controls, and list/grid options. The detail follows the familiar owner/repository, branch and file hierarchy. Mobile keeps file names and recency, truncates commit summaries and moves the far-right detail tabs out of the first view. The timeline was inspected as a scroll position; pin reordering was not exercised.
- **Borrow.** Give Repos direct links to pinned or recently worked repositories, then show repo-scoped approval counts and latest policy events. Use dated groups in Activity so developers can locate a specific run and leads can connect a blocked action to a repository.
- **Leave behind.** Language rainbows, stars and streaks in governance triage, and full-year heatmaps as the primary way to find an event on a phone.

### 4. Maestro

| Page or state | Chromium URL | 1440px | 375px |
| --- | --- | --- | --- |
| Today | [/](https://square-ui-maestro.vercel.app/) | [1440px](screenshots/refs/maestro-home-1440.png) | [375px](screenshots/refs/maestro-home-375.png) |
| Correspondence and selected message | [/correspondence](https://square-ui-maestro.vercel.app/correspondence) | [1440px](screenshots/refs/maestro-correspondence-1440.png) | [375px](screenshots/refs/maestro-correspondence-375.png) |
| Season calendar | [/season](https://square-ui-maestro.vercel.app/season) | [1440px](screenshots/refs/maestro-season-1440.png) | [375px](screenshots/refs/maestro-season-375.png) |

- **Layout and navigation.** Desktop puts Today, correspondence and calendar destinations above a separate venues group. Today pairs a narrow inbox and up-next column with a wider hour-by-hour schedule. A concise date/status strip sits above both. At 375px the rail disappears, date and counts wrap, and the content becomes a vertical reading order. The inbox preview and schedule can be clipped in the first viewport.
- **Type, density and color.** Small section labels and close-set metadata serve a high-density surface. Hairline dividers do most of the separation. Schedule cards align with times along the left axis; colored edges and outlined tags mark categories.
- **Components and motion.** Inbox rows combine unread marker, sender, subject, age and status. Up next separates the next event from the full schedule. Season presents a time grid that extends past the right edge at 375px. Correspondence separates folders, result rows and the selected message on desktop. Its mobile capture opens directly on the reading pane, with actions above the content. The screenshots show stable calendar and inbox states; event editing was not exercised.
- **Borrow.** Put the active stage and next responsible person next to the run timeline. Label an approval with its owner and age and include the relevant timestamp on the event. Leads can see when intervention is due and developers can tell an approval wait from sandbox execution.
- **Leave behind.** A wall-clock calendar as the primary model for ordered stages, multicolor avatar or category decoration, and dense multi-pane clipping at 375px.

### 5. Tribune

| Page or state | Chromium URL | 1440px | 375px |
| --- | --- | --- | --- |
| Home | [/](https://square-ui-tribune.vercel.app/) | [1440px](screenshots/refs/tribune-home-1440.png) | [375px](screenshots/refs/tribune-home-375.png) |
| Home after theme toggle | [/](https://square-ui-tribune.vercel.app/) | [1440px](screenshots/refs/tribune-dark-1440.png) | [375px](screenshots/refs/tribune-dark-375.png) |
| Activity | [/activity](https://square-ui-tribune.vercel.app/activity) | [1440px](screenshots/refs/tribune-activity-1440.png) | [375px](screenshots/refs/tribune-activity-375.png) |
| Statistics | [/stats](https://square-ui-tribune.vercel.app/stats) | [1440px](screenshots/refs/tribune-statistics-1440.png) | [375px](screenshots/refs/tribune-statistics-375.png) |

- **Layout and navigation.** Desktop uses a rail plus adjacent feed, activity and statistics panes. Each pane has its own heading and filter; feed and activity also have close controls. At 375px home shows the feed alone and the dedicated routes provide the other views. The desktop screenshot itself shows how little room remains for a third pane.
- **Type, density and color.** Pane titles sit around 16px. Short activity rows keep an event, time and available action on one line where space permits. Thin borders and neutral charts separate surfaces. Colorful avatars and event icons dominate the otherwise quiet shell.
- **Components and motion.** The pane filter, overflow actions, pinned item and dedicated activity/statistics routes show ways to offer context within a shared shell. I switched from light to dark at both widths. Neutral surfaces, borders and chart marks changed together, while the event colors stayed recognizable. The screenshots show the resulting state, with no measurement of transition timing or preference persistence.
- **Borrow.** Use a primary run evidence column and an optional context pane for stage history, actor and spend. On phones expose the same context through clearly named sections. A developer can inspect a diff without losing the gate verdict, and a lead can verify cost and ownership in place.
- **Leave behind.** Three mandatory panes, a floating add button over the feed, saturated avatar gradients, and icon-only actions without clear task labels.

## Landing-page references

### 6. Linear

| Page or state | Chromium URL | 1440px | 375px |
| --- | --- | --- | --- |
| Landing hero | [/](https://linear.app) | [1440px](screenshots/refs/linear-home-1440.png) | [375px](screenshots/refs/linear-home-375.png) |
| Workflow section, scrolled | [/](https://linear.app) | [1440px](screenshots/refs/linear-scroll-1440.png) | [375px](screenshots/refs/linear-scroll-375.png) |
| Reviews feature | [/reviews](https://linear.app/reviews) | [1440px](screenshots/refs/linear-reviews-1440.png) | [375px](screenshots/refs/linear-reviews-375.png) |

- **Layout and navigation.** A wide, dark hero sits under an announcement and a horizontal navigation bar. The page uses a narrow headline column; farther down it places a connected workflow across the desktop canvas. At 375px, login and sign-up remain visible beside a compact menu. Supporting use cases stack, and the desktop connector diagram was not visible in the equivalent mobile view.
- **Type, density and color.** Large sans-serif display type, muted secondary text and generous section spacing establish a clear scale. Near-black surfaces, fine edges and restrained highlights carry most of the page. Small diagram labels read as interface text.
- **Components, motion and scroll.** The sticky nav persists past the hero. The Reviews feature page adds a visible demo control and makes review against plans and decisions the next section on mobile. The desktop home sequence names four phases and connects them to a shared foundation, giving the process a shape before the examples. The first landing frame had dim controls and an empty lower hero region. A later frame showed the product preview and readable actions. Chromium reported CSS animations before and after scrolling. No scroll binding or replay behavior was inferred from static frames.
- **Borrow.** Explain the seven DevOrbyx stages in one connected artifact, then show evidence from a single scenario below it. A lead can see where human approval happens; a developer can see why the corresponding check passed or blocked the run.
- **Leave behind.** Very dim text and controls during entry, announcement clutter and a mobile treatment that hides the workflow sequence.

### 7. Vercel

| Page or state | Chromium URL | 1440px | 375px |
| --- | --- | --- | --- |
| Landing hero | [/](https://vercel.com) | [1440px](screenshots/refs/vercel-home-1440.png) | [375px](screenshots/refs/vercel-home-375.png) |
| Product examples, scrolled | [/](https://vercel.com) | [1440px](screenshots/refs/vercel-scroll-1440.png) | [375px](screenshots/refs/vercel-scroll-375.png) |
| Sandbox feature | [/sandbox](https://vercel.com/sandbox) | [1440px](screenshots/refs/vercel-sandbox-1440.png) | [375px](screenshots/refs/vercel-sandbox-375.png) |

- **Layout and navigation.** The desktop hero distributes a short title and actions, one central emblem and a small support column across a broad neutral canvas. Below, a product example sits beside an explanatory column. Mobile folds navigation into a menu, centers the hero and stacks actions and example copy.
- **Type, density and color.** The desktop headline is about 64px and mobile about 48px. A smaller support label is monospaced on mobile. The palette is nearly monochrome, with thin borders and one high-contrast primary action. Whitespace does most of the grouping.
- **Components, motion and scroll.** The header persists down the page. The logo and support treatment varied across desktop and mobile frames. Chromium reported CSS animations at the mobile scroll position; the desktop scroll sample had none active. The sampled example reads as a product visual with adjacent explanation. The Sandbox feature repeats that relationship and puts the graphic below the actions on mobile.
- **Borrow.** Let the landing run track be the sole hero visual. Place a plain proposition and one primary action next to it, then pair one evidence example with a short explanation of what the lead or developer can verify.
- **Leave behind.** The oversized empty vertical gap, logo strip, fading product imagery and any unsubstantiated scale claim.

### 8. Resend

| Page or state | Chromium URL | 1440px | 375px |
| --- | --- | --- | --- |
| Landing hero | [/](https://resend.com) | [1440px](screenshots/refs/resend-home-1440.png) | [375px](screenshots/refs/resend-home-375.png) |
| Integrations selector, scrolled | [/](https://resend.com) | [1440px](screenshots/refs/resend-scroll-1440.png) | [375px](screenshots/refs/resend-scroll-375.png) |
| Pricing | [/pricing](https://resend.com/pricing) | [1440px](screenshots/refs/resend-pricing-1440.png) | [375px](screenshots/refs/resend-pricing-375.png) |

- **Layout and navigation.** Desktop keeps a short left-aligned headline and action group inside a wide hero. Mobile puts the visual above centered copy, collapses navigation into a hamburger, and gives the main action the full content width. The integration selector is a broad icon row on desktop and clips into a horizontal strip at 375px.
- **Type, density and color.** The roughly 96px desktop and 64px mobile serif headline contrasts with simple sans-serif body text. The integration heading steps down to about 56px and the selector uses short labels. Near-black surfaces, subtle borders, light text and gold emphasis mark the active region.
- **Components, motion and scroll.** An understated secondary action sits near the main action. Deeper in the page, clearly labeled integration options sit next to the integration explanation. Pricing places a volume scale directly before price and allowance. At 375px the plans stack under the same scale. The scrolled home views retain a subdued top navigation. Chromium reported CSS and Web Animations API entries. The captures do not establish which hero effects are driven by scroll.
- **Borrow.** Keep scenario labels brief and concrete, with one visible active state and the outcome next to the run track. Use a short primary action and one quieter developer path. Visitors can find their case without reading a long feature list.
- **Leave behind.** Serif display type, ambient glow, a 3D ornament, gold gradient emphasis and a selector that hides important options offscreen.

### 9. Trigger.dev

| Page or state | Chromium URL | 1440px | 375px |
| --- | --- | --- | --- |
| Landing hero | [/](https://trigger.dev) | [1440px](screenshots/refs/trigger-home-1440.png) | [375px](screenshots/refs/trigger-home-375.png) |
| Default example and proof section, scrolled | [/](https://trigger.dev) | [1440px](screenshots/refs/trigger-scroll-1440.png) | [375px](screenshots/refs/trigger-scroll-375.png) |
| Human approval example selected | [/](https://trigger.dev) | [1440px](screenshots/refs/trigger-scenario-1440.png) | [375px](screenshots/refs/trigger-scenario-375.png) |
| AI agents feature | [/product/ai-agents](https://trigger.dev/product/ai-agents) | [1440px](screenshots/refs/trigger-ai-agents-1440.png) | [375px](screenshots/refs/trigger-ai-agents-375.png) |

- **Layout and navigation.** Desktop pairs a broad header with a centered hero, a short description and two actions. The next section introduces a tabbed technical example. At 375px navigation becomes a menu, actions stack, and the technical section uses narrower code and category regions. The scrolled code is visibly clipped to the right.
- **Type, density and color.** The roughly 60px desktop heading drops to 30px on mobile. Sans-serif copy explains the product and mono marks literal code. Fine rules outline the example. Lime makes the primary action distinct, and purple, gradients and colored syntax add competing accents.
- **Components, motion and scroll.** The header stays visible, and example categories appear directly below the hero. Selecting the human-approval tab changed both the explanation and the code. The desktop pairs them side by side, while mobile puts the explanation before the code. The AI agents feature keeps one visible primary action at both widths. Chromium reported CSS and Web Animations API entries. Static frames cannot establish each animation’s trigger or whether the demo plays continuously.
- **Borrow.** Pair each selectable run scenario with grounded evidence, such as a file path, policy, diff excerpt or spend reading. Put the evidence inline beneath the active stage on mobile. Visitors can see how an over-cap or drift case differs from a successful run.
- **Leave behind.** Perspective terminal art, bright competing accents, offscreen evidence and reliance on social proof near the technical demo.

## Cross-reference synthesis

### Signature run track

1. **Make the ordered path explicit.** Use Linear’s connected sequence for Trigger → Draft Plan → Gate 1 Intent → Approval → Sandbox → Gate 2 Outcome → PR Created. Keep the order visible in both the landing simulation and run detail. Render a vertical path at 375px.
2. **Put the next action beside the current stage.** Use Maestro’s up-next pattern to give a waiting approval an owner and age. When blocked, show the blocking rule and the next available action at the stage that stopped the run.
3. **Put verdict and evidence together.** Use Rapport’s before/after and source pairing. Gate 1 shows scope, No-Go Zone findings and expected spend; Gate 2 shows actual diff, drift and spend. Use distinct icons and words for passed, waiting and blocked, with semantic color as a second cue.
4. **Keep supporting context reachable.** Use Tribune’s primary and secondary pane pattern for the active stage and event history. Use Mainline’s dated activity groups when a run spans days. Keep repository identity, actor and timestamps available in both layouts.
5. **Let people compare meaningful scenarios.** Apply Trigger.dev’s example categories and Resend’s named options to safe change, No-Go Zone, over budget and diff drift. Update stage, evidence and spend together. Play once, offer replay and show final states immediately for reduced motion.

### Dashboard Overview

1. **Approvals waiting first.** Take Rapport’s queue count and evidence hierarchy. Start with one plain current-state sentence and a visible queue ordered by need for action.
2. **Runs in progress second.** Use Maestro’s date and up-next hierarchy. Each row names a repository, active stage, next actor or action and elapsed time.
3. **Spend against cap third.** Take Emporium’s explicit comparison baseline. Show settled spend, cap and headroom for the same scope and period. Mark the threshold and label the breached state.
4. **Blocked actions fourth.** Take Emporium’s counted task groups and Rapport’s contextual warnings. Show reason, affected repo and latest occurrence. Open the exact gate and evidence from the row.
5. **Recent activity fifth.** Use Mainline’s dated groups and Tribune’s compact action rows. Preserve who, what and when, with direct links from runs and repositories. Keep the ask tool available through the header.

### Dense lists, tables and review

1. **Counted scopes plus local search.** Use Emporium and Rapport on Runs and Security. Keep active filters and results count visible, and make the default scope clear.
2. **Stable identity and aligned amounts.** Use Mainline’s owner/repo hierarchy and Rapport’s comparable figures. Keep labels, cost and cap readable at every width, with tabular figures for numeric columns and mono for identifiers, code and diffs.
3. **Quiet rows and local actions.** Use thin separators and compact two-line rows that lead with identity and state. Keep rare actions in a labeled overflow menu. Use a visible action for the primary review decision.
4. **Evidence beside the decision.** Combine Rapport’s source-and-change rows with Tribune’s secondary context. On narrow screens, stack decision reason, evidence, risk and cost in a deliberate reading order.
5. **Group settings by scope.** Use Rapport’s workspace, organization and account hierarchy for Settings. Provide a clear current section and a compact selector on mobile. Put policy impact and permission scope next to the control that changes them.

### Landing and marketing

1. Use Vercel’s whitespace and focused visual hierarchy to give the run track the hero. Use Geist Sans and one clear primary action.
2. Use Linear’s workflow framing for a single scroll-linked walkthrough. Keep the steps and terminal outcome readable with reduced motion.
3. Use Resend’s brief selectors and Trigger.dev’s scenario categories. Make all four scenarios visible or directly discoverable at 375px and place the active outcome beside the controls.
4. Use Trigger.dev’s evidence-first layout and Vercel’s paired explanation for an original policy or diff example. Show what failed, where it failed and who can act.
5. Keep surrounding surfaces quiet. Use logo blue for the track graphic, semantic colors at actual state changes and a labeled spend meter that trips at the cap. Let headings, spacing and dividers set the rhythm.

### Mobile lessons at 375px

- Rapport and Emporium keep work identity in a slim bar while moving the sidebar behind a toggle. Preserve visible access to approvals and global search with accessible labels. Settings can replace its inner rail with a section picker.
- Rapport’s list reflows identity, amount and exception into stacked rows. Preserve state, next action and cost in mobile rows before moving secondary fields into detail.
- Mainline’s heatmap narrows, Maestro’s schedule and inbox can clip, and Tribune’s home shows one pane. Prefer a vertical run track and reachable activity or evidence sections instead of shrinking three panes.
- Linear, Vercel, Resend and Trigger.dev collapse public navigation and stack examples or actions. Bring essential copy and controls forward. Keep scrolling inside long code or diff regions and keep all scenario choices discoverable.
- The two demo promotions illustrate how floating content can cover mobile rows. Check the decision controls with long text and scroll, and allow safe-area spacing where necessary.

### Evidence limits

The study covers two viewport sizes and selected public demo interactions. The first attempt to select Trigger.dev’s human-approval example timed out because the control was exposed as a tab. Selecting it through its labeled button element succeeded at both widths. It does not establish intermediate breakpoints, WCAG contrast ratios, keyboard behavior across all controls, animation timing, reduced-motion behavior or the outcome of write actions. The references support design decisions. Product acceptance will come from the preview gallery and visual QA against DevOrbyx’s own tokens and fixtures.
