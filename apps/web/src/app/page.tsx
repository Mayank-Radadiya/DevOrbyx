import Link from "next/link";
import { MarketingHeader } from "@/components/marketing/marketing-header";
import { MarketingFooter } from "@/components/marketing/marketing-footer";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Bot,
  ShieldCheck,
  BarChart3,
  Terminal,
  Zap,
  Lock,
  GitPullRequest,
  CheckCircle2,
  ArrowRight,
  Sparkles,
  GitBranch,
  Cpu,
  Code2,
  FileCheck2,
  Activity,
  Workflow,
} from "lucide-react";

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground selection:bg-primary/20 selection:text-primary">
      {/* Global Marketing Navigation */}
      <MarketingHeader />

      {/* Main Content Area */}
      <main className="flex-1">
        {/* --- Hero Section --- */}
        <section className="relative overflow-hidden pt-16 pb-20 md:pt-24 md:pb-28 lg:pt-32 lg:pb-36 border-b border-border/40">
          {/* Subtle Ambient Radial Glows */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 size-[650px] rounded-full bg-primary/10 blur-[130px] dark:bg-primary/15"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 -right-40 size-[450px] rounded-full bg-chart-1/10 blur-[110px]"
          />

          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 relative z-10">
            <div className="text-center max-w-4xl mx-auto space-y-6">
              {/* Product Badge */}
              <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/5 px-4 py-1.5 text-xs font-medium text-primary shadow-xs backdrop-blur-sm">
                <Sparkles className="size-3.5" />
                <span>DevOrbit 2.0 is Live • Next-Gen AI Code Reviews & Guardrails</span>
              </div>

              {/* Headline */}
              <h1 className="text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-extrabold tracking-tight text-foreground leading-[1.1]">
                Autonomous AI Engineering.
                <br />
                <span className="bg-linear-to-r from-primary via-indigo-500 to-sky-500 bg-clip-text text-transparent">
                  Faster Reviews. Zero Breaches.
                </span>
              </h1>

              {/* Subheadline */}
              <p className="text-base sm:text-lg md:text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed">
                DevOrbit continuously reviews pull requests, enforces deterministic security
                guardrails, and provides real-time telemetry for elite software engineering teams.
              </p>

              {/* Primary Call-to-Actions */}
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5 pt-4">
                <Link href="/sign-in">
                  <Button size="lg" className="h-12 px-7 text-sm font-semibold gap-2 shadow-md">
                    <span>Start Free with GitHub</span>
                    <ArrowRight className="size-4" />
                  </Button>
                </Link>
                <Link href="/developers/api">
                  <Button
                    variant="outline"
                    size="lg"
                    className="h-12 px-6 text-sm font-semibold gap-2 bg-card/60"
                  >
                    <Terminal className="size-4 text-primary" />
                    <span>Explore API Docs</span>
                  </Button>
                </Link>
                <Link href="/pricing">
                  <Button variant="ghost" size="lg" className="h-12 px-5 text-sm font-medium">
                    View Pricing
                  </Button>
                </Link>
              </div>

              {/* Trust & Guarantee Strip */}
              <div className="pt-8 flex flex-wrap items-center justify-center gap-6 sm:gap-8 text-xs text-muted-foreground font-medium">
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="size-4 text-emerald-500" />
                  <span>Zero-Retention Code Privacy</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="size-4 text-emerald-500" />
                  <span>Deterministic AST Guardrails</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="size-4 text-emerald-500" />
                  <span>1-Click GitHub App Setup</span>
                </div>
              </div>
            </div>

            {/* --- Hero Interactive Mockup Showcase --- */}
            <div className="mt-14 sm:mt-18 lg:mt-20 max-w-5xl mx-auto">
              <div className="relative rounded-2xl border border-border/80 bg-card/90 shadow-2xl backdrop-blur-xl overflow-hidden">
                {/* Mockup Header Bar */}
                <div className="flex items-center justify-between border-b border-border/60 bg-muted/40 px-4 py-3 sm:px-6">
                  <div className="flex items-center gap-2.5">
                    <span className="size-3 rounded-full bg-red-500/80" />
                    <span className="size-3 rounded-full bg-amber-500/80" />
                    <span className="size-3 rounded-full bg-emerald-500/80" />
                    <span className="ml-2 text-xs font-mono text-muted-foreground hidden sm:inline-block">
                      devorbit-agent-engine / pr-418-review.diff
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <Badge
                      variant="outline"
                      className="border-emerald-500/30 bg-emerald-500/10 text-emerald-500 text-[11px] gap-1 py-0.5 font-mono"
                    >
                      <CheckCircle2 className="size-3" />
                      <span>Review Complete: Passed</span>
                    </Badge>
                  </div>
                </div>

                {/* Mockup Body Content */}
                <div className="p-4 sm:p-6 lg:p-8 space-y-6">
                  {/* PR Header Meta */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/40 pb-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <GitPullRequest className="size-4 text-primary shrink-0" />
                        <h3 className="text-sm sm:text-base font-semibold text-foreground">
                          feat(auth): Upgrade OAuth2 Token Refresh & Personal Access Token (PAT)
                          Verification #418
                        </h3>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono">
                        <span>octocat/core-api</span>
                        <span>•</span>
                        <span className="text-primary font-medium">feat/auth-v2 → main</span>
                        <span>•</span>
                        <span>+42 -8 lines</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Badge variant="secondary" className="text-xs">
                        ⚡ 142ms AST Scan
                      </Badge>
                    </div>
                  </div>

                  {/* Guardrail Check Results Grid */}
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-border/60 bg-muted/20 p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-foreground flex items-center gap-1.5">
                          <ShieldCheck className="size-3.5 text-emerald-500" />
                          <span>Secret Redaction</span>
                        </span>
                        <span className="text-emerald-500 font-mono text-[10px]">0 LEAKS</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        AST scanner verified no hardcoded private keys or PAT tokens.
                      </p>
                    </div>

                    <div className="rounded-xl border border-border/60 bg-muted/20 p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-foreground flex items-center gap-1.5">
                          <Lock className="size-3.5 text-emerald-500" />
                          <span>OWASP Guardrails</span>
                        </span>
                        <span className="text-emerald-500 font-mono text-[10px]">100% PASS</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Cryptographic SHA-256 validation enforced on token lookups.
                      </p>
                    </div>

                    <div className="rounded-xl border border-border/60 bg-muted/20 p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-foreground flex items-center gap-1.5">
                          <Bot className="size-3.5 text-indigo-500" />
                          <span>AI Architecture Review</span>
                        </span>
                        <span className="text-indigo-400 font-mono text-[10px]">OPTIMAL</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Idempotent DB access pattern adheres to clean architecture standards.
                      </p>
                    </div>
                  </div>

                  {/* Inline Diff & AI Review Comment Preview */}
                  <div className="rounded-xl border border-border/60 bg-background/80 overflow-hidden font-mono text-xs">
                    <div className="border-b border-border/40 bg-muted/40 px-4 py-2 flex items-center justify-between text-muted-foreground text-[11px]">
                      <span>src/lib/auth-utils.ts</span>
                      <span>Lines 105–118</span>
                    </div>
                    <div className="p-4 space-y-1 text-muted-foreground overflow-x-auto">
                      <div className="text-zinc-500">
                        {" "}
                        const match = authHeader.match(/^Bearer\\s+(do_pat_[a-zA-Z0-9_]+)$/i);
                      </div>
                      <div className="text-red-500 dark:text-red-400 bg-red-500/10 px-2 py-0.5 rounded-sm">
                        - const session = insecureDecode(match[1]);
                      </div>
                      <div className="text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-sm">
                        + const verified = await verifyPersonalAccessToken(match[1]);
                      </div>
                      <div className="text-zinc-500">
                        {" "}
                        if (!verified) return createUnauthorizedResponse();
                      </div>
                    </div>

                    {/* Agent Comment Pill */}
                    <div className="border-t border-border/50 bg-primary/5 p-3.5 sm:p-4 flex items-start gap-3">
                      <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                        <Sparkles className="size-3.5" />
                      </div>
                      <div className="space-y-1 font-sans text-xs flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-foreground">DevOrbit AI Bot</span>
                          <Badge variant="outline" className="text-[10px] py-0 px-1.5 font-mono">
                            Verified Automated Review
                          </Badge>
                          <span className="text-muted-foreground text-[11px]">just now</span>
                        </div>
                        <p className="text-muted-foreground leading-relaxed">
                          Great security enhancement! Replacing unverified JWT decoding with
                          cryptographic hash lookup against the tokens table prevents privilege
                          escalation. Approved to merge.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Performance Stats KPI Strip */}
            <div className="mt-14 grid grid-cols-2 gap-4 md:grid-cols-4 lg:gap-6">
              <Card className="border-border/60 bg-card/60 p-5 text-center shadow-xs">
                <div className="text-3xl font-extrabold tracking-tight text-foreground font-mono">
                  10x
                </div>
                <div className="mt-1 text-xs text-muted-foreground font-medium">
                  Faster PR Turnaround Time
                </div>
              </Card>
              <Card className="border-border/60 bg-card/60 p-5 text-center shadow-xs">
                <div className="text-3xl font-extrabold tracking-tight text-emerald-500 font-mono">
                  99.4%
                </div>
                <div className="mt-1 text-xs text-muted-foreground font-medium">
                  Vulnerabilities Caught in CI
                </div>
              </Card>
              <Card className="border-border/60 bg-card/60 p-5 text-center shadow-xs">
                <div className="text-3xl font-extrabold tracking-tight text-primary font-mono">
                  &lt;150ms
                </div>
                <div className="mt-1 text-xs text-muted-foreground font-medium">
                  Real-Time SSE Telemetry Latency
                </div>
              </Card>
              <Card className="border-border/60 bg-card/60 p-5 text-center shadow-xs">
                <div className="text-3xl font-extrabold tracking-tight text-foreground font-mono">
                  100%
                </div>
                <div className="mt-1 text-xs text-muted-foreground font-medium">
                  Zero-Trust Policy Enforcement
                </div>
              </Card>
            </div>
          </div>
        </section>

        {/* --- Features Grid Section --- */}
        <section id="features" className="py-20 md:py-28 border-b border-border/40 bg-muted/10">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-3xl mx-auto space-y-4">
              <Badge variant="outline" className="text-xs uppercase tracking-wider text-primary">
                Core Capabilities
              </Badge>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
                Engineered for High-Velocity Software Teams
              </h2>
              <p className="text-base text-muted-foreground leading-relaxed">
                Everything you need to automate tedious code reviews, eliminate security risks
                before merging, and monitor your engineering velocity in real time.
              </p>
            </div>

            <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {/* Feature 1 */}
              <Card className="border-border/60 bg-card/70 backdrop-blur-sm transition-all hover:border-primary/40 hover:shadow-md">
                <CardHeader className="space-y-3">
                  <div className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Bot className="size-6" />
                  </div>
                  <CardTitle className="text-lg">Autonomous AI PR Reviews</CardTitle>
                  <CardDescription className="leading-relaxed">
                    Context-aware semantic AST analysis that identifies architectural regressions,
                    algorithmic bottlenecks, and edge case bugs with actionable inline suggestions.
                  </CardDescription>
                </CardHeader>
              </Card>

              {/* Feature 2 */}
              <Card className="border-border/60 bg-card/70 backdrop-blur-sm transition-all hover:border-primary/40 hover:shadow-md">
                <CardHeader className="space-y-3">
                  <div className="flex size-11 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-500">
                    <ShieldCheck className="size-6" />
                  </div>
                  <CardTitle className="text-lg">Deterministic Security Guardrails</CardTitle>
                  <CardDescription className="leading-relaxed">
                    Enforce zero-trust security rules, redact leaked API credentials, prevent SQL
                    injection vulnerabilities, and block risky PRs before they reach production.
                  </CardDescription>
                </CardHeader>
              </Card>

              {/* Feature 3 */}
              <Card className="border-border/60 bg-card/70 backdrop-blur-sm transition-all hover:border-primary/40 hover:shadow-md">
                <CardHeader className="space-y-3">
                  <div className="flex size-11 items-center justify-center rounded-xl bg-sky-500/10 text-sky-500">
                    <BarChart3 className="size-6" />
                  </div>
                  <CardTitle className="text-lg">Telemetry & Engineering Velocity</CardTitle>
                  <CardDescription className="leading-relaxed">
                    Track cycle time distributions, review approval rates, team throughput, and
                    cluster health with real-time SSE streaming and interactive macro charts.
                  </CardDescription>
                </CardHeader>
              </Card>

              {/* Feature 4 */}
              <Card className="border-border/60 bg-card/70 backdrop-blur-sm transition-all hover:border-primary/40 hover:shadow-md">
                <CardHeader className="space-y-3">
                  <div className="flex size-11 items-center justify-center rounded-xl bg-amber-500/10 text-amber-500">
                    <Zap className="size-6" />
                  </div>
                  <CardTitle className="text-lg">Project Brain & Codebase RAG</CardTitle>
                  <CardDescription className="leading-relaxed">
                    Natural language codebase queries powered by vector indexing. Understand legacy
                    modules, locate dependencies, and brainstorm architectural improvements.
                  </CardDescription>
                </CardHeader>
              </Card>

              {/* Feature 5 */}
              <Card className="border-border/60 bg-card/70 backdrop-blur-sm transition-all hover:border-primary/40 hover:shadow-md">
                <CardHeader className="space-y-3">
                  <div className="flex size-11 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-500">
                    <Cpu className="size-6" />
                  </div>
                  <CardTitle className="text-lg">Multi-Agent Swarm Intelligence</CardTitle>
                  <CardDescription className="leading-relaxed">
                    Parallel specialized subagents collaborate on security auditing, database schema
                    migration safety, and unit test generation without blocking each other.
                  </CardDescription>
                </CardHeader>
              </Card>

              {/* Feature 6 */}
              <Card className="border-border/60 bg-card/70 backdrop-blur-sm transition-all hover:border-primary/40 hover:shadow-md">
                <CardHeader className="space-y-3">
                  <div className="flex size-11 items-center justify-center rounded-xl bg-purple-500/10 text-purple-500">
                    <FileCheck2 className="size-6" />
                  </div>
                  <CardTitle className="text-lg">Enterprise Audit Logs & PAT</CardTitle>
                  <CardDescription className="leading-relaxed">
                    Tamper-proof append-only audit trail for every AI decision. Granular Personal
                    Access Tokens (PAT) with OpenAPI 3.0 specs for seamless CI/CD integration.
                  </CardDescription>
                </CardHeader>
              </Card>
            </div>
          </div>
        </section>

        {/* --- How It Works Section --- */}
        <section id="how-it-works" className="py-20 md:py-28 border-b border-border/40">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-3xl mx-auto space-y-4">
              <Badge variant="outline" className="text-xs uppercase tracking-wider text-primary">
                Simple Workflow
              </Badge>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
                How DevOrbit Integrates with Your Stack
              </h2>
              <p className="text-base text-muted-foreground leading-relaxed">
                Connect your GitHub organization in seconds and let DevOrbit safeguard your release
                pipeline.
              </p>
            </div>

            <div className="mt-16 grid gap-8 md:grid-cols-3 relative">
              {/* Step 1 */}
              <div className="relative rounded-2xl border border-border/60 bg-card/50 p-6 sm:p-8 space-y-4">
                <div className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground font-mono font-bold text-sm">
                  01
                </div>
                <h3 className="text-lg font-semibold text-foreground">
                  Connect GitHub Repositories
                </h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Install the official DevOrbit GitHub App with 1-click. Select all repositories or
                  specific services you want to monitor.
                </p>
              </div>

              {/* Step 2 */}
              <div className="relative rounded-2xl border border-border/60 bg-card/50 p-6 sm:p-8 space-y-4">
                <div className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground font-mono font-bold text-sm">
                  02
                </div>
                <h3 className="text-lg font-semibold text-foreground">Set Security Guardrails</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Configure custom deterministic rules, sensitive file path patterns, approval
                  thresholds, and reviewer persona preferences.
                </p>
              </div>

              {/* Step 3 */}
              <div className="relative rounded-2xl border border-border/60 bg-card/50 p-6 sm:p-8 space-y-4">
                <div className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground font-mono font-bold text-sm">
                  03
                </div>
                <h3 className="text-lg font-semibold text-foreground">Ship with Full Confidence</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Every new pull request triggers instant AST analysis, deterministic policy
                  verification, and actionable AI code commentary.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* --- Architecture & Telemetry Section --- */}
        <section id="architecture" className="py-20 md:py-28 border-b border-border/40 bg-muted/10">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid gap-12 lg:grid-cols-2 lg:items-center">
              <div className="space-y-6">
                <Badge variant="outline" className="text-xs uppercase tracking-wider text-primary">
                  Under the Hood
                </Badge>
                <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
                  Built for Enterprise Scale & Deterministic Precision
                </h2>
                <p className="text-base text-muted-foreground leading-relaxed">
                  DevOrbit combines distributed Temporal workflows, PostgreSQL persistence via
                  Drizzle ORM, Redis SSE event relays, and low-latency LLM agents to deliver
                  sub-second reviews without compromising security.
                </p>

                <div className="space-y-3.5 text-sm text-muted-foreground">
                  <div className="flex items-start gap-3">
                    <div className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-500">
                      <CheckCircle2 className="size-4" />
                    </div>
                    <span>
                      <strong className="text-foreground font-medium">Temporal Workflows:</strong>{" "}
                      Fault-tolerant, durable orchestration of complex multi-step reviews and
                      retries.
                    </span>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-500">
                      <CheckCircle2 className="size-4" />
                    </div>
                    <span>
                      <strong className="text-foreground font-medium">
                        Real-time SSE Gateway:
                      </strong>{" "}
                      Push notifications and live review progress streamed directly to your browser.
                    </span>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-500">
                      <CheckCircle2 className="size-4" />
                    </div>
                    <span>
                      <strong className="text-foreground font-medium">OpenAPI 3.0 Platform:</strong>{" "}
                      Full programmatic REST API with Personal Access Token authentication.
                    </span>
                  </div>
                </div>

                <div className="pt-2">
                  <Link href="/developers/api">
                    <Button variant="outline" className="gap-2">
                      <Code2 className="size-4 text-primary" />
                      <span>Read Developer API Docs</span>
                      <ArrowRight className="size-3.5" />
                    </Button>
                  </Link>
                </div>
              </div>

              {/* Visual Pipeline Stack */}
              <div className="rounded-2xl border border-border/80 bg-card p-6 sm:p-8 space-y-4 shadow-xl">
                <div className="flex items-center justify-between text-xs font-mono text-muted-foreground border-b border-border/60 pb-3">
                  <span>DevOrbit Event Mesh Flow</span>
                  <span className="text-emerald-500 font-semibold">ONLINE</span>
                </div>

                <div className="space-y-3 text-xs font-mono">
                  <div className="flex items-center justify-between rounded-lg bg-muted/40 p-3 border border-border/50">
                    <div className="flex items-center gap-2.5">
                      <GitBranch className="size-4 text-primary" />
<<<<<<< HEAD
                      <span className="text-foreground font-semibold">1. GitHub Webhook Ingest</span>
=======
                      <span className="text-foreground font-semibold">
                        1. GitHub Webhook Ingest
                      </span>
>>>>>>> 403f1a1 (feat(compliance): implement legal pages & GDPR cookie consent UI (Task 109))
                    </div>
                    <span className="text-muted-foreground">pull_request.opened</span>
                  </div>

                  <div className="flex items-center justify-between rounded-lg bg-muted/40 p-3 border border-border/50">
                    <div className="flex items-center gap-2.5">
                      <Workflow className="size-4 text-chart-1" />
<<<<<<< HEAD
                      <span className="text-foreground font-semibold">2. Temporal Orchestrator</span>
=======
                      <span className="text-foreground font-semibold">
                        2. Temporal Orchestrator
                      </span>
>>>>>>> 403f1a1 (feat(compliance): implement legal pages & GDPR cookie consent UI (Task 109))
                    </div>
                    <span className="text-muted-foreground">ReviewWorkflow()</span>
                  </div>

                  <div className="flex items-center justify-between rounded-lg bg-muted/40 p-3 border border-border/50">
                    <div className="flex items-center gap-2.5">
                      <ShieldCheck className="size-4 text-emerald-500" />
