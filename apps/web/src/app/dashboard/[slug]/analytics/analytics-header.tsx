import { Alert, AlertDescription } from "@/components/ui/alert";
import { cn } from "@/lib/utils";

const links = {
  overview: { label: "Overview", path: "" },
  dora: { label: "DORA Metrics", path: "/dora" },
  quality: { label: "Code Quality", path: "/quality" },
  roi: { label: "ROI", path: "/roi" },
} as const;

type AnalyticsPage = keyof typeof links;

const sections = {
  overview: ["overview", "roi", "dora"],
  dora: ["overview", "dora", "quality"],
  quality: ["overview", "dora", "quality"],
  roi: ["overview", "roi", "dora"],
} as const;

interface AnalyticsHeaderProps {
  section: AnalyticsPage;
  slug: string;
  organization: string;
  title: string;
  description: string;
  restricted?: boolean;
}

/** Renders the workspace analytics heading and links available on the current page. */
export function AnalyticsHeader({
  section,
  slug,
  organization,
  title,
  description,
  restricted = false,
}: AnalyticsHeaderProps) {
  return (
    <header className="space-y-4 border-b border-border pb-4">
      <p className="text-sm font-medium text-muted-foreground wrap-anywhere">{organization}</p>
      <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-display">
        {title}
      </h1>
      {restricted ? (
        <Alert variant="warning">
          <AlertDescription>{description}</AlertDescription>
        </Alert>
      ) : (
        <>
          <p className="max-w-prose text-sm text-muted-foreground">{description}</p>
          <nav aria-label="Analytics" className="flex flex-wrap gap-2">
            {sections[section].map((item) => (
              <a
                key={item}
                href={`/dashboard/${slug}/analytics${links[item].path}`}
                aria-current={section === item ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-9 items-center rounded-md border px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  section === item
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-transparent text-muted-foreground hover:bg-surface hover:text-foreground"
                )}
              >
                {links[item].label}
              </a>
            ))}
          </nav>
        </>
      )}
    </header>
  );
}
