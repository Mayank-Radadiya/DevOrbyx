import Link from "next/link";
import { Card } from "@/components/ui/card";
import { WaitlistForm } from "@/components/landing/waitlist-form";
import { SectionHeader } from "@/components/landing/section-header";

const docsUrl = process.env.NEXT_PUBLIC_DOCS_URL || "https://docs.devorbit.com";

/** Closes the landing page with the second waitlist form and documentation link. */
export function FinalCtaSection() {
  return (
    <section className="bg-bg pb-12 lg:pb-16">
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        <Card className="px-6 py-12 text-center lg:px-12 lg:py-16">
          <SectionHeader
            align="center"
            title={
              <>
                Put your agents{" "}
                <span className="font-serif font-normal text-text-muted italic">on rails.</span>
              </>
            }
            lede="Connect your first repo in under five minutes."
          />
          <WaitlistForm source="final_cta" className="mx-auto mt-6" />
          <Link
            href={docsUrl}
            className="mt-4 inline-block rounded-md text-ui text-text-muted underline underline-offset-4 hover:text-text"
          >
            Read the docs →
          </Link>
        </Card>
      </div>
    </section>
  );
}