<<<<<<< HEAD
                      <span className="text-foreground font-semibold">3. Deterministic Guardrail</span>
=======
                      <span className="text-foreground font-semibold">
                        3. Deterministic Guardrail
                      </span>
>>>>>>> 403f1a1 (feat(compliance): implement legal pages & GDPR cookie consent UI (Task 109))
                    </div>
                    <span className="text-emerald-500">AST Policy PASS</span>
                  </div>

                  <div className="flex items-center justify-between rounded-lg bg-muted/40 p-3 border border-border/50">
                    <div className="flex items-center gap-2.5">
                      <Bot className="size-4 text-indigo-500" />
<<<<<<< HEAD
                      <span className="text-foreground font-semibold">4. Multi-Agent AI Review</span>
=======
                      <span className="text-foreground font-semibold">
                        4. Multi-Agent AI Review
                      </span>
>>>>>>> 403f1a1 (feat(compliance): implement legal pages & GDPR cookie consent UI (Task 109))
                    </div>
                    <span className="text-indigo-400">DeepDiff Analysis</span>
                  </div>

                  <div className="flex items-center justify-between rounded-lg bg-muted/40 p-3 border border-border/50">
                    <div className="flex items-center gap-2.5">
                      <Activity className="size-4 text-sky-500" />
<<<<<<< HEAD
                      <span className="text-foreground font-semibold">5. Live SSE Stream Relay</span>
