# Landing Redesign — Verteal-grade Minimal + Cinematic Motion

Date: 2026-09-03
Status: approved design, awaiting spec review
Scope: `apps/web` landing only. No backend, no API, no shared UI changes.

## Intent

Rebuild landing as full page with Verteal-level minimalism/polish/motion, original design for DevOrbyx. Keep dark governance hero identity, transition to light minimal body (hybrid, user-approved). No copying Verteal assets.

## Current state (verified)

- `apps/web/src/app/page.tsx:23` renders `<Hero />` only.
- `apps/web/src/components/landing/hero.tsx:9` — dark sovereign hero, 2-col copy + `PolicyTerminal`, ticker.
- `apps/web/src/components/landing/hero-copy.tsx:22` — `HeroLine` blur-fade reveal, `EASE_OUT`.
- `apps/web/src/components/landing/hero-background.tsx:13` — orbs + dot-grid + rule grid + cursor spotlight + grain.
- `apps/web/src/components/landing/policy-terminal.tsx:113` — live policy event feed, 2.2s interval.
- `apps/web/src/components/landing/hero-ticker.tsx:47` — CSS ticker loop.
- `apps/web/src/app/globals.css:237` — hero utilities, oklch palette, ticker keyframes, reduced-motion guard.
- `apps/web/src/lib/ease.ts:5` — `EASE_OUT`, springs canonical.
- Deps: `motion@13.1.0`, `next@16.3`, Tailwind v4, `DM Sans` + `Instrument Serif` + `JetBrains Mono`. No Lenis yet.

## Architecture

`page.tsx` becomes composition only:

`Nav` + `Hero(dark, polished existing)` + `LogoStrip` + `Features(bento)` + `HowItWorks(01–04)` + `LivePolicyDemo` + `PricingTeaser` + `FAQ` + `FinalCTA` + `Footer`

Rules:

- New files only under `apps/web/src/components/landing/`. Reuse `button.tsx`, `card.tsx`, `badge.tsx`, tokens in `globals.css`.
- Shared `Reveal` primitive generalizes `HeroLine` for scroll (`whileInView`, once, blur+y, `EASE_OUT`). All sections use it; no bespoke reveal code.
- Lenis smooth scroll isolated in `landing/providers` or `SmoothScroll` client component, disabled on `prefers-reduced-motion`, destroyed on unmount. If Lenis proves janky, fallback: CSS smooth + `motion` only (ponytail ladder rung 4 before dep).
- Dark→light seam: hero stays dark (`oklch(0.1448 0 0)`-family, existing orbs). Body uses light tokens already in `:root` (`--background oklch(1 0 0)`). Single hard transition after ticker, with hairline border + 40px blend — no gradient wash.

## Sections & components

1. `nav.tsx` — fixed, blur on scroll, logo + links (Product, How it works, Pricing, Docs) + Sign in + Start governed. Mobile sheet via existing `sheet.tsx`.
2. `hero.tsx` (polish, not rebuild) — tighten tracking, keep 3-line headline + serif italic. Add: slow orb drift (60s CSS), magnetic CTA (spring on pointer), scroll cue, stat pills keep.
3. `logo-strip.tsx` — mono micro-label "trusted by engineering leads" + 5-6 text wordmarks, low opacity, marquee on mobile only.
4. `features.tsx` — bento: large card = No-Go Zones w/ mini file-tree blocked rows; cards = spend caps, blast-radius meter, audit log. Hairline borders, serif italic accents.
5. `how-it-works.tsx` — Verteal-like 01–04 (Connect, Set policy, Agents work, Review), sticky number column, scroll reveal stagger 0.08.
6. `live-demo.tsx` — reuse `PolicyTerminal` + interactive policy toggles (cap slider, zone path input) that filter feed. Client-only, static fallback SSR.
7. `pricing-teaser.tsx` — 2 tiers, reuse pricing page copy, CTA to `/pricing`.
8. `faq.tsx` — accordion (Base UI or native), 5 items max.
9. `final-cta.tsx` — dark panel inset on light body, dot-grid, single CTA.
10. `footer.tsx` — columns, status dot, legal links.

## Motion spec

- Tokens: `EASE_OUT [0.16,1,0.3,1]`, duration 0.55 hero / 0.7 scroll, stagger 0.08.
- Cursor spotlight exists; add `pointer:fine` only, no touch.
- Ticker: keep CSS keyframes, pause on hover.
- Terminal feed: keep 2.2s, pause when offscreen (IntersectionObserver) + `useReducedMotion` static.
- Respect `prefers-reduced-motion` everywhere (existing global CSS guard + JS gates).

## Copy (locked direction, words editable in plan)

H1: "Give agents a role. Not the keys." Sub: spend caps, No-Go Zones, blast-radius limits — enforced before AI code touches repo. CTAs: Start governed → `/sign-in`, See guardrails → `/developers`.

## Error handling / edge

- No data fetching; all static + client simulation. No error boundaries needed beyond default.
- Lenis fails to load → no-op, native scroll.
- Fonts fail → system fallback stacks already defined.
- Mobile: single col, terminal below copy, ticker static if reduced motion.

## Testing

- `bun run typecheck --filter=@devorbyx/web`, `bun run build --filter=@devorbyx/web`.
- Playwright smoke: hero visible, CTA hrefs, no horizontal overflow 375/1440, reduced-motion static render.
- Lighthouse: no new blocking assets; Lenis + motion only.

## Out of scope

- No Verteal copy/assets. No new color system. No backend. No auth changes. No per-function test suites (one Playwright smoke only).
