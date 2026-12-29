import { ErrorState } from "@/components/errors/error-state";

/** Returns visitors to a known destination when a page is missing. */
export default function NotFound() {
  return (
    <ErrorState
      title="Page not found (404)"
      description="This page may have moved or the address may be incorrect."
      className="min-h-[60vh] content-center"
    />
  );
}
