# Spec: DevOrbyx Landing Page Redesign (Awwwards SaaS Caliber)

Status: ready-for-agent

## Overview

Elevate the DevOrbyx marketing landing page to an award-winning (Awwwards SOTD / SOTM) Dark Cyber-Engineering web experience inspired by top-tier modern developer tools (Linear, Cursor, Liveblocks, Supabase).

## Understanding Summary

- **What is being built:** A complete, high-polish landing page redesign for DevOrbyx ("The Governance Plane for AI Coding Agents").
- **Why it exists:** Elevate brand authority, trust, and conversion for engineering directors, security leads, and open-source maintainers.
- **Visual Aesthetic:** Dark Cyber-Engineering (`#07090E` obsidian base, subtle oscilloscope grid, radial ambient spotlights, 1px crisp hairline borders `border-white/[0.08]`, amber `#E8A820` / emerald `#10B981` / sky `#38BDF8` accents).
- **Core Centerpiece:** Live Interactive Governance Cockpit with step visualization (_Draft Plan → Gate 1 Intent → Human Approval → MicroVM Sandbox → Gate 2 Drift → PR Replay_), streaming telemetry ticker, and interactive policy drilldown.
- **Core Mechanics Showcase:** 6-card asymmetric bento grid with cursor-driven hover glow spotlights, animated spend-cap gauge, secret redaction preview, and ephemeral microVM status indicator.
- **Constraints:** Pure Next.js 16 App Router, React 19, Tailwind CSS 4, Motion (`motion/react`), Lucide React. Zero heavy 3D dependencies. Instant LCP (< 1.2s), smooth 60fps, full WCAG 2.1 AA accessibility with `useReducedMotion()`.

## Assumptions

- Base palette maintains `#07090E` background, `#E8A820` primary governance amber, and `#10B981` passing gate emerald.
- Keep all existing marketing routes (`/sign-in`, `#early-access`, `#mechanism`, `#architecture`, `#security`) and semantic screen reader headings intact for compatibility and testing.
- Mobile experience gracefully adapts cockpit into a horizontal touch-scrollable visualizer and collapses bento grid into touch-friendly cards.

## Decision Log

- **D1 (Aesthetic Style):** Dark Cyber-Engineering chosen over tactile or editorial styles for maximum technical credibility with engineers.
- **D2 (Scope):** Full end-to-end revamp across Header, Hero, Problem Comparison, Mechanism Loop, Bento Mechanics, Architecture, and Early Access CTA.
- **D3 (Tech Stack):** Native Tailwind CSS 4 + Motion/React + SVG, rejecting heavy Three.js / WebGL engines for superior performance and mobile responsiveness.

## Architecture & Component Breakdown

1. **Marketing Header (`marketing-header.tsx`):**
   - Floating glassmorphic pill nav with backdrop-blur, live MicroVM engine status badge, active link highlights, and high-contrast CTA.
2. **Hero Section (`hero-section.tsx`):**
   - Typographic masthead with animated pill badge and dual action buttons.
   - Interactive Governance Cockpit with 6 sequential steps, live simulated run progression, interactive node inspection, and streaming terminal log ticker.
3. **Problem & Comparison Section (`problem-section.tsx`):**
   - Split card comparing ungoverned single-player chaos against DevOrbyx governance plane with glowing visual diff cues and interactive filter tabs.
4. **Mechanism Section (`mechanism-section.tsx`):**
   - The 8-step core loop presented with step connectors, glowing badge chips, and timeline telemetry indicators.
5. **Core Mechanics Bento (`core-mechanics.tsx`):**
   - Asymmetric 6-card bento grid with hover spotlight lighting:
     - Card 1: Project Brain (AST tree with secret redaction)
     - Card 2: Role-Gated Approvals (interactive action card)
     - Card 3: MicroVM Sandbox (live memory/network isolation status)
     - Card 4: Hard Spend Caps (interactive budget circuit breaker)
     - Card 5: No-Go Zones (protected directory file-tree)
     - Card 6: Deterministic Replay (frame scrubber)
6. **Architecture Section (`architecture-section.tsx`):**
   - Layered architecture topology showing `Developer IDE → LiteLLM Gate → Temporal Orchestrator → Firecracker MicroVM → Git Replay`.
7. **Early Access CTA (`early-access-cta.tsx`):**
   - High-contrast cyber terminal CTA with email input, verified badge, and instant submit response.

## Verification Plan

- Run `bun run --filter=@devorbyx/web typecheck` (zero TypeScript errors).
- Run `bun run --filter=@devorbyx/web lint` (zero linting issues).
- Run `bun test` in `apps/web` (all landing page and accessibility tests pass).
- Verify mobile responsiveness and reduced-motion states.
