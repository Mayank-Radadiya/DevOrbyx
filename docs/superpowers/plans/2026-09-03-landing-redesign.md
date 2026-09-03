# Landing Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild landing as hybrid dark-cinematic-hero + light-minimal body at Verteal polish.

**Architecture:** Compose `apps/web/src/app/page.tsx` from new `components/landing/*` sections sharing one `Reveal` primitive and one `SmoothScroll` Lenis wrapper; polish existing hero/terminal/ticker in place; no backend changes.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind v4, motion 13.1.0, Lenis (new), Base UI, lucide-react.

**Spec:** `docs/superpowers/specs/2026-09-03-landing-redesign-design.md`

## Global Constraints

- Landing only: `apps/web/src/app/page.tsx`, `apps/web/src/components/landing/*`, `apps/web/src/app/globals.css`. No API, no auth, no shared UI redesign.
- Reuse tokens in `apps/web/src/app/globals.css`, `buttonVariants` in `apps/web/src/components/ui/button.tsx:10`, easing `EASE_OUT` in `apps/web/src/lib/ease.ts:5`.
- Copy lock: H1 "Give agents a role." / "Not the keys.", CTAs Start governed → `/sign-in`, See guardrails → `/developers`.
- Reduced motion: every animation gated by `useReducedMotion` + existing `@media (prefers-reduced-motion: reduce)` guard.
- No Verteal assets/copy. No new gradients beyond existing oklch palette. lucide icons only.
- Root layout stays `class="dark"` in `apps/web/src/app/layout.tsx:99`; light body achieved per-section `bg-white text-neutral-900` wrappers, not theme flip.

---

### Task 1: Foundation — Reveal primitive + SmoothScroll + Lenis dep

**Files:**

- Create: `apps/web/src/components/landing/reveal.tsx`
- Create: `apps/web/src/components/landing/smooth-scroll.tsx`
- Modify: `apps/web/package.json` (add lenis)
- Test: `apps/web/tests/landing-redesign.test.ts`

**Interfaces:**

- Consumes: `EASE_OUT` from `@/lib/ease`, `useReducedMotion` from `motion/react`.
- Produces: `Reveal({children, delay, y})` used by Tasks 2–6; `SmoothScroll({children})` wraps page in Task 6.

- [ ] **Step 1: Add lenis dependency**

Run: `bun add lenis`
Expected: `apps/web/package.json` contains `"lenis"`. Workdir: `apps/web`.

- [ ] **Step 2: Write failing test for Reveal + SmoothScroll render**

```ts
import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { Reveal } from "../src/components/landing/reveal";
import { SmoothScroll } from "../src/components/landing/smooth-scroll";

describe("landing foundation", () => {
  it("Reveal renders children", () => {
    const html = renderToString(React.createElement(Reveal, null, "hello"));
    expect(html).toContain("hello");
  });
  it("SmoothScroll renders children", () => {
    const html = renderToString(React.createElement(SmoothScroll, null, "body"));
    expect(html).toContain("body");
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `bun test tests/landing-redesign.test.ts`
Expected: FAIL with "Cannot find module '../src/components/landing/reveal'". Workdir: `apps/web`.

- [ ] **Step 4: Write minimal implementation**

```tsx
"use client";
import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { EASE_OUT } from "@/lib/ease";

export function Reveal({
  children,
  delay = 0,
  y = 24,
}: {
  children: ReactNode;
  delay?: number;
  y?: number;
}) {
  const reduce = useReducedMotion();
  if (reduce) return <>{children}</>;
  return (
    <motion.div
      initial={{ opacity: 0, y, filter: "blur(6px)" }}
      whileInView={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.7, ease: EASE_OUT, delay }}
    >
      {children}
    </motion.div>
  );
}
```

```tsx
"use client";
import Lenis from "lenis";
import { useReducedMotion } from "motion/react";
import { useEffect, type ReactNode } from "react";

export function SmoothScroll({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) return;
    const lenis = new Lenis({ lerp: 0.1, smoothWheel: true });
    let raf = 0;
    const loop = (t: number) => {
      lenis.raf(t);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      lenis.destroy();
    };
  }, [reduce]);
  return <>{children}</>;
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `bun test tests/landing-redesign.test.ts`
Expected: PASS (2 pass). Workdir: `apps/web`.

