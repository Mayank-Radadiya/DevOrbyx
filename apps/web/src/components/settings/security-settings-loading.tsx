import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors the heading and panel structure while security settings load. */
export function SecuritySettingsLoading({
  title,
  layout,
}: {
  title: string;
  layout: "allowlist" | "rules" | "identity";
}) {
  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <p role="status" className="sr-only">
        Loading {title}
      </p>
      <header className="space-y-3">
        <Skeleton aria-hidden="true" className="h-4 w-40 motion-reduce:animate-none" />
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <Skeleton aria-hidden="true" className="h-4 w-full max-w-md motion-reduce:animate-none" />
      </header>
      {layout === "rules" && (
        <div aria-hidden="true" className="grid gap-3 md:grid-cols-3">
          {[0, 1, 2].map((card) => (
            <Card key={card} className="space-y-3 p-4">
              <Skeleton className="h-4 w-24 bg-background motion-reduce:animate-none" />
              <Skeleton className="h-7 w-12 bg-background motion-reduce:animate-none" />
            </Card>
          ))}
        </div>
      )}
      <Card aria-hidden="true">
        <CardContent className="space-y-4 pt-6">
          <Skeleton className="h-5 w-40 bg-background motion-reduce:animate-none" />
          <Skeleton className="h-4 w-full max-w-sm bg-background motion-reduce:animate-none" />
          <div className="grid gap-3 lg:grid-cols-2">
            <Skeleton className="h-9 bg-background motion-reduce:animate-none" />
            <Skeleton className="h-9 bg-background motion-reduce:animate-none" />
          </div>
        </CardContent>
      </Card>
      {layout === "identity" && (
        <Card aria-hidden="true" className="space-y-4 p-6">
          <Skeleton className="h-5 w-36 bg-background motion-reduce:animate-none" />
          <Skeleton className="h-20 bg-background motion-reduce:animate-none" />
        </Card>
      )}
    </div>
  );
}
