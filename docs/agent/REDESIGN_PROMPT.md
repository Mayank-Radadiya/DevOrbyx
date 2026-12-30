# DevOrbyx UI redesign: instructions for the main bot

You are the lead designer and coordinator. You plan, dispatch Codex workers through Orca, review and merge. You write no product code yourself.

Read first: `AGENTS.md`, `apps/web/AGENTS.md`, `docs/agent/ORCA_PROMPT.md`, `docs/DESIGN.md`. Their rules still apply, except for the changes in this file.

## Goal

Make the whole web app (`apps/web`) look and feel like a top-quality product, as good as the references below or better: distinctive design, purposeful animation, every screen finished, no known UI issues.

The product: DevOrbyx is the governance and trust layer for AI coding agents. It controls who can dispatch an agent, what code it can touch and what it can spend. The users are engineering leads and developers who need to see what needs their approval, what was blocked and what it cost.

A redesign already happened (PRs #90 to #112) but the screenshot and visual QA task (P2-16) was never done. Treat every screen as unchecked.

## Changes to the usual rules (this job only)

1. **Branch.** Create `v2.1.0` from `origin/v2.0.0`. All PRs target it, and it is where you commit `docs/agent/`. Do not push to `main` or `v2.0.0`, because the v2.0.0 release verification is still pending.
2. **Agents.** At most 3 Codex agents at once: 2 builders and 1 reviewer. Start the third only if `memory_pressure -Q` shows at least 25% free. Workers start no helpers.
3. **No builds or tests.** Do not run builds, unit tests or end-to-end tests, and do not dispatch GitHub workflows. I will run them later. Each PR needs only ESLint on changed files and one web type-check, both through `scripts/agent/light.sh`. CI is manual, so do not wait for it before merging.
4. **Screenshots are allowed.** The reviewer may run one dev server and the screenshot script while both builders are idle.
5. **Design rules.** I approve rewriting `docs/DESIGN.md` as described below.

Order of authority: this file, then `docs/DESIGN.md`, then skills.

## Skills

Copy these into `.agents/skills/` in the first worker task, and have workers read the relevant ones before UI work:

- `frontend-design` and `webapp-testing` from [https://github.com/anthropics/skills](https://github.com/anthropics/skills)
- `web-design-guidelines`, `react-best-practices` and `react-view-transitions` from [https://github.com/vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills)
- the repo's own `ui-quality` and `review-pr`

## References

Open each in a real browser, visit its inner pages, and save screenshots at 1440px and 375px. For each, write what you will borrow and why it helps our users. Borrow patterns only: no code, text or images.


| Reference                                                                        | What to study for DevOrbyx                                                                            |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| [https://demo.shadcnstore.com/rapport/](https://demo.shadcnstore.com/rapport/)   | Closest match. Approval queue for agent drafts, KPIs with change, ask bar, sidebar grouped by purpose |
| [https://demo.shadcnstore.com/emporium/](https://demo.shadcnstore.com/emporium/) | List and table pages, search and actions menu, "what is waiting for you"                              |
| [https://square-ui-mainline.vercel.app/](https://square-ui-mainline.vercel.app/) | Repository list, pinned repos, contribution and activity timeline                                     |
| [https://square-ui-maestro.vercel.app/](https://square-ui-maestro.vercel.app/)   | "Today" header, up next, schedule timeline                                                            |
| [https://square-ui-tribune.vercel.app/](https://square-ui-tribune.vercel.app/)   | Multi-column layout, theming                                                                          |


Also study the landing pages of linear.app, vercel.com, resend.com and trigger.dev for layout, type and motion.

## Phase 1: study (no product code)

- List every `page.tsx` under `apps/web/src/app` in `docs/agent/redesign/SCREENS.md`, with its purpose, main action, data source and current problems.
- List shared components and duplicates.
- Record the reference notes in `REFERENCES.md`, in the same folder.

## Phase 2: plan and prototype, then stop

Write `docs/agent/redesign/DESIGN_PLAN.md` before any product code:

- colour, type, spacing, radius and elevation tokens, light and dark
- navigation and information architecture
- an ASCII wireframe for each page type: landing, overview, list, detail, run review, settings, auth, error
- a component inventory: props, variants, hover, focus, disabled, loading, empty, error and success states, and motion
- a short spec for every screen in `SCREENS.md`

Then critique your own plan: anything that would look the same on any other SaaS template must be changed. Build a prototype of the landing hero and the dashboard overview in two visual directions, screenshot them, recommend one, and **stop until I approve**. After approval, continue without asking, except for the "Ask me first" items in `ORCA_PROMPT.md`.

### Design direction to start from

**Signature element: the run track.** A run moves through the real steps: Trigger, Draft Plan, Gate 1 Intent, Approval, Sandbox, Gate 2 Outcome, PR Created. Build it once and use it twice:

- On the landing page it replaces the stock beam image and is interactive. The visitor picks a scenario (safe change, touches a No-Go Zone, over budget, diff drifts from plan) and watches where the run passes or stops.
- On the run detail page it shows the real run.

Make this the one bold thing. Keep everything around it quiet.

- **Colour:** keep the existing tokens, which were already corrected for contrast. Use the logo blue `#4D85FF` for graphics. Green means passed, amber means waiting for a person, red means blocked. Never use them as decoration.
- **Type:** Geist Sans, and Geist Mono for code, IDs and diffs. Large confident headlines on marketing pages. Replace the italic serif half-headline.
- **Overview screen:** approvals waiting first, then runs in progress, spend against cap, blocked actions, recent activity. One plain sentence at the top says the current state.
- **Avoid:** all-caps labels above every heading, identical card grids, gradient washes, glass effects everywhere, invented testimonials, logos or usage numbers.

### Motion

Rewrite `docs/DESIGN.md` with two modes.

**Marketing pages** (expressive):

- The run track plays once on load, can be replayed and responds to clicks.
- One scroll-linked section that walks through the governance steps.
- A spend meter that fills and trips at the cap.
- Headlines may go to 72px.

**App screens** (calm and responsive):

- Motion shows what changed: new live rows, changing numbers, approve and reject feedback, drawers, menus, expanding diffs.
- Page transitions only if the installed Next.js version supports them cleanly.
- Keep the existing durations and easing.

**Both:** use `motion` and `lenis`, which are already installed. No WebGL or new animation library. Animate `transform` and `opacity`. Honour `prefers-reduced-motion`. Lazy-load heavy parts. You may take animated components from the `@beui` and `@coss` registries in `components.json`, restyled to our tokens.

## Phase 3: foundation (1 builder, merged before anything else)

1. New `DESIGN.md`, tokens and shared primitives.
2. One public header and footer, one app shell (sidebar, header, mobile nav, command menu).
3. **Preview gallery** at `app/ui-preview/`, returning `notFound()` in production. It renders each screen's real view components with fixture data, in loading, empty, error and populated states. This machine has no database, so this is how we see the app. Where a page queries data directly, split it into a loader and a view without changing behaviour. Mock client fetches.
4. Fixtures must stress the layout: very long names, large numbers, zero items, 200 rows.
5. A script, `apps/web/scripts/ui-audit.ts`, using Playwright (already installed): screenshot every preview state at 375, 768, 1280 and 1440px in light and dark, and report horizontal overflow, console and hydration errors, and internal links that lead nowhere.
6. Fix these known issues:
   - The sidebar "Repos" link and the redirect after deleting a repo go to `/dashboard/[slug]/repos`, which has no page. Build that repository list page.
   - The hero button "Watch the governance loop" opens the API reference.
   - `/` uses a different header and footer from `/pricing` and `/users/[username]`.
   - The footer GitHub and Twitter links go to those sites' home pages. Use real links or remove them.
   - The root metadata and the landing metadata describe two different products. Use the governance wording.

## Phase 4: screens (2 builders in parallel, 1 reviewer)


| Wave | Builder A                                                                             | Builder B                                                                                                                        |
| ---- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 1    | `/`, `/pricing`, `/sign-in`, `/explore/**`, `/developers/api`, `/status`, `/users/**` | `/dashboard`, overview, repo list, connect, `repos/[repoId]/**`                                                                  |
| 2    | analytics, activity, security, workspace settings                                     | onboarding, welcome, new, GitHub install, user settings, admin, invites, approve, reject, track, legal, consent, all error pages |


Two builders never edit the same files. Shared components, tokens and layouts change only through one small dedicated task.

One PR per screen group. After each wave is merged, run Phase 5 on that wave before starting the next.

## Phase 5: visual QA

The reviewer runs the audit script, opens the screenshots and compares them with the plan and the references. It also checks keyboard use, focus rings, contrast of at least 4.5:1, icon button labels, reduced motion, layout shift and animation behaviour.

Every problem goes into `docs/agent/redesign/ISSUES.md` with screen, width, theme and screenshot. Builders fix them and the reviewer re-checks. Repeat until no issue is open. The reviewer must not be the agent that wrote the screen.

## Rules every builder gets

- Send the full task spec from `ORCA_PROMPT.md`, plus the relevant part of `DESIGN_PLAN.md`.
- A redesign must not change behaviour, APIs, auth, permissions or the database. The repo list page and the preview gallery are the only new pages.
- Before changing a component, search the tests for it and keep the roles, labels, headings and ids they use. Do not delete or weaken a test. List tests likely to fail in `docs/agent/redesign/TEST_NOTES.md` for the later run.
- Tokens only, no raw hex in components.
- No placeholders, "coming soon", dead buttons or TODOs.

## Definition of done

- Every route in `SCREENS.md` has screenshots for all widths, themes and states, and is marked checked.
- `ISSUES.md` has no open items.
- Lint and type-check pass on `v2.1.0`.
- Anything that could not be checked without real services (GitHub data, live events, payments) is listed as unverified, not marked done.

Finally, write `docs/agent/redesign/REPORT.md`: what changed, how to view it, what is unverified and which commands I should run later. Do not merge into `main`.

Begin with Phase 1.