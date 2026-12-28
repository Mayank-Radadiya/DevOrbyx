import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

const layout = "mx-auto w-full min-w-0 max-w-5xl space-y-8 px-4 py-6 sm:px-6 sm:py-8";

/** Keeps the settings heading and reserves space for the controls and list while loading. */
export function ApiKeysSettingsLoading({
  title,
  providerKeys = false,
}: {
  title: string;
  providerKeys?: boolean;
}) {
  return (
    <div className={layout}>
      <header className="space-y-3">
        {!providerKeys && (
          <Skeleton aria-hidden="true" className="h-5 w-48 motion-reduce:animate-none" />
        )}
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <Skeleton aria-hidden="true" className="h-5 w-full max-w-md motion-reduce:animate-none" />
        {providerKeys && (
          <Skeleton aria-hidden="true" className="h-6 w-32 motion-reduce:animate-none" />
        )}
      </header>
      <p role="status" className="sr-only">
        Loading {title}
      </p>
      <div aria-hidden="true" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Skeleton className="h-6 w-48 motion-reduce:animate-none" />
          {!providerKeys && <Skeleton className="h-9 w-40 motion-reduce:animate-none" />}
        </div>
        {providerKeys && <Skeleton className="h-16 motion-reduce:animate-none" />}
        <div className="space-y-3 rounded-[var(--radius-panel)] border border-border p-4">
          <Skeleton className="h-5 w-1/2 motion-reduce:animate-none" />
          <Skeleton className="h-8 w-full motion-reduce:animate-none" />
          <Skeleton className="h-8 w-full motion-reduce:animate-none" />
        </div>
      </div>
    </div>
  );
}

/** Shows a generic route failure with a retry action. */
export function ApiKeysSettingsError({ title, retry }: { title: string; retry: () => void }) {
  return (
    <div className={layout}>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <Alert variant="destructive">
        <AlertDescription>Key settings could not be loaded. Try again.</AlertDescription>
      </Alert>
      <Button variant="outline" onClick={retry}>
        Retry
      </Button>
    </div>
  );
}