- [ ] **Step 6: Typecheck**

Run: `bun run typecheck`
Expected: exit 0, no errors. Workdir: `apps/web`.

- [ ] **Step 7: Commit**

```bash
git add apps/web/package.json apps/web/src/components/landing/reveal.tsx apps/web/src/components/landing/smooth-scroll.tsx apps/web/tests/landing-redesign.test.ts
git commit -m "feat(landing): reveal primitive and lenis smooth scroll"
```

### Task 2: Nav + Footer

**Files:**

- Create: `apps/web/src/components/landing/nav.tsx`
- Create: `apps/web/src/components/landing/footer.tsx`
- Modify: `apps/web/tests/landing-redesign.test.ts` (append)
- Test: `apps/web/tests/landing-redesign.test.ts`

**Interfaces:**

- Consumes: `Reveal` from Task 1, `Button` from `@/components/ui/button`, `Sheet` from `@/components/ui/sheet`.
- Produces: `Nav()`, `Footer()` consumed by Task 6 page composition.

- [ ] **Step 1: Write failing test**

```ts
import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { Nav } from "../src/components/landing/nav";
import { Footer } from "../src/components/landing/footer";

describe("landing nav footer", () => {
  it("Nav has product links and start governed CTA", () => {
    const html = renderToString(React.createElement(Nav));
    expect(html).toContain('href="/sign-in"');
    expect(html).toContain("Start governed");
    expect(html).toContain("How it works");
  });
  it("Footer has legal and status", () => {
    const html = renderToString(React.createElement(Footer));
    expect(html).toContain('href="/legal/privacy"');
    expect(html).toContain('href="/status"');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/landing-redesign.test.ts -t "landing nav footer"`
Expected: FAIL cannot find module nav. Workdir: `apps/web`.

- [ ] **Step 3: Write minimal implementation**

```tsx
"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

const LINKS = [
  { label: "Product", href: "#features" },
  { label: "How it works", href: "#how-it-works" },
  { label: "Live demo", href: "#demo" },
  { label: "Pricing", href: "#pricing" },
];

export function Nav() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 transition-all",
        scrolled ? "border-b border-white/10 bg-black/60 backdrop-blur-xl" : "bg-transparent"
      )}
    >
      <nav className="mx-auto flex h-16 max-w-7xl items-center justify-between px-6 lg:px-12">
        <Link href="/" className="font-mono text-sm font-semibold tracking-tight text-white">
          DevOrbyx
        </Link>
        <div className="hidden items-center gap-8 md:flex">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="text-sm text-white/60 transition-colors hover:text-white"
            >
              {l.label}
            </Link>
          ))}
        </div>
        <div className="hidden items-center gap-3 md:flex">
          <Button variant="ghost" size="sm" render={<Link href="/sign-in" />}>
            Sign in
          </Button>
          <Button size="sm" render={<Link href="/sign-in" />}>
            Start governed
          </Button>
        </div>
        <Sheet>
          <SheetTrigger className="md:hidden text-white">
            <Menu className="size-5" />
          </SheetTrigger>
          <SheetContent side="right">
            <div className="flex flex-col gap-4 pt-8">
              {LINKS.map((l) => (
                <Link key={l.href} href={l.href}>
                  {l.label}
                </Link>
              ))}
              <Link href="/sign-in">Start governed</Link>
            </div>
          </SheetContent>
        </Sheet>
      </nav>
    </header>
  );
}
```

