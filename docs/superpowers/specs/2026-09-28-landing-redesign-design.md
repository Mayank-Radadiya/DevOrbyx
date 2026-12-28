# Landing Redesign — Regulated Editorial (Light Paper)

Date: 2026-09-28
Status: design approved in chat, awaiting spec review
Supersedes: `2026-09-03-landing-redesign-design.md` (described a Hero-only page; current `page.tsx` renders 11 sections)
Scope: `apps/web` landing only. No backend, no API, no dashboard, no auth changes.

## Intent

Rebuild landing into premium billion-dollar SaaS page. User decisions (2026-09-28):

- Ground: light premium paper (not current all-dark ink).
- Story: restructure narrative (not 1:1 polish of 11 sections).
- Copy: rewrite positioning (not frozen).

Constraints: no gradients, no purple AI aesthetic, no generic AI layout, no excessive glassmorphism, no visual clutter. Bar: Linear / Stripe / Vercel / Awwwards.

## Current state (verified 2026-09-28)

- `apps/web/src/app/page.tsx:47-67` — `Nav` + `main.bg-ink` with 11 sections: Hero, CredibilityBar, ProblemFraming, CoreMechanics, GovernanceLoop, PolicyShowcase, Differentiation-v2, SocialProof, PricingSection, FaqSection, FinalCtaSection + Footer. `force-static`, revalidate 3600.
- `apps/web/src/components/landing/` — 18 files: hero, nav, footer, credibility-bar, problem-framing, core-mechanics, governance-loop, policy-showcase, policy-terminal, differentiation-v2, social-proof, pricing-section, faq-section, final-cta-section, surface, section-header, reveal, waitlist-form.
- `hero.tsx:53-99` — HeroBackdrop: hero-beams jpg/avif Ken Burns + sheen sweep + grid + ember + dual gradient overlay + spotlight + grain. Must be deleted in redesign.
- `nav.tsx:42-151` — fixed glass pill on scroll, gradient orbital mark, amber gradient CTA, scroll progress hairline. Must go flat.
- `globals.css:72-98` — landing tokens: ink, ink-raised, ink-sunk, signal amber/emerald/red/indigo, motion speeds. Hero keyframes at 289-475 (kenburns, sheen, shimmer, rail-pulse, hairline-grid, wash-sunk, faq-toggle). Keyframes for hero ambience get deleted; faq-toggle + hairline-rule + wash concept retained in paper form.
- `layout.tsx:11-21` — fonts Geist (sans) + Instrument Serif + JetBrains Mono. Keep. No new webfont.
- `surface.tsx:47-82` — one card primitive with gradient hover rail + lift. Restyle to flat paper card.
- `section-header.tsx:39-69` — one header primitive (p eyebrow + h2 + lede). Keep API, retone for paper.
- `policy-terminal.tsx:95-228` — interactive event feed with Simulate + filter tabs. Keep logic, restyle as paper ticket.
- Deps: `motion@13.1.0`, `next@16.3`, Tailwind v4, lucide-react. No new deps.

## Architecture

`page.tsx` stays composition-only, new order (10 blocks):

`Nav` + `Hero(light)` + `TrustBand` + `Problem` + `GovernanceLoop(4-step)` + `CoreMechanics(bento)` + `PolicyShowcase` + `Comparison` + `ProofPricingFaq` + `FinalCta+Footer(dark panel)`

Rules:

- All new/edited files under `apps/web/src/components/landing/`. Reuse `button.tsx`, `Surface`, `SectionHeader`, `Reveal`/`useSectionEnter`, `WaitlistForm`.
- Delete: `credibility-bar.tsx` (replaced by trust-band), beam assets refs in page metadata (`page.tsx:29-44` hero-beams.jpg), HeroBackdrop/she​en/shimmer/ember CSS.
- Merge: `social-proof.tsx` + `pricing-section.tsx` + `faq-section.tsx` stay as three files but render sequentially inside one sunk band wrapper in `page.tsx` (keeps diffs small, no new file).
- Dark ink (`#131316`) used exactly once: final CTA + footer panel. Everything else paper.
- No data fetching. All static + client simulation (terminal feed). No error boundaries beyond default.
- Copy rewrite lives in section files, not in spec. Spec locks direction (below), words editable during implementation.

## Design system

Aesthetic: Regulated Editorial. Tone: Editorial + Industrial utilitarian.
Differentiation anchor: hairline ledger grid + orbital rule-mark + mono policy ticket on paper.

Tokens (add to `globals.css`, flat only):

- `--paper: #FAF9F7` ground, `--paper-sunk: #F1EFEA` quiet band, `--ink: #131316` text/panel, `--ink-line: rgba(19,19,22,0.08)` hairline, `--accent: #9A3412` burnt amber primary action, `--moss: #166534` allowed, `--brick: #B91C1C` blocked. Amber/moss/brick must pass 4.5:1 on paper for text use; decorative-only uses noted inline.
- Type: Instrument Serif italic for human voice only (max 1 line per section). Geist body. JetBrains Mono 11px eyebrows/labels.
- Spacing: sections `py-24 lg:py-32`, ledger 72px rhythm. Widths: hero/product `7xl`, narrative `6xl`, reading `4xl`.
- Motion: one entrance per section via `useSectionEnter`. Durations from existing `--dur-*` + `EASE_OUT` in `lib/ease.ts`. Hover: border darken only, no lift, no glow. Full `prefers-reduced-motion` freeze (existing global guard kept).
- Banned: any `bg-gradient-*`, purple/indigo decor (indigo signal retired except audit meaning), `backdrop-blur`, `shadow-[0_16px_48px*]` glow, full-viewport images.

