import type { Metadata } from "next";
import { TooManyRequestsView } from "@/components/rate-limit/too-many-requests-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Too Many Requests (429) — DevOrbit",
};

interface TooManyRequestsPageProps {
  searchParams?: Promise<{ retryAfter?: string }> | { retryAfter?: string };
}

export default async function TooManyRequestsPage({ searchParams }: TooManyRequestsPageProps) {
  const resolvedParams = searchParams ? await Promise.resolve(searchParams) : undefined;
  const rawRetryAfter = resolvedParams?.retryAfter;
  const initialRetryAfter = rawRetryAfter ? parseInt(rawRetryAfter, 10) || 60 : 60;

  return <TooManyRequestsView initialRetryAfter={initialRetryAfter} />;
}