=======
                      <span className="text-foreground font-semibold">
                        5. Live SSE Stream Relay
                      </span>
>>>>>>> 403f1a1 (feat(compliance): implement legal pages & GDPR cookie consent UI (Task 109))
                    </div>
                    <span className="text-sky-400">Port 4001 Push</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* --- Social Proof & Testimonials Section --- */}
        <section className="py-20 md:py-28 border-b border-border/40">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-3xl mx-auto space-y-4">
              <Badge variant="outline" className="text-xs uppercase tracking-wider text-primary">
                Testimonials
              </Badge>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
                Loved by Modern Engineering Teams
              </h2>
              <p className="text-base text-muted-foreground">
                Here is what engineering leaders and security architects say about shipping with
                DevOrbit.
              </p>
            </div>

            <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              <Card className="border-border/60 bg-card/60 p-6 space-y-4">
                <p className="text-sm text-muted-foreground leading-relaxed italic">
                  &ldquo;DevOrbit has cut our pull request review turnaround by over 70%. The AST
<<<<<<< HEAD
                  guardrails catch subtle security issues and secret leaks that standard linters miss
                  completely.&rdquo;
=======
                  guardrails catch subtle security issues and secret leaks that standard linters
                  miss completely.&rdquo;
>>>>>>> 403f1a1 (feat(compliance): implement legal pages & GDPR cookie consent UI (Task 109))
                </p>
                <div className="flex items-center gap-3 pt-2 border-t border-border/40">
                  <div className="size-9 rounded-full bg-primary/20 flex items-center justify-center text-primary font-bold text-xs">
                    AK
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-foreground">Alex Kravitz</div>
<<<<<<< HEAD
                    <div className="text-[11px] text-muted-foreground">VP of Engineering, ScaleCloud</div>
