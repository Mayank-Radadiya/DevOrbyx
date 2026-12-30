import type { ReactNode } from "react";
import Link from "next/link";
import { WaitlistForm } from "@/components/marketing/waitlist-form";
import { SectionHeader } from "@/components/landing/section-header";
import { docsUrl } from "@/lib/docs-url";
import { cn } from "@/lib/utils";

/** Closes the landing page with the second waitlist form and documentation link. */
export function FinalCtaSection({
  waitlist = <WaitlistForm source="final_cta" />,
  className,
}: { waitlist?: ReactNode; className?: string } = {}) {
  return (
    <section className={cn("bg-bg pb-12", className)}>
      <div className="mx-auto max-w-[79rem] px-4 sm:px-6 xl:px-8">
        <div className="grid gap-6 border-t border-hairline pt-8 lg:grid-cols-2 lg:gap-16 lg:pt-12">
          <SectionHeader
            title="Get early access"
            lede="Join the waitlist to connect your first repository."
          />
          <div className="min-w-0">
            {waitlist}
            <Link
              href={docsUrl}
              className="mt-2 inline-flex min-h-(--target) items-center rounded-md text-ui text-text-muted underline underline-offset-4 hover:text-text"
            >
              Read the docs
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