```tsx
import Link from "next/link";

export function Footer() {
  return (
    <footer className="border-t border-neutral-200 bg-white">
      <div className="mx-auto grid max-w-7xl gap-10 px-6 py-14 md:grid-cols-4 lg:px-12">
        <div>
          <p className="font-mono text-sm font-semibold text-neutral-900">DevOrbyx</p>
          <p className="mt-3 max-w-xs text-sm text-neutral-500">
            Governance plane for AI coding agents. Give agents a role. Not the keys.
          </p>
          <p className="mt-4 flex items-center gap-2 font-mono text-[11px] text-neutral-400">
            <span className="size-1.5 rounded-full bg-emerald-500" /> all systems operational
          </p>
        </div>
        <div className="flex flex-col gap-2 text-sm text-neutral-600">
          <span className="font-mono text-[11px] uppercase tracking-widest text-neutral-400">
            Product
          </span>
          <Link href="#features">Features</Link>
          <Link href="#pricing">Pricing</Link>
          <Link href="/developers">Developers</Link>
        </div>
        <div className="flex flex-col gap-2 text-sm text-neutral-600">
          <span className="font-mono text-[11px] uppercase tracking-widest text-neutral-400">
            Company
          </span>
          <Link href="/status">Status</Link>
          <Link href="/legal/privacy">Privacy</Link>
          <Link href="/legal/terms">Terms</Link>
        </div>
        <div className="flex flex-col gap-2 text-sm text-neutral-600">
          <span className="font-mono text-[11px] uppercase tracking-widest text-neutral-400">
            Start
          </span>
          <Link href="/sign-in">Sign in</Link>
          <Link href="/sign-in?plan=pro">Start Pro trial</Link>
        </div>
      </div>
    </footer>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/landing-redesign.test.ts`
Expected: PASS. Workdir: `apps/web`.

- [ ] **Step 5: Typecheck**

Run: `bun run typecheck`
Expected: exit 0. Workdir: `apps/web`.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/components/landing/nav.tsx apps/web/src/components/landing/footer.tsx apps/web/tests/landing-redesign.test.ts
git commit -m "feat(landing): nav and footer"
```

### Task 3: Hero polish (orb drift, magnetic CTA, scroll cue)

**Files:**

- Modify: `apps/web/src/components/landing/hero.tsx`
- Modify: `apps/web/src/app/globals.css` (append orb drift + scroll cue keyframes)
- Modify: `apps/web/tests/landing-redesign.test.ts` (append hero assertions)
- Test: `apps/web/tests/landing-redesign.test.ts`

**Interfaces:**

- Consumes: `HeroBackground`, `PolicyTerminal`, `HeroTicker`, `HeroLine`, `Reveal` optional.
- Produces: polished `Hero()` used by Task 6; no API change (same exports).

- [ ] **Step 1: Write failing test**

```ts
describe("landing hero polish", () => {
  it("hero keeps governance copy and CTAs", async () => {
    const { Hero } = await import("../src/components/landing/hero");
    const html = renderToString(React.createElement(Hero));
    expect(html).toContain("Give agents");
    expect(html).toContain("Not the keys.");
    expect(html).toContain("Start governed");
    expect(html).toContain("scroll");
  });
});
```

Append to `apps/web/tests/landing-redesign.test.ts`. Run first to confirm FAIL on missing "scroll".

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/landing-redesign.test.ts -t "hero polish"`
Expected: FAIL missing "scroll". Workdir: `apps/web`.

- [ ] **Step 3: Implement hero polish**

Edits to `hero.tsx`: wrap primary CTA in magnetic motion span (pointer:fine spring translate max 4px, reset on leave), add scroll cue element `<a href="#trusted" className="hero-scroll-cue">scroll</a>` below ticker anchor, add `id="top"` to section, keep all copy/terminal/ticker unchanged.

Append to `globals.css`:

```css
@keyframes hero-orb-drift {
  0%,
  100% {
    transform: translate3d(0, 0, 0) scale(1);
  }
  50% {
    transform: translate3d(-24px, 18px, 0) scale(1.04);
  }
}
.hero-orb-primary,
.hero-orb-secondary {
  animation: hero-orb-drift 60s ease-in-out infinite;
}
.hero-scroll-cue {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: color-mix(in oklch, var(--foreground) 30%, transparent);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/landing-redesign.test.ts`
Expected: PASS. Workdir: `apps/web`.

- [ ] **Step 5: Typecheck**

