# Regulated Editorial Landing Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the landing page as a light-paper Regulated Editorial page per spec.

**Architecture:** Restyle in place: tokens first, then the two shared primitives (`Surface`, `SectionHeader`), then sections top-to-bottom, then `page.tsx` composition. No new routes, no new deps, no backend changes. Copy rewrite ships with each section's task.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind v4, motion 13.1.0, lucide-react. `bun test --isolate` + `renderToString` for tests.

**Spec:** `docs/superpowers/specs/2026-09-28-landing-redesign-design.md`

## Global Constraints

- Landing only: `apps/web/src/app/page.tsx`, `apps/web/src/components/landing/*`, `apps/web/src/app/globals.css`. No API, no auth, no dashboard, no shared UI.
- Reuse `EASE_OUT` in `apps/web/src/lib/ease.ts`, `useSectionEnter` in `apps/web/src/lib/hooks/use-section-enter.ts`, `Button` in `apps/web/src/components/ui/button.tsx`, `WaitlistForm` in `components/landing/waitlist-form.tsx`.
- Banned: any `bg-gradient-*`, purple/indigo decor (indigo signal retired), `backdrop-blur`, glow shadows, full-viewport images. Flat paper only.
- Every animation gated by `useReducedMotion` + existing `@media (prefers-reduced-motion: reduce)` guard in `globals.css`.
- Anchor ids preserved: `#features` (core-mechanics), `#how-it-works` (governance-loop), `#pricing`, `#faq`. Each keeps `scroll-mt-`.
- `WaitlistForm source` values `hero_banner` + `final_cta` preserved.
- Fonts unchanged: Geist + Instrument Serif + JetBrains Mono from `layout.tsx`. No new webfont.
- Copy direction per spec (H1 outcome-led); exact words editable within the task that owns the section.
- Workdir for all test/typecheck/build commands: `apps/web`.

## Review Focus

- Light text on paper below 4.5:1 (burnt amber body copy) — a visitor with low vision cannot read CTAs; accent text must be `--accent #9A3412` or darker on paper.
- Hero ticket overlapping headline rule clips on 390px — a mobile visitor sees truncated terminal; overlap applies `lg:` only, stacks cleanly below.
- Reduced-motion visitor gets blank terminal — Simulate/AnimatePresence gated off with no static rows rendered; static 4 rows must render when `reduce` is true.
- Anchor jump lands heading under fixed nav — every `#features #how-it-works #pricing #faq` target keeps `scroll-mt-28`.
- Dark CTA panel text reuses `text-white/50` at small sizes — fails contrast on `#131316`; panel body copy must be `text-white/70` minimum.

---

### Task 1: Paper tokens + CSS teardown

**Files:**

- Modify: `apps/web/src/app/globals.css`
- Test: `apps/web/tests/landing-rhythm.test.ts` (rewrite in Task 10; this task keeps CSS compiling)

**Interfaces:**

- Consumes: nothing.
- Produces: `--paper`, `--paper-sunk`, `--ink-line`, `--accent`, `--moss`, `--brick` tokens + `@theme` mappings (`bg-paper`, `text-ink`, etc.) used by Tasks 2–9.

- [ ] **Step 1: Add paper tokens and delete hero ambience CSS**

In `apps/web/src/app/globals.css`: add `:root` tokens `--paper: #FAF9F7`, `--paper-sunk: #F1EFEA`, `--ink: #131316`, `--ink-line: rgba(19,19,22,0.08)`, `--accent: #9A3412`, `--moss: #166534`, `--brick: #B91C1C` plus `@theme` mappings `--color-paper`, `--color-paper-sunk`, `--color-ink`, `--color-accent`, `--color-moss`, `--color-brick`. Delete `hero-kenburns`, `hero-sheen`, `hero-shimmer`, `hero-grid-dark`, `hero-ember`, `rail-pulse` keyframes/classes and the `hero-motion[data-paused]` + mobile grain rules. Keep `signin-noise`, `hairline-grid-dark` (renamed use only if needed by final CTA panel), `hairline-rule`, `wash-sunk` only if referenced — else delete. Keep `faq-toggle`, `::details-content`, reduced-motion guard verbatim.