=======
                    <div className="text-[11px] text-muted-foreground">
                      VP of Engineering, ScaleCloud
                    </div>
>>>>>>> 403f1a1 (feat(compliance): implement legal pages & GDPR cookie consent UI (Task 109))
                  </div>
                </div>
              </Card>

              <Card className="border-border/60 bg-card/60 p-6 space-y-4">
                <p className="text-sm text-muted-foreground leading-relaxed italic">
                  &ldquo;The zero-retention code privacy model gave our security team immediate
                  confidence to adopt DevOrbit across all 50+ enterprise repositories.&rdquo;
                </p>
                <div className="flex items-center gap-3 pt-2 border-t border-border/40">
                  <div className="size-9 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-500 font-bold text-xs">
                    SM
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-foreground">Sarah Miller</div>
<<<<<<< HEAD
                    <div className="text-[11px] text-muted-foreground">Head of AppSec, FinSecure</div>
=======
                    <div className="text-[11px] text-muted-foreground">
                      Head of AppSec, FinSecure
                    </div>
>>>>>>> 403f1a1 (feat(compliance): implement legal pages & GDPR cookie consent UI (Task 109))
                  </div>
                </div>
              </Card>

              <Card className="border-border/60 bg-card/60 p-6 space-y-4">
                <p className="text-sm text-muted-foreground leading-relaxed italic">
                  &ldquo;The Project Brain chat and telemetry charts give our tech leads clear
                  visibility into cycle times, velocity bottlenecks, and code health trends.&rdquo;
                </p>
                <div className="flex items-center gap-3 pt-2 border-t border-border/40">
                  <div className="size-9 rounded-full bg-sky-500/20 flex items-center justify-center text-sky-500 font-bold text-xs">
                    DL
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-foreground">David Liu</div>
<<<<<<< HEAD
                    <div className="text-[11px] text-muted-foreground">Staff Architect, DataFlow</div>
