import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/** Offers a retry with a generic message that keeps server error details private. */
export function SecuritySettingsError({ title, retry }: { title: string; retry: () => void }) {
  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-4 px-4 py-6 sm:px-6 sm:py-8">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <Alert variant="destructive">
        <AlertDescription>These settings could not be loaded. Try again.</AlertDescription>
      </Alert>
      <Button variant="outline" onClick={retry}>
        Retry
      </Button>
    </div>
  );
}