- [ ] **Step 2: Verify CSS compiles via typecheck**

Run: `bun run typecheck`
Expected: exit 0. Workdir: `apps/web`.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/app/globals.css
git commit -m "feat(landing): paper tokens, remove hero ambience css"
```

### Task 2: Shared primitives go paper

**Files:**

- Modify: `apps/web/src/components/landing/surface.tsx`
- Modify: `apps/web/src/components/landing/section-header.tsx`
- Test: `apps/web/tests/landing-redesign.test.ts` (append)

**Interfaces:**

- Consumes: paper tokens from Task 1, `cn` from `@/lib/utils`.
- Produces: `Surface({signal, interactive, tinted, raised, className, children})` paper card and `SectionHeader({eyebrow, n, title, lede, align, tone, className})` paper header used by Tasks 4–9. Same prop API, no caller signature changes.

- [ ] **Step 1: Write the failing test**

```ts
describe("landing paper primitives", () => {
  it("Surface renders a flat paper card with no gradient rail", async () => {
    const { Surface } = await import("../src/components/landing/surface");
    const html = renderToString(React.createElement(Surface, null, "card"));
    expect(html).toContain("card");
    expect(html).not.toContain("bg-gradient-to-r");
    expect(html).toContain("bg-paper");
  });
  it("SectionHeader renders eyebrow and title", async () => {
    const { SectionHeader } = await import("../src/components/landing/section-header");
    const html = renderToString(
      React.createElement(SectionHeader, { eyebrow: "Test", title: "Hello" })
    );
    expect(html).toContain("Test");
    expect(html).toContain("Hello");
  });
});
```

Append to `apps/web/tests/landing-redesign.test.ts`.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/landing-redesign.test.ts -t "paper primitives"`
Expected: FAIL on `bg-paper`. Workdir: `apps/web`.

- [ ] **Step 3: Implement flat `Surface` in `surface.tsx`**

Paper card: `rounded-2xl border border-ink-line bg-paper`. `tinted` adds faint signal wash via `color-mix` (no gradient). Hover rail becomes 1px top border darken (`hover:border-ink/20`), no `scale-x` gradient span — delete the RAIL map and gradient span. Keep prop API identical. `raised` uses `bg-paper-sunk`.

- [ ] **Step 4: Retone `SectionHeader` in `section-header.tsx`**

Eyebrow `text-ink/50`, headline `text-ink`, lede `text-ink/60`. Serif italic pass-through unchanged. Keep prop API identical.

- [ ] **Step 5: Run test to verify it passes**

Run: `bun test tests/landing-redesign.test.ts`
Expected: PASS. Workdir: `apps/web`.

- [ ] **Step 6: Typecheck**

