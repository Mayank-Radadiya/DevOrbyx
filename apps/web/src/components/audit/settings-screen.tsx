import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";

/** Places the settings title and content inside the existing workspace landmark. */
export function AuditSettingsScreen({
  title,
  description,
  settingsHref,
  children,
}: {
  title: string;
  description?: string;
  settingsHref?: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto min-w-0 max-w-6xl space-y-6 px-4 py-6 lg:px-8 lg:py-8">
      <header className="space-y-2 border-b border-border pb-6">
        {settingsHref && (
          <Button variant="link" size="sm" className="-ms-2" render={<Link href={settingsHref} />}>
            <ChevronLeft aria-hidden="true" className="size-4" />
            Back to settings
          </Button>
        )}
        <h1 className="wrap-anywhere text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          {title}
        </h1>
        {description && <p className="max-w-prose text-sm text-muted-foreground">{description}</p>}
      </header>
      {children}
    </div>
  );
}

/** Groups the controls and data for one settings task. */
export function AuditSettingsPanel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card variant="outline" className="min-w-0">
      <CardHeader className="p-4 sm:p-6">
        <h2 className="text-section font-medium tracking-tight">{title}</h2>
      </CardHeader>
      <CardContent className="px-4 pb-4 sm:px-6 sm:pb-6">{children}</CardContent>
    </Card>
  );
}
