import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ShieldCheck, Lock, Cookie, CheckCircle2 } from "lucide-react";
import { ThemeToggle } from "@/components/motion/theme-toggle";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "DevOrbyx Privacy Policy — GDPR, CCPA, and compliance data governance.",
};

const SECTIONS = [
  { id: "overview", title: "1. Overview & Privacy by Default" },
  { id: "data-collection", title: "2. Information We Collect" },
  { id: "cookies-tracking", title: "3. Cookie Consent & Telemetry" },
  { id: "usage", title: "4. How We Use Information" },
  { id: "third-parties", title: "5. Third-Party Subprocessors" },
  { id: "gdpr-ccpa", title: "6. GDPR & CCPA User Rights" },
  { id: "security", title: "7. Data Security & Encryption" },
  { id: "retention", title: "8. Data Retention & Deletion" },
  { id: "contact", title: "9. Data Protection Officer & Contact" },
];

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-primary/20 selection:text-primary">
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-border/70 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="group inline-flex items-center gap-2 rounded-lg border border-border/80 bg-card/60 px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-border hover:bg-card hover:text-foreground"
            >
              <ArrowLeft className="size-3.5 transition-transform duration-150 group-hover:-translate-x-0.5" />
              <span>Back to Home</span>
            </Link>
            <div className="hidden sm:flex items-center gap-2 text-xs text-muted-foreground font-mono">
              <span>/</span>
              <span>Legal</span>
              <span>/</span>
              <span className="text-foreground font-medium">Privacy Policy</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/legal/terms"
              className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors px-2 py-1"
            >
              Terms of Service
            </Link>
            <ThemeToggle
              className="flex size-8 items-center justify-center rounded-lg border border-border/80 bg-card/60 text-muted-foreground hover:text-foreground transition-colors"
              iconClassName="size-3.5"
            />
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:py-16">
        <article className="space-y-10">
          {/* Document Header */}
          <header className="space-y-4 border-b border-border pb-8">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="size-3.5" />
              <span>GDPR &amp; CCPA Compliant</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground font-sans">
              Privacy Policy
            </h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>Effective Date: August 24, 2026</span>
              <span>•</span>
              <span>Last Revised: August 2026</span>
              <span>•</span>
              <span>Governance Version: 3.1.0</span>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">
              At DevOrbyx, we take privacy, transparency, and data sovereignty seriously. This
              Privacy Policy outlines how we collect, process, and safeguard your data across our
              platform and developer tools.
            </p>
          </header>

          {/* Quick Jump Table of Contents */}
          <nav
            aria-label="Table of Contents"
            className="rounded-xl border border-border/80 bg-muted/30 p-5"
          >
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
              Table of Contents
            </h2>
            <ul className="grid gap-1.5 sm:grid-cols-2 text-xs">
              {SECTIONS.map((sec) => (
                <li key={sec.id}>
                  <a
                    href={`#${sec.id}`}
                    className="text-muted-foreground hover:text-primary transition-colors flex items-center gap-1.5 py-0.5"
                  >
                    <span className="size-1 rounded-full bg-emerald-500/60" />
                    <span>{sec.title}</span>
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          {/* Privacy by Default Callout */}
          <div className="rounded-xl border border-border bg-card p-5 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
              <Lock className="size-4 text-emerald-500" />
              <span>Strict Privacy by Default Standard</span>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              We never load third-party marketing or product analytics tracking scripts without your
              explicit prior opt-in consent. By default, telemetry is dormant, and non-essential
              cookies remain blocked.
            </p>
          </div>

          {/* Sections Content */}
          <div className="space-y-10 text-sm leading-relaxed text-foreground/90">
            {/* Section 1 */}
            <section id="overview" className="space-y-3 scroll-mt-20">
              <h2 className="text-lg font-semibold tracking-tight text-foreground border-b border-border/50 pb-1.5">
                1. Overview &amp; Privacy by Default
              </h2>
              <p>
                DevOrbyx operates on the principle of minimal data collection. We only ingest
                repository metadata, pull request diffs, and developer interactions necessary to
                perform AI code reviews, guardrail evaluations, and team collaboration workflows.
              </p>
            </section>

            {/* Section 2 */}
            <section id="data-collection" className="space-y-3 scroll-mt-20">
              <h2 className="text-lg font-semibold tracking-tight text-foreground border-b border-border/50 pb-1.5">
                2. Information We Collect
              </h2>
              <p>We process the following categories of data:</p>
              <ul className="list-disc space-y-2 pl-5 text-muted-foreground">
                <li>
                  <strong className="text-foreground">Authentication &amp; Profile:</strong> GitHub
                  User ID, username, avatar URL, and primary email address provided via GitHub
                  OAuth.
                </li>
                <li>
                  <strong className="text-foreground">Repository Metadata:</strong> Repository
                  names, webhook events (pull requests, issues, pushes), branch names, and commit
                  SHAs for connected repos.
                </li>
                <li>
                  <strong className="text-foreground">AI Context &amp; Guardrail Telemetry:</strong>{" "}
                  Code diffs sent during pull request evaluation. We do NOT use your private code to
                  train foundational public AI models.
                </li>
                <li>
                  <strong className="text-foreground">Audit &amp; System Logs:</strong> Security
                  events, API key generation, role changes, and IP addresses stored for security
                  auditability.
                </li>
              </ul>
            </section>

            {/* Section 3 */}
            <section id="cookies-tracking" className="space-y-3 scroll-mt-20">
              <h2 className="text-lg font-semibold tracking-tight text-foreground border-b border-border/50 pb-1.5 flex items-center gap-2">
                <Cookie className="size-4 text-amber-500 inline" />
                <span>3. Cookie Consent &amp; Telemetry</span>
              </h2>
              <p>
                DevOrbyx uses essential cookies strictly necessary for authentication and session
                integrity. Non-essential product analytics cookies are strictly opt-in:
              </p>
              <div className="rounded-lg border border-border/80 bg-muted/40 p-4 text-xs space-y-2">
                <div className="font-semibold text-foreground">Cookie Categories:</div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded border border-border/60 bg-card p-2.5">
                    <span className="font-medium text-foreground">Essential Cookies:</span>
                    <p className="mt-1 text-muted-foreground">
                      Session tokens, CSRF protection, and consent preference storage (
                      <code>devorbit_cookie_consent</code>).
                    </p>
                  </div>
                  <div className="rounded border border-border/60 bg-card p-2.5">
                    <span className="font-medium text-foreground">Analytics Cookies:</span>
                    <p className="mt-1 text-muted-foreground">
                      Product usage metrics and feature engagement (only active upon explicit
                      &ldquo;Accept All&rdquo; consent).
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* Section 4 */}
            <section id="usage" className="space-y-3 scroll-mt-20">
              <h2 className="text-lg font-semibold tracking-tight text-foreground border-b border-border/50 pb-1.5">
                4. How We Use Information
              </h2>
              <ul className="list-disc space-y-1.5 pl-5 text-muted-foreground">
                <li>
                  To orchestrate autonomous AI pull request reviews and safety guardrail checks.
                </li>
                <li>
                  To maintain organization tenancy boundaries and enforce role-based access control
                  (RBAC).
                </li>
                <li>
                  To generate developer velocity telemetry and engineering health leaderboards.
                </li>
                <li>
                  To detect, prevent, and mitigate security threats or unauthorized platform access.
                </li>
              </ul>
            </section>

            {/* Section 5 */}
            <section id="third-parties" className="space-y-3 scroll-mt-20">
              <h2 className="text-lg font-semibold tracking-tight text-foreground border-b border-border/50 pb-1.5">
                5. Third-Party Subprocessors
              </h2>
              <p className="text-muted-foreground">
                DevOrbyx partners with industry-leading infrastructure and AI providers under strict
                Data Processing Agreements (DPAs):
              </p>
              <div className="grid gap-2 sm:grid-cols-3 text-xs">
                <div className="rounded border border-border bg-card p-3">
                  <div className="font-semibold text-foreground">OpenAI / LLM Providers</div>
                  <div className="text-muted-foreground mt-0.5">
                    Automated code reasoning &amp; triage
                  </div>
                </div>
                <div className="rounded border border-border bg-card p-3">
                  <div className="font-semibold text-foreground">Stripe</div>
                  <div className="text-muted-foreground mt-0.5">
                    Payment processing &amp; billing
                  </div>
                </div>
                <div className="rounded border border-border bg-card p-3">
                  <div className="font-semibold text-foreground">GitHub API</div>
                  <div className="text-muted-foreground mt-0.5">
                    OAuth &amp; repository synchronization
                  </div>
                </div>
              </div>
            </section>

            {/* Section 6 */}
            <section id="gdpr-ccpa" className="space-y-3 scroll-mt-20">
              <h2 className="text-lg font-semibold tracking-tight text-foreground border-b border-border/50 pb-1.5">
                6. GDPR &amp; CCPA User Rights
              </h2>
              <p>Under GDPR (EU) and CCPA (California), you have the right to:</p>
              <ul className="list-disc space-y-1.5 pl-5 text-muted-foreground">
                <li>
                  <strong className="text-foreground">Right of Access:</strong> Request a full copy
                  of your personal data held by DevOrbyx.
                </li>
                <li>
                  <strong className="text-foreground">Right to Rectification:</strong> Correct any
                  inaccurate or incomplete information.
                </li>
                <li>
                  <strong className="text-foreground">
                    Right to Erasure (&ldquo;Right to Be Forgotten&rdquo;):
                  </strong>{" "}
                  Request deletion of your user profile, organizations, and associated audit logs.
                </li>
                <li>
                  <strong className="text-foreground">Right to Data Portability:</strong> Export
                  your repository metrics and review histories in machine-readable JSON format.
                </li>
              </ul>
            </section>

            {/* Section 7 */}
            <section id="security" className="space-y-3 scroll-mt-20">
              <h2 className="text-lg font-semibold tracking-tight text-foreground border-b border-border/50 pb-1.5">
                7. Data Security &amp; Encryption
              </h2>
              <p>
                All data in transit is encrypted using TLS 1.3. Data at rest is encrypted using
                AES-256. API keys and webhook secrets are hashed with cryptographic salts, ensuring
                zero plaintext leakage across logs and database tables.
              </p>
            </section>

            {/* Section 8 */}
            <section id="retention" className="space-y-3 scroll-mt-20">
              <h2 className="text-lg font-semibold tracking-tight text-foreground border-b border-border/50 pb-1.5">
                8. Data Retention &amp; Deletion
              </h2>
              <p className="text-muted-foreground">
                Repository review logs are retained for the duration of your active subscription.
                When an organization is deleted or disconnected, all associated webhook payloads and
                analysis caches are purged within 30 calendar days.
              </p>
            </section>

            {/* Section 9 */}
            <section id="contact" className="space-y-3 scroll-mt-20">
              <h2 className="text-lg font-semibold tracking-tight text-foreground border-b border-border/50 pb-1.5">
                9. Data Protection Officer &amp; Contact
              </h2>
              <p className="text-muted-foreground">
                To exercise any of your GDPR/CCPA data rights, or for general inquiries, please
                contact our Data Protection Officer:
              </p>
              <div className="rounded-lg border border-border bg-card p-4 font-mono text-xs text-foreground">
                DevOrbyx Data Privacy Office
                <br />
                Email: privacy@devorbit.internal
                <br />
                DPO Direct: dpo@devorbit.internal
              </div>
            </section>
          </div>

          {/* Footer Navigation */}
          <footer className="border-t border-border pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-emerald-500" />
              <span>DevOrbyx GDPR/CCPA Privacy Controls Active</span>
            </div>
            <div className="flex items-center gap-4">
              <Link
                href="/legal/terms"
                className="hover:text-foreground transition-colors underline"
              >
                Terms of Service
              </Link>
              <Link href="/status" className="hover:text-foreground transition-colors underline">
                System Status
              </Link>
            </div>
          </footer>
        </article>
      </main>
    </div>
  );
}
