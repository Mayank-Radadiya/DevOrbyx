import { LockKeyhole } from "lucide-react";
import { PageHeader } from "@/components/redesign/page-header";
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
    <div className="min-w-0 space-y-4">
      <div className="min-w-0 space-y-2">
        <p className="min-w-0 truncate text-caption text-text-muted" title={organization}>{organization}</p>
        <PageHeader
          className={restricted ? undefined : "border-b-0 pb-0"}
          title={title}
          description={restricted ? undefined : description}
        />
      </div>
      {restricted ? (
        <Alert variant="warning">
          <LockKeyhole className="size-4" aria-hidden="true" />
          <AlertDescription>{description}</AlertDescription>
        </Alert>
      ) : (
        <nav aria-label="Analytics" className="flex flex-wrap gap-1 border-b border-hairline">
          {sections[section].map((item) => (
            <a
              key={item}
              href={`/dashboard/${slug}/analytics${links[item].path}`}
              aria-current={section === item ? "page" : undefined}
              className={cn(
                "inline-flex min-h-(--target) items-center rounded-t-md border-b-2 px-3 text-ui font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                section === item
                  ? "border-primary text-primary forced-colors:border-[Highlight] forced-colors:text-[LinkText]"
                  : "border-transparent text-text-muted hover:bg-surface-hover hover:text-text"
              )}
            >
              {links[item].label}
            </a>
          ))}
        </nav>
      )}
    </div>
  );
}
