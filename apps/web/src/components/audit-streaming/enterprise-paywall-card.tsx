import Link from "next/link";
import { ArrowRight, Lock, Radio, Shield } from "lucide-react";
import { Card, CardHeader, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/** Shows the upgrade action for organizations without audit streaming. */
export function EnterprisePaywallCard({ orgSlug }: { orgSlug: string }) {
  return (
    <Card variant="outline" data-testid="enterprise-paywall-card">
      <CardHeader className="p-4 sm:p-6">
        <Badge variant="secondary" className="w-fit">
          Enterprise Feature
        </Badge>
        <h2 className="text-section font-medium tracking-tight">
          Real-Time Audit Log Streaming (SIEM Integration)
        </h2>
        <CardDescription className="max-w-prose">
          Stream DevOrbyx audit logs in real-time to your Security Information and Event Management
          (SIEM) tools including Datadog, Splunk HTTP Event Collector (HEC), or custom HTTPS
          webhooks.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-6 px-4 pb-4 sm:px-6 sm:pb-6">
        <div className="divide-y divide-hairline rounded-(--radius-panel) border border-hairline">
          <div className="space-y-1 px-4 py-3">
            <div className="flex items-center gap-2 font-semibold text-sm text-foreground">
              <Lock aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span>AES-256-GCM Encryption</span>
            </div>
            <p className="text-xs text-muted-foreground">
              All customer API keys and ingest tokens are securely encrypted at rest. Tokens are
              masked upon saving.
            </p>
          </div>

          <div className="space-y-1 px-4 py-3">
            <div className="flex items-center gap-2 font-semibold text-sm text-foreground">
              <Radio aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span>Event-Driven Delivery</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Asynchronous event delivery powered by Temporal ensures zero latency overhead on main
              platform requests.
            </p>
          </div>

          <div className="space-y-1 px-4 py-3">
            <div className="flex items-center gap-2 font-semibold text-sm text-foreground">
              <Shield aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span>Failover & Circuit Breaking</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Automatic retry with exponential backoff and safe destination pausing on
              authentication failures.
            </p>
          </div>
        </div>

        <div className="flex flex-col items-start justify-between gap-4 border-t border-hairline pt-4 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <div className="font-semibold text-sm text-foreground">
              Ready to connect your enterprise SIEM?
            </div>
            <p className="text-xs text-muted-foreground">
              Upgrade your organization plan to Enterprise to unlock audit streaming and dedicated
              compliance features.
            </p>
          </div>

          <Button
            render={<Link href={`/dashboard/${orgSlug}/settings/billing`} />}
            data-testid="upgrade-to-enterprise-button"
          >
            Upgrade Plan
            <ArrowRight aria-hidden="true" className="size-4" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