=======
                    <div className="text-[11px] text-muted-foreground">
                      Staff Architect, DataFlow
                    </div>
>>>>>>> 403f1a1 (feat(compliance): implement legal pages & GDPR cookie consent UI (Task 109))
                  </div>
                </div>
              </Card>
            </div>
          </div>
        </section>

        {/* --- High Conversion CTA Banner --- */}
        <section className="py-20 md:py-28 relative overflow-hidden bg-primary/5">
          <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 text-center space-y-6 relative z-10">
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-extrabold tracking-tight text-foreground">
              Ready to Accelerate Your Engineering Workflow?
            </h2>
            <p className="text-base sm:text-lg text-muted-foreground max-w-2xl mx-auto leading-relaxed">
              Join thousands of developers shipping faster, cleaner, and more secure code every day.
              Get started with DevOrbit in under 2 minutes.
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-4">
              <Link href="/sign-in">
                <Button size="lg" className="h-12 px-8 text-base font-semibold gap-2 shadow-lg">
                  <span>Get Started for Free</span>
                  <ArrowRight className="size-4" />
                </Button>
              </Link>
              <Link href="/pricing">
                <Button variant="outline" size="lg" className="h-12 px-6 text-base font-medium">
                  Compare Pricing Plans
                </Button>
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* Global Marketing Footer */}
      <MarketingFooter />
    </div>
  );
}
