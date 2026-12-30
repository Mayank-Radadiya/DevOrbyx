import type { Metadata } from "next";
import { TooManyRequestsView } from "@/components/rate-limit/too-many-requests-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Too Many Requests (429)",
};

type RetrySearchParams = { retryAfter?: string | string[] };

interface TooManyRequestsPageProps {
  searchParams?: Promise<RetrySearchParams> | RetrySearchParams;
}

/** Shows the rate limiter recovery screen using the supplied retry interval. */
export default async function TooManyRequestsPage({ searchParams }: TooManyRequestsPageProps) {
  const rawRetryAfter = (await searchParams)?.retryAfter;
  const parsed =
    typeof rawRetryAfter === "string" && /^\d+$/.test(rawRetryAfter) ? Number(rawRetryAfter) : NaN;
  const initialRetryAfter = Number.isSafeInteger(parsed) ? parsed : 60;

  return <TooManyRequestsView key={initialRetryAfter} initialRetryAfter={initialRetryAfter} />;
}
