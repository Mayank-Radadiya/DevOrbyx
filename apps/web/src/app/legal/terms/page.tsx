import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Shield, FileText, CheckCircle2, AlertCircle } from "lucide-react";
import { ThemeToggle } from "@/components/motion/theme-toggle";

export const metadata: Metadata = {
  title: "Terms of Service",
  description:
    "DevOrbit Terms of Service — Rules, guidelines, and agreements for using our platform.",
};

const SECTIONS = [
  { id: "acceptance", title: "1. Acceptance of Terms" },
  { id: "accounts", title: "2. User Accounts & Organization Access" },
  { id: "intellectual-property", title: "3. Intellectual Property & AI Generation" },
  { id: "acceptable-use", title: "4. Acceptable Use Policy & Guardrails" },
  { id: "billing", title: "5. Subscriptions, Usage Limits & Billing" },
  { id: "liability", title: "6. Warranty Disclaimer & Limitation of Liability" },
  { id: "termination", title: "7. Account Termination & Suspension" },
  { id: "modifications", title: "8. Changes to Terms" },
  { id: "contact", title: "9. Contact & Governance" },
];

export default function TermsOfServicePage() {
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
              <span className="text-foreground font-medium">Terms of Service</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/legal/privacy"
              className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors px-2 py-1"
            >
              Privacy Policy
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
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
              <FileText className="size-3.5" />
              <span>Compliance &amp; Governance</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground font-sans">
              Terms of Service
            </h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>Effective Date: August 24, 2026</span>
              <span>•</span>
              <span>Last Revised: August 2026</span>
              <span>•</span>
              <span>Version: 2.4.0</span>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Please read these Terms of Service (&ldquo;Terms&rdquo;) carefully before using
              DevOrbit (&ldquo;the Service&rdquo;, &ldquo;we&rdquo;, &ldquo;our&rdquo;, or
              &ldquo;us&rdquo;). By accessing or connecting any repository to DevOrbit, you agree to
              be bound by these Terms.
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
                    <span className="size-1 rounded-full bg-primary/60" />
                    <span>{sec.title}</span>
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          {/* Key Summary Callout */}
          <div className="rounded-xl border border-border bg-card p-5 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
              <Shield className="size-4 text-primary" />
              <span>Summary of Key Principles</span>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              You retain 100% ownership of your source code and repositories. DevOrbit accesses your
              code solely to execute automated pull request reviews, deterministic guardrails, and
              developer telemetry as configured by your organization administrators.
            </p>
          </div>

          {/* Sections Content */}
          <div className="space-y-10 text-sm leading-relaxed text-foreground/90">
            {/* Section 1 */}
            <section id="acceptance" className="space-y-3 scroll-mt-20">
              <h2 className="text-lg font-semibold tracking-tight text-foreground border-b border-border/50 pb-1.5">
                1. Acceptance of Terms
              </h2>
              <p>
                By creating an account, authenticating through GitHub, or authorizing the DevOrbit
                GitHub App for your repositories, you confirm that you are at least 18 years of age
                (or the legal age of majority in your jurisdiction) and possess full authority to
                bind yourself or the entity you represent to these Terms.
              </p>
              <p className="text-muted-foreground">
                If you do not agree to all terms and conditions herein, you must immediately
                disconnect your repositories and cease all access to the Service.
              </p>
            </section>

            {/* Section 2 */}
            <section id="accounts" className="space-y-3 scroll-mt-20">
              <h2 className="text-lg font-semibold tracking-tight text-foreground border-b border-border/50 pb-1.5">
                2. User Accounts &amp; Organization Access
              </h2>
              <p>
                Access to DevOrbit is provisioned via GitHub OAuth and organization memberships. You
                are responsible for maintaining the confidentiality of your credentials and API
                tokens.
              </p>
              <ul className="list-disc space-y-1.5 pl-5 text-muted-foreground">
                <li>
                  <strong className="text-foreground">Role-Based Access Control (RBAC):</strong>{" "}
                  Organization owners designate permissions (Owner, Maintainer, Contributor,
                  Viewer). You agree to respect the permission boundaries enforced by the platform.
                </li>
                <li>
                  <strong className="text-foreground">Activity Logging:</strong> Audit logs record
                  critical system actions (role adjustments, token generation, repository
                  connections) to ensure team security and accountability.
                </li>
              </ul>
            </section>

            {/* Section 3 */}
            <section id="intellectual-property" className="space-y-3 scroll-mt-20">
              <h2 className="text-lg font-semibold tracking-tight text-foreground border-b border-border/50 pb-1.5">
                3. Intellectual Property &amp; AI Generation
              </h2>
              <p>
                <strong className="text-foreground">Your Code:</strong> You and your licensors
                retain all right, title, and interest in and to your codebases, commit histories,
                and proprietary algorithms. DevOrbit claims no intellectual property ownership over
                your content.
              </p>
              <p>
                <strong className="text-foreground">AI Review Suggestions:</strong> AI-generated
                review comments, automated code modifications, and suggestions created by DevOrbit
                in response to pull requests are provided as developer aids. You remain solely
                responsible for validating and merging any suggested changes.
              </p>
            </section>

            {/* Section 4 */}
            <section id="acceptable-use" className="space-y-3 scroll-mt-20">
              <h2 className="text-lg font-semibold tracking-tight text-foreground border-b border-border/50 pb-1.5">
                4. Acceptable Use Policy &amp; Guardrails
              </h2>
              <p>When utilizing DevOrbit, you agree not to:</p>
              <ul className="list-disc space-y-1.5 pl-5 text-muted-foreground">
                <li>
                  Attempt to bypass, disable, or reverse-engineer deterministic security guardrails.
                </li>
                <li>
                  Submit malicious payloads, viruses, or exploit code designed to disrupt the
                  platform.
                </li>
                <li>
                  Abuse API rate limits or deploy unauthorized automation against internal
                  endpoints.
                </li>
                <li>
                  Violate any applicable local, state, national, or international privacy laws.
                </li>
              </ul>
            </section>

            {/* Section 5 */}
            <section id="billing" className="space-y-3 scroll-mt-20">
              <h2 className="text-lg font-semibold tracking-tight text-foreground border-b border-border/50 pb-1.5">
                5. Subscriptions, Usage Limits &amp; Billing
              </h2>
              <p>
                DevOrbit provides free and paid subscription tiers (e.g. Pro, Enterprise). Usage
                quotas including active repository counts, monthly AI PR review limits, and seat
                allocations are enforced according to your active plan.
              </p>
              <p className="text-muted-foreground">
                Payments are processed securely via Stripe. Subscriptions renew automatically unless
                cancelled prior to the conclusion of the billing cycle.
              </p>
            </section>

            {/* Section 6 */}
            <section id="liability" className="space-y-3 scroll-mt-20">
              <h2 className="text-lg font-semibold tracking-tight text-foreground border-b border-border/50 pb-1.5">
                6. Warranty Disclaimer &amp; Limitation of Liability
              </h2>
              <div className="rounded-lg border border-border/80 bg-muted/40 p-4 text-xs text-muted-foreground space-y-2">
                <div className="flex items-center gap-1.5 font-semibold text-foreground">
                  <AlertCircle className="size-3.5 text-amber-500" />
                  <span>AS-IS Disclaimer</span>
                </div>
                <p>
                  THE SERVICE IS PROVIDED &ldquo;AS IS&rdquo; AND &ldquo;AS AVAILABLE&rdquo; WITHOUT
                  WARRANTIES OF ANY KIND, EITHER EXPRESS OR IMPLIED. DEVORBIT DISCLAIMS ALL
                  WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND
                  NON-INFRINGEMENT.
                </p>
              </div>
            </section>

            {/* Section 7 */}
            <section id="termination" className="space-y-3 scroll-mt-20">
              <h2 className="text-lg font-semibold tracking-tight text-foreground border-b border-border/50 pb-1.5">
                7. Account Termination &amp; Suspension
              </h2>
              <p>
                We reserve the right to suspend or terminate your access to the Service at any time
                for violations of these Terms, non-payment, or security risks. You may disconnect
                your repositories and delete your account at any time through the workspace
                settings.
              </p>
            </section>

            {/* Section 8 */}
            <section id="modifications" className="space-y-3 scroll-mt-20">
              <h2 className="text-lg font-semibold tracking-tight text-foreground border-b border-border/50 pb-1.5">
                8. Changes to Terms
              </h2>
              <p>
                We may revise these Terms periodically. If revisions are material, we will provide
                notice via email or in-app notifications at least 14 days before new terms take
                effect.
              </p>
            </section>

            {/* Section 9 */}
            <section id="contact" className="space-y-3 scroll-mt-20">
              <h2 className="text-lg font-semibold tracking-tight text-foreground border-b border-border/50 pb-1.5">
                9. Contact &amp; Governance
              </h2>
              <p className="text-muted-foreground">
                For questions regarding these Terms or legal compliance inquiries, please contact
                our governance team at:
              </p>
              <div className="rounded-lg border border-border bg-card p-4 font-mono text-xs text-foreground">
                DevOrbit Governance &amp; Legal
                <br />
                Email: compliance@devorbit.internal
                <br />
                Security Operations: security@devorbit.internal
              </div>
            </section>
          </div>

          {/* Footer Navigation */}
          <footer className="border-t border-border pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-emerald-500" />
              <span>DevOrbit Legal &amp; Compliance Standards Verified</span>
            </div>
            <div className="flex items-center gap-4">
              <Link
                href="/legal/privacy"
                className="hover:text-foreground transition-colors underline"
              >
                Privacy Policy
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