Run: `bun run typecheck`
Expected: exit 0. Workdir: `apps/web`.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/components/landing/surface.tsx apps/web/src/components/landing/section-header.tsx apps/web/tests/landing-redesign.test.ts
git commit -m "feat(landing): flat paper surface and section header"
```

### Task 3: Nav + Footer go paper

**Files:**

- Modify: `apps/web/src/components/landing/nav.tsx`
- Modify: `apps/web/src/components/landing/footer.tsx`
- Test: `apps/web/tests/landing-redesign.test.ts` (append)

**Interfaces:**

- Consumes: paper tokens.
- Produces: `Nav()`, `Footer()` consumed by page composition in Task 9.

- [ ] **Step 1: Write the failing test**

```ts
describe("landing paper nav footer", () => {
  it("Nav is flat paper with sign-in CTA and no glass pill", async () => {
    const { Nav } = await import("../src/components/landing/nav");
    const html = renderToString(React.createElement(Nav));
    expect(html).toContain('href="/sign-in"');
    expect(html).toContain("Start building");
    expect(html).not.toContain("backdrop-blur");
    expect(html).not.toContain("bg-gradient");
  });
  it("Footer keeps legal and status links", async () => {
    const { Footer } = await import("../src/components/landing/footer");
    const html = renderToString(React.createElement(Footer));
    expect(html).toContain('href="/legal/privacy"');
    expect(html).toContain('href="/status"');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/landing-redesign.test.ts -t "paper nav footer"`
Expected: FAIL on `backdrop-blur` absence. Workdir: `apps/web`.

- [ ] **Step 3: Implement paper `Nav` in `nav.tsx`**

Flat paper bar, hairline bottom border after 24px scroll (`border-ink-line`). Orbital mark redrawn flat (ink ring + amber core, no gradient). Links: Product `#features`, How it works `#how-it-works`, Pricing `#pricing`, Docs (env URL). Solid ink pill CTA → `/sign-in`. Delete scroll progress hairline, glass pill, gradient CTA, shimmer. Mobile Sheet kept, paper styled. Hide-on-scroll behavior kept.

- [ ] **Step 4: Implement ink `Footer` in `footer.tsx`**

Footer becomes part of the final dark ink panel family: `bg-ink text-white`, flat (delete ember spill + noise + gradient hairline). Columns Product/Company + status dot + legal row kept, link hrefs unchanged.

- [ ] **Step 5: Run test to verify it passes**

Run: `bun test tests/landing-redesign.test.ts`
Expected: PASS. Workdir: `apps/web`.

- [ ] **Step 6: Typecheck**

Run: `bun run typecheck`
Expected: exit 0. Workdir: `apps/web`.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/components/landing/nav.tsx apps/web/src/components/landing/footer.tsx apps/web/tests/landing-redesign.test.ts
git commit -m "feat(landing): paper nav and ink footer"
```

### Task 4: Hero rewrite + paper policy ticket

**Files:**

- Modify: `apps/web/src/components/landing/hero.tsx`
- Modify: `apps/web/src/components/landing/policy-terminal.tsx`
- Test: `apps/web/tests/landing-redesign.test.ts` (replace hero block)

**Interfaces:**

- Consumes: `Surface`/`SectionHeader` paper styles, `WaitlistForm`, `EASE_OUT`.
- Produces: `Hero()` + `PolicyTerminal({className, filter, compact})` (same prop API) used by Task 7 card A.

- [ ] **Step 1: Write the failing test (replaces old hero copy assertions)**

```ts
describe("landing paper hero", () => {
  it("hero states the outcome with flat CTAs and no beams", async () => {
    const { Hero } = await import("../src/components/landing/hero");
    const html = renderToString(React.createElement(Hero));
    expect(html).toContain("Ship AI code without giving away the keys");
    expect(html).toContain("Start building");
    expect(html).toContain('href="/sign-in"');
    expect(html).not.toContain("hero-beams");
    expect(html).not.toContain("hero-shimmer");
    expect(html).toContain("lg:-mt-8");
  });
  it("policy terminal renders static rows for reduced motion", async () => {
    const { PolicyTerminal } = await import("../src/components/landing/policy-terminal");
    const html = renderToString(React.createElement(PolicyTerminal));
    expect(html).toContain("policy engine");
    expect(html).toContain("Simulate");
  });
});
```

Delete the old `describe("landing hero")` block asserting "AI agents write code" when adding this.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/landing-redesign.test.ts -t "paper hero"`
Expected: FAIL missing new H1. Workdir: `apps/web`.

- [ ] **Step 3: Rewrite `hero.tsx`**

Light asymmetric grid (`lg:grid-cols-[1.05fr_0.95fr]`): left ledger eyebrow `01 — Governance plane`, H1 "Ship AI code without giving away the keys." (serif italic on second clause), lede ≤2 lines, solid ink primary CTA + hairline secondary (`See guardrails` → `/developers`), inline `WaitlistForm source="hero_banner"`. Right: `PolicyTerminal` paper ticket with `lg:-mt-8` overlap only (stacks cleanly on mobile). Delete `HeroBackdrop`, `MagneticCta`, `StaggerLine` (use `Reveal`), LEDGER row, beams/ember/grid/spotlight markup.

- [ ] **Step 4: Restyle `policy-terminal.tsx` to paper ticket**

Same logic (Simulate, filter tabs, AnimatePresence) and same prop API. Flat paper frame (`border-ink-line bg-paper`), mono rows in ink tones, status colors moss/brick/accent flat dots (no glow). Reduced motion renders static 4 rows with no AnimatePresence. Column headers + timestamp row kept.

- [ ] **Step 5: Run test to verify it passes**

Run: `bun test tests/landing-redesign.test.ts`
Expected: PASS. Workdir: `apps/web`.

- [ ] **Step 6: Typecheck**

Run: `bun run typecheck`
Expected: exit 0. Workdir: `apps/web`.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/components/landing/hero.tsx apps/web/src/components/landing/policy-terminal.tsx apps/web/tests/landing-redesign.test.ts
git commit -m "feat(landing): paper hero and policy ticket"
```

### Task 5: Trust band replaces credibility bar

**Files:**

- Create: `apps/web/src/components/landing/trust-band.tsx`
- Delete: `apps/web/src/components/landing/credibility-bar.tsx`
- Test: `apps/web/tests/landing-redesign.test.ts` (append)

**Interfaces:**

- Consumes: `Surface` paper, `useSectionEnter`.
- Produces: `TrustBand()` used in Task 9 composition.

- [ ] **Step 1: Write the failing test**

```ts
describe("landing trust band", () => {
  it("renders wordmarks and real-number metrics with no countdown", async () => {
    const { TrustBand } = await import("../src/components/landing/trust-band");
    const html = renderToString(React.createElement(TrustBand));
    expect(html).toContain("governed");
    expect(html).not.toContain("283");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/landing-redesign.test.ts -t "trust band"`
Expected: FAIL cannot find module. Workdir: `apps/web`.

- [ ] **Step 3: Implement `trust-band.tsx`, delete `credibility-bar.tsx`**

Sunk band (`bg-paper-sunk`): mono label + placeholder text wordmarks (ponytail comment: replace with real customer names when available, text only). 3 metrics in serif numerals with real numbers only. Delete the 283→0 `CountDown`. Static, no entrance animation needed beyond section reveal.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/landing-redesign.test.ts`
Expected: PASS. Workdir: `apps/web`.

- [ ] **Step 5: Typecheck**

Run: `bun run typecheck`
Expected: exit 0. Workdir: `apps/web`.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/components/landing/trust-band.tsx apps/web/tests/landing-redesign.test.ts
git rm -q apps/web/src/components/landing/credibility-bar.tsx
git commit -m "feat(landing): trust band replaces credibility bar"
```

### Task 6: Problem 3-col + 4-step governance loop

**Files:**

- Modify: `apps/web/src/components/landing/problem-framing.tsx`
- Modify: `apps/web/src/components/landing/governance-loop.tsx`
- Test: `apps/web/tests/landing-redesign.test.ts` (append)

**Interfaces:**

- Consumes: `SectionHeader`, `useSectionEnter`.
- Produces: `ProblemFraming()`, `GovernanceLoop()` for Task 9. Keeps `id="how-it-works"` + `scroll-mt-` on the loop.

- [ ] **Step 1: Write the failing test**

```ts
describe("landing problem and loop", () => {
  it("problem states three capped risks on paper", async () => {
    const { ProblemFraming } = await import("../src/components/landing/problem-framing");
    const html = renderToString(React.createElement(ProblemFraming));
    expect(html).toContain("ACCESS");
    expect(html).toContain("SCOPE");
    expect(html).toContain("COST");
  });
  it("loop runs four flat steps with anchor intact", async () => {
    const { GovernanceLoop } = await import("../src/components/landing/governance-loop");
    const html = renderToString(React.createElement(GovernanceLoop));
    for (const s of ["Propose", "Gate", "Execute", "Merge"]) expect(html).toContain(s);
    expect(html).toContain('id="how-it-works"');
    expect(html).not.toContain("rail-pulse");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/landing-redesign.test.ts -t "problem and loop"`
Expected: FAIL (4-step labels missing). Workdir: `apps/web`.

- [ ] **Step 3: Rewrite `problem-framing.tsx`**

3 cols (Access, Scope, Cost) on paper with hairline dividers. Visibility row folds into Scope copy. Brick text labels, no tinted panels.

- [ ] **Step 4: Rewrite `governance-loop.tsx` to 4 steps**

Steps: Propose → Gate → Execute → Merge. Desktop horizontal rail with flat dots, mobile vertical. Stepped fill only — delete `rail-pulse` span + CSS. Keep `id="how-it-works"` + `scroll-mt-28`, keep in-view cycling + reduced-motion settle.

- [ ] **Step 5: Run test to verify it passes**

Run: `bun test tests/landing-redesign.test.ts`
Expected: PASS. Workdir: `apps/web`.

- [ ] **Step 6: Typecheck**

Run: `bun run typecheck`
Expected: exit 0. Workdir: `apps/web`.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/components/landing/problem-framing.tsx apps/web/src/components/landing/governance-loop.tsx apps/web/tests/landing-redesign.test.ts
git commit -m "feat(landing): problem trio and four-step loop"
```

### Task 7: Mechanics bento + showcase split

**Files:**

- Modify: `apps/web/src/components/landing/core-mechanics.tsx`
- Modify: `apps/web/src/components/landing/policy-showcase.tsx`
- Test: `apps/web/tests/landing-redesign.test.ts` (append)

**Interfaces:**

- Consumes: paper `Surface`, `PolicyTerminal` from Task 4.
- Produces: `CoreMechanics()` (keeps `id="features"` + `scroll-mt-`), `PolicyShowcase()` for Task 9.

- [ ] **Step 1: Write the failing test**

```ts
describe("landing mechanics and showcase", () => {
  it("bento keeps five flat cards under features anchor", async () => {
    const { CoreMechanics } = await import("../src/components/landing/core-mechanics");
    const html = renderToString(React.createElement(CoreMechanics));
    expect(html).toContain('id="features"');
    expect(html).toContain("Blast Radius");
    expect(html).toContain("REDACTED");
    expect(html).not.toContain("bg-gradient");
  });
  it("showcase pairs yaml config with checklist", async () => {
    const { PolicyShowcase } = await import("../src/components/landing/policy-showcase");
    const html = renderToString(React.createElement(PolicyShowcase));
    expect(html).toContain(".devorbyx.yml");
    expect(html).toContain("blast_radius");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/landing-redesign.test.ts -t "mechanics and showcase"`
Expected: FAIL on `bg-gradient` absence (current blast fill uses gradient). Workdir: `apps/web`.

- [ ] **Step 3: Restyle `core-mechanics.tsx`**

Keep 7/5 + 4/4/4 bento and all five cards' content. Paper `Surface` cards, solid fills (moss blast bar + brick cap tick, moss budget bar, no gradients). Card A keeps compact `PolicyTerminal`. Approval-gate loop kept, flat active row.

- [ ] **Step 4: Rewrite `policy-showcase.tsx` to YAML + checklist**

Left: `.devorbyx.yml` code panel (paper-sunk, mono, keep `YAML_CONTENT` values). Right: copy + 4-item checklist. Remove the `PolicyTerminal` instance here (live instances are hero + card A only).

- [ ] **Step 5: Run test to verify it passes**

Run: `bun test tests/landing-redesign.test.ts`
Expected: PASS. Workdir: `apps/web`.

- [ ] **Step 6: Typecheck**

Run: `bun run typecheck`
Expected: exit 0. Workdir: `apps/web`.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/components/landing/core-mechanics.tsx apps/web/src/components/landing/policy-showcase.tsx apps/web/tests/landing-redesign.test.ts
git commit -m "feat(landing): paper mechanics bento and showcase split"
```

### Task 8: Comparison + proof/pricing/FAQ band

**Files:**

- Modify: `apps/web/src/components/landing/differentiation-v2.tsx`
- Modify: `apps/web/src/components/landing/social-proof.tsx`
- Modify: `apps/web/src/components/landing/pricing-section.tsx`
- Modify: `apps/web/src/components/landing/faq-section.tsx`
- Test: `apps/web/tests/landing-redesign.test.ts` (append)

**Interfaces:**

- Consumes: paper `Surface`, `SectionHeader`.
- Produces: `Differentiation()`, `SocialProof()`, `PricingSection()` (keeps `id="pricing"` + `scroll-mt-`), `FaqSection()` (keeps `id="faq"` + `scroll-mt-`) rendered inside one sunk band by Task 9.

- [ ] **Step 1: Write the failing test**

```ts
describe("landing comparison and closing band", () => {
  it("comparison frames single-player agents with flat rows", async () => {
    const { Differentiation } = await import("../src/components/landing/differentiation-v2");
    const html = renderToString(React.createElement(Differentiation));
    expect(html).toContain("Not another coding agent");
    expect(html).not.toContain("bg-gradient");
  });
  it("pricing keeps three tiers with trial CTA", async () => {
    const { PricingSection } = await import("../src/components/landing/pricing-section");
    const html = renderToString(React.createElement(PricingSection));
    expect(html).toContain('id="pricing"');
    expect(html).toContain("$20");
    expect(html).toContain('href="/sign-in?plan=pro"');
  });
  it("faq keeps five ledger rows under faq anchor", async () => {
    const { FaqSection } = await import("../src/components/landing/faq-section");
    const html = renderToString(React.createElement(FaqSection));
    expect(html).toContain('id="faq"');
    expect(html).toContain("train on my code");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/landing-redesign.test.ts -t "closing band"`
Expected: FAIL (gradient copy / not-italic device may differ). Workdir: `apps/web`. If it passes, strengthen: assert `bg-paper-sunk` present.

- [ ] **Step 3: Restyle `differentiation-v2.tsx`**

Keep ledger table structure + ROWS content (rewritten vs single-player framing per spec). Paper rows, flat X/Check lucide icons, no gradient header rail.

- [ ] **Step 4: Compact `social-proof.tsx`**

One lead quote + triad (Open governance / Zero retention / Audit-ready) compact, no tinted cards. Paper ground.

- [ ] **Step 5: Restyle `pricing-section.tsx`**

Pro featured ink card ($20/mo per repo, Start 14-day trial → `/sign-in?plan=pro`), Free + Enterprise hairline paper cards (links `/sign-in?plan=free`, `mailto:eng@devorbyx.io` kept). No amber gradient wash.

- [ ] **Step 6: Restyle `faq-section.tsx`**

Keep 5 Q&As + native details + `faq-toggle` CSS. Paper ledger rows. Keep `id="faq"` + `scroll-mt-28`.

- [ ] **Step 7: Run test to verify it passes**

Run: `bun test tests/landing-redesign.test.ts`
Expected: PASS. Workdir: `apps/web`.

- [ ] **Step 8: Typecheck**

Run: `bun run typecheck`
Expected: exit 0. Workdir: `apps/web`.

- [ ] **Step 9: Commit**

```bash
git add apps/web/src/components/landing/differentiation-v2.tsx apps/web/src/components/landing/social-proof.tsx apps/web/src/components/landing/pricing-section.tsx apps/web/src/components/landing/faq-section.tsx apps/web/tests/landing-redesign.test.ts
git commit -m "feat(landing): paper comparison and closing band"
```

### Task 9: Final CTA panel + page composition + metadata

**Files:**

- Modify: `apps/web/src/components/landing/final-cta-section.tsx`
- Modify: `apps/web/src/app/page.tsx`
- Test: `apps/web/tests/landing-redesign.test.ts` (replace full-page block)

**Interfaces:**

- Consumes: all sections Tasks 3–8, `Nav`, `Footer`, `WaitlistForm`.
- Produces: full `/` page. Must keep `force-static` + `revalidate` + metadata shape (title/description/OG/Twitter).

- [ ] **Step 1: Write the failing test (replaces old full-page block)**

```ts
describe("landing full page", () => {
  it("home composes paper page with dark closing panel", async () => {
    const { default: HomePage } = await import("../src/app/page");
    const html = renderToString(React.createElement(HomePage));
    for (const s of [
      "Ship AI code without giving away the keys",
      "Start building",
      "$20",
      'id="pricing"',
      'id="faq"',
    ]) {
      expect(html).toContain(s);
    }
    expect(html).not.toContain("hero-beams");
  });
});
```

Delete the old `describe("landing full page")` block asserting "Your team writes the rules" when adding this.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/landing-redesign.test.ts -t "full page"`
Expected: FAIL (composition still references credibility-bar, still dark). Workdir: `apps/web`.

- [ ] **Step 3: Rewrite `final-cta-section.tsx`**

Dark ink rounded panel on paper: serif-italic headline, `WaitlistForm source="final_cta"` (inputClassName kept dark), docs link. No ember/grid/noise overlays (flat ink).

- [ ] **Step 4: Rewrite `page.tsx` composition**

Order: `Nav`, `main.bg-paper text-ink`: `Hero`, `TrustBand`, `ProblemFraming`, `CoreMechanics`, `GovernanceLoop`, `PolicyShowcase`, `Differentiation`, sunk band wrapper (`bg-paper-sunk`) around `SocialProof + PricingSection + FaqSection`, `FinalCtaSection`, then `Footer`. Remove `CredibilityBar` import. Metadata: keep shape, swap OG images from `/images/hero-beams.jpg` to new flat OG PNG (export one static `public/images/landing-og.png`, no photo shoot). Keep `force-static` + `revalidate = 3600`.

- [ ] **Step 5: Run test to verify it passes**

Run: `bun test tests/landing-redesign.test.ts`
Expected: PASS. Workdir: `apps/web`.

- [ ] **Step 6: Typecheck + build**

Run: `bun run typecheck && bun run build`
Expected: exit 0 both. Workdir: `apps/web`.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/components/landing/final-cta-section.tsx apps/web/src/app/page.tsx apps/web/tests/landing-redesign.test.ts public/images/landing-og.png
git commit -m "feat(landing): paper composition with dark closing panel"
```

### Task 10: Locked-test updates + verification gate

**Files:**

- Modify: `apps/web/tests/landing-page-seo.test.ts` (section 3 only)
- Modify: `apps/web/tests/landing-rhythm.test.ts` (rewrite to paper rhythm)
- Modify: `apps/web/tests/landing-redesign.test.ts` (final full run)

**Interfaces:**

- Consumes: finished Tasks 1–9.
- Produces: green gate. No production code changes in this task — test-only.

- [ ] **Step 1: Update `landing-page-seo.test.ts` section 3 to new hero copy**

Replace the word-span assertions (`AI/agents/write/code.`, `Your team writes the rules`, `not-italic` period, `Now in early access`, `Watch the governance loop`) with: H1 `Ship AI code without giving away the keys`, `Start building`, `href="/sign-in"`, `href="/developers"`. Sections 1, 2, 4 untouched.

- [ ] **Step 2: Rewrite `landing-rhythm.test.ts` to lock the paper rhythm**

Replace ink-sunk/oaklch assertions with: paper tokens exist (`--paper`, `--paper-sunk`, `--accent: #9A3412` exact + `@theme` mappings), accent text on paper uses `text-accent` (never a lighter amber), no `bg-gradient-` in any landing section file, final CTA panel body copy uses `text-white/70` minimum (never `text-white/50` at small sizes), `useSectionEnter` routing intact (same file list minus credibility-bar plus trust-band), anchor + `scroll-mt-` intact on all four ids, alternation check against `bg-paper-sunk` (trust-band + closing band sunk, neighbors paper, no adjacent sunk bands).

- [ ] **Step 3: Run the full landing gate**

Run: `bun test tests/landing-redesign.test.ts tests/landing-rhythm.test.ts tests/landing-page-seo.test.ts`
Expected: PASS all. Workdir: `apps/web`.

- [ ] **Step 4: Typecheck**

Run: `bun run typecheck`
Expected: exit 0. Workdir: `apps/web`.

- [ ] **Step 5: Production build**

Run: `bun run build`
Expected: exit 0. Workdir: `apps/web`.

- [ ] **Step 6: Commit**

```bash
git add apps/web/tests/landing-page-seo.test.ts apps/web/tests/landing-rhythm.test.ts
git commit -m "test(landing): lock paper rhythm and new hero copy"
```

- [ ] **Step 7: Manual smoke (report output, no commit)**

Run: `bun run dev`, open `http://localhost:3000`, check hero→footer order, 375px and 1440px no horizontal overflow, `prefers-reduced-motion` static render, terminal Simulate adds a row.
Expected: report pass/fail per check.