DFII: 15 (Impact 4 + Fit 5 + Feasibility 4 + Performance 5 − Risk 3). Execute fully.

## Sections

1. `nav.tsx` — paper, hairline bottom border after 24px scroll. Flat orbital mark (ink ring + amber core, no gradient). Desktop links: Product, How it works, Pricing, Docs. CTA solid ink pill. Mobile keeps existing Sheet, restyled paper.
2. `hero.tsx` — light, asymmetric `1.05fr/0.95fr`. Left: ledger eyebrow `01 — Governance plane`, H1 (direction: "Ship AI code without giving away the keys."), lede ≤2 lines, solid ink CTA + hairline secondary, inline waitlist tertiary. Right: `PolicyTerminal` paper ticket overlapping headline rule by -32px. No backdrop, no beams, no magnetic CTA.
3. `trust-band.tsx` (new, replaces credibility-bar) — sunk band. Mono label + placeholder text wordmarks (ponytail: replace with real customer names when available, text only, no logo images). 3 metrics in serif numerals (repos governed, secrets blocked, cost capped) using real numbers only. Delete 283→0 countdown.
4. `problem-framing.tsx` — 3 cols (Access, Scope, Cost) on paper. Cut Visibility row (folds into Scope copy). Hairline dividers, no red-tint labels (use brick text only).
5. `governance-loop.tsx` — 7 steps → 4: Propose → Gate → Execute → Merge. Desktop horizontal rail with flat dots, mobile vertical. Delete rail-pulse animation; progress is stepped fill only.
6. `core-mechanics.tsx` — keep 7/5 + 4/4/4 bento, restyle cards to flat paper via new Surface. Content unchanged: terminal embed (compact), file tree redaction, blast bar (flat fill + cap tick), approval steps, budget bar. Blast/cost fills solid moss/accent, no gradient.
7. `policy-showcase.tsx` — split: left `.devorbyx.yml` code panel (paper-sunk, mono), right copy + 4-item checklist. The two live `PolicyTerminal` instances are hero ticket and mechanics card A (compact); this section shows static YAML + checklist only.
8. `differentiation-v2.tsx` — keep ledger table structure, paper rows. Rows rewritten vs Copilot/Cursor/DIY agents: access, visibility, context, cost, scope. Flat X/Check icons.
9. `proof-pricing-faq.tsx` — one sunk band, three sub-blocks: (a) 1 lead quote + triad (Open governance / Zero retention / Audit-ready, compact, no tinted cards); (b) pricing Pro featured ink card ($20/mo per repo, 14-day trial), Free + Enterprise hairline cards; (c) FAQ 5 items native details, keep `::details-content` animation.
10. `final-cta-section.tsx` + `footer.tsx` — one dark ink rounded panel on paper: serif-italic headline, single email capture (`WaitlistForm source=final_cta`), docs link. Footer inside same ink, columns Product/Company, status dot, legal links.

## Copy direction (locked, words editable)

- H1: outcome, not mechanism. Direction: "Ship AI code without giving away the keys."
- Sub: who gates, what is capped, where enforced — one sentence.
- CTAs: primary "Start building" → `/sign-in`, secondary "See guardrails" → `/developers`, tertiary waitlist inline.
- Comparison rows frame incumbents as single-player tools vs DevOrbyx governed workflow.
- Proof uses real numbers only; no invented countdowns or stats. Placeholders marked with `ponytail:` + source needed.

## Edge cases

- Fonts fail → system stacks already defined in layout, acceptable.
- Terminal Simulate with reduced motion → static 4 rows, no AnimatePresence.
- Mobile 390px: hero stacks (copy then ticket), loop vertical, bento single col, pricing stacks, no horizontal overflow.
- SEO: keep `page.tsx` metadata shape, swap OG image from hero-beams.jpg to new flat OG (implementer exports one static PNG, no photo shoot).
- Analytics: `WaitlistForm source` values `hero_banner` + `final_cta` preserved.

## Testing

- `bun run --filter=@devorbyx/web typecheck`, `lint`, `next build`.
- Playwright smoke: hero H1 visible, both CTA hrefs resolve, no horizontal overflow at 375/1440, reduced-motion render static, terminal Simulate adds row.
- Lighthouse: no full-viewport image, LCP target <2.5s, contrast axe pass on accent/moss/brick text.
- No per-function unit suites (one smoke only).

## Out of scope

- No backend/API/dashboard/auth/billing logic changes.
- No new routes. Anchor ids `#features #how-it-works #pricing #faq` preserved.
- No new dependencies. No Lenis. No video. No ROI calculator, playground, changelog.
- No Verteal or third-party assets/copy.