Run: `bun run typecheck`
Expected: exit 0. Workdir: `apps/web`.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/components/landing/hero.tsx apps/web/src/app/globals.css apps/web/tests/landing-redesign.test.ts
git commit -m "feat(landing): hero polish with orb drift and scroll cue"
```

### Task 4: LogoStrip + Features bento

**Files:**

- Create: `apps/web/src/components/landing/logo-strip.tsx`
- Create: `apps/web/src/components/landing/features.tsx`
- Modify: `apps/web/tests/landing-redesign.test.ts`
- Test: `apps/web/tests/landing-redesign.test.ts`

**Interfaces:**

- Consumes: `Reveal` from Task 1; icons `ShieldBan, Wallet, Scissors, ScrollText` from `lucide-react`.
- Produces: `LogoStrip()`, `Features()` used by Task 6.

- [ ] **Step 1: Write failing test**

```ts
describe("landing proof sections", () => {
  it("logo strip and features render", async () => {
    const { LogoStrip } = await import("../src/components/landing/logo-strip");
    const { Features } = await import("../src/components/landing/features");
    expect(renderToString(React.createElement(LogoStrip))).toContain(
      "trusted by engineering leads"
    );
    const f = renderToString(React.createElement(Features));
    expect(f).toContain("No-Go Zones");
    expect(f).toContain("Spend caps");
    expect(f).toContain("Blast-radius limits");
    expect(f).toContain("Audit log");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/landing-redesign.test.ts -t "proof sections"`
Expected: FAIL cannot find module. Workdir: `apps/web`.

- [ ] **Step 3: Write minimal implementation**

`logo-strip.tsx`: light section `id="trusted"`, mono label, 6 text wordmarks (Acme, Northwind, Vercelia, Quantia, Loopwork, Hexlab) `text-neutral-400`, `Reveal` wrap.

`features.tsx`: light section `id="features"`, header (serif italic accent "policy, enforced"), bento grid `md:grid-cols-3`: large card (col-span-2) No-Go Zones with mini file rows (`/infra/prod/terraform` blocked red, `/src/components/**` allowed green), cards for spend caps ($45.20/$100 meter), blast-radius (−91%), audit log. Hairline `border-neutral-200 bg-white`, `Reveal delay` stagger 0.08.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/landing-redesign.test.ts`
Expected: PASS. Workdir: `apps/web`.

- [ ] **Step 5: Typecheck**

Run: `bun run typecheck`
Expected: exit 0. Workdir: `apps/web`.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/components/landing/logo-strip.tsx apps/web/src/components/landing/features.tsx apps/web/tests/landing-redesign.test.ts
git commit -m "feat(landing): logo strip and features bento"
```

### Task 5: HowItWorks + LiveDemo

**Files:**

- Create: `apps/web/src/components/landing/how-it-works.tsx`
- Create: `apps/web/src/components/landing/live-demo.tsx`
- Modify: `apps/web/tests/landing-redesign.test.ts`
- Test: `apps/web/tests/landing-redesign.test.ts`

**Interfaces:**

- Consumes: `Reveal`, `PolicyTerminal` from `@/components/landing/policy-terminal`.
- Produces: `HowItWorks()`, `LiveDemo()` used by Task 6.

- [ ] **Step 1: Write failing test**

```ts
describe("landing how and demo", () => {
  it("renders steps and demo", async () => {
    const { HowItWorks } = await import("../src/components/landing/how-it-works");
    const { LiveDemo } = await import("../src/components/landing/live-demo");
    const h = renderToString(React.createElement(HowItWorks));
    expect(h).toContain("Connect");
    expect(h).toContain("Set policy");
    expect(h).toContain("Agents work");
    expect(h).toContain("Review");
    expect(renderToString(React.createElement(LiveDemo))).toContain("policy engine");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/landing-redesign.test.ts -t "how and demo"`
Expected: FAIL cannot find module. Workdir: `apps/web`.

- [ ] **Step 3: Write minimal implementation**

`how-it-works.tsx`: light `id="how-it-works"`, 4 rows (01 Connect repo, 02 Set policy caps+zones, 03 Agents work inside bounds, 04 Review & merge), sticky left number, `Reveal` stagger.

`live-demo.tsx`: dark inset panel `id="demo"` on light body (`bg-neutral-950 rounded-3xl`), left copy + toggles (cap range input 10–500 default 100, zone text input default `/infra/prod/**`), right `<PolicyTerminal />`. Toggles are `useState` display-only affecting helper text, not terminal feed (ponytail: static filter text, wire live filtering later if asked).

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/landing-redesign.test.ts`
Expected: PASS. Workdir: `apps/web`.

- [ ] **Step 5: Typecheck**

Run: `bun run typecheck`
Expected: exit 0. Workdir: `apps/web`.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/components/landing/how-it-works.tsx apps/web/src/components/landing/live-demo.tsx apps/web/tests/landing-redesign.test.ts
git commit -m "feat(landing): how it works and live demo"
```

### Task 6: PricingTeaser + FAQ + FinalCTA + page composition

**Files:**

- Create: `apps/web/src/components/landing/pricing-teaser.tsx`
- Create: `apps/web/src/components/landing/faq.tsx`
- Create: `apps/web/src/components/landing/final-cta.tsx`
- Modify: `apps/web/src/app/page.tsx`
- Modify: `apps/web/tests/landing-redesign.test.ts`
- Test: `apps/web/tests/landing-redesign.test.ts`

**Interfaces:**

- Consumes: all sections Tasks 1–5, `SmoothScroll`, `Nav`, `Footer`.
- Produces: full `/` page. Existing `landing-page-seo.test.ts:162` assertions must keep passing (hero copy + CTA hrefs preserved).

- [ ] **Step 1: Write failing test**

```ts
describe("landing full page", () => {
  it("home renders all sections", async () => {
    const { default: HomePage } = await import("../src/app/page");
    const html = renderToString(React.createElement(HomePage));
    for (const s of [
      "Give agents",
      "No-Go Zones",
      "Connect",
      "policy engine",
      "Pricing",
      "Questions",
      "Start governed",
    ]) {
      expect(html).toContain(s);
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/landing-redesign.test.ts -t "full page"`
Expected: FAIL missing sections. Workdir: `apps/web`.

- [ ] **Step 3: Write minimal implementation**

`pricing-teaser.tsx`: light `id="pricing"`, 2 cards (Starter $0 → `/sign-in?plan=free`, Pro $29 → `/sign-in?plan=pro`), link to `/pricing`.

`faq.tsx`: light `id="faq"`, 5 `<details>` items (existing product? start time? retainer include? pause? train on code? answer: no).

`final-cta.tsx`: dark rounded panel, dot-grid class `hero-dotgrid`, H2 "Give agents a role.", CTA Start governed.

`page.tsx`:

```tsx
import type { Metadata } from "next";
import { Hero } from "@/components/landing/hero";
import { Nav } from "@/components/landing/nav";
...

export const metadata: Metadata = { ...keep existing... };

export default function HomePage() {
  return (
    <SmoothScroll>
      <Nav />
      <main>
        <Hero />
        <div className="bg-white text-neutral-900">
          <LogoStrip /><Features /><HowItWorks /><LiveDemo /><PricingTeaser /><Faq />
        </div>
        <div className="bg-white"><FinalCta /><Footer /></div>
      </main>
    </SmoothScroll>
  );
}
```

Keep existing metadata object verbatim; only composition changes.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/landing-redesign.test.ts tests/landing-page-seo.test.ts`
Expected: PASS. Workdir: `apps/web`.

- [ ] **Step 5: Typecheck + build**

Run: `bun run typecheck && bun run build`
Expected: exit 0. Workdir: `apps/web`.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/components/landing/pricing-teaser.tsx apps/web/src/components/landing/faq.tsx apps/web/src/components/landing/final-cta.tsx apps/web/src/app/page.tsx apps/web/tests/landing-redesign.test.ts
git commit -m "feat(landing): full page composition"
```

### Task 7: Verification gate

**Files:**

- Test: `apps/web/tests/landing-redesign.test.ts`, `apps/web/tests/landing-page-seo.test.ts`

- [ ] **Step 1: Run landing tests**

Run: `bun test tests/landing-redesign.test.ts tests/landing-page-seo.test.ts`
Expected: PASS all. Workdir: `apps/web`.

- [ ] **Step 2: Typecheck**

Run: `bun run typecheck`
Expected: exit 0. Workdir: `apps/web`.

- [ ] **Step 3: Production build**

Run: `bun run build`
Expected: exit 0, no type errors. Workdir: `apps/web`.

- [ ] **Step 4: Manual smoke (report output)**

Run: `bun run dev` then open `http://localhost:3000`, check hero→footer, 375px no horizontal overflow, `prefers-reduced-motion` static.
Expected: report pass/fail in handoff, no commit.
