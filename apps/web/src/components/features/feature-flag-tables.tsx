import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { AdminTable } from "@/components/admin/admin-table";
import { FeatureToggleSwitch } from "@/components/features/feature-toggle-switch";

interface GlobalFlag {
  key: string;
  description: string | null;
  isEnabled: boolean;
}

interface OrganizationOverride {
  featureKey: string;
  isEnabled: boolean;
  orgId: string;
  orgName: string;
}

/** Displays platform defaults and their authorized toggle actions. */
export function GlobalFlagTable({
  flags,
  toggleFlagAction,
}: {
  flags: GlobalFlag[];
  toggleFlagAction?: (key: string, enabled: boolean) => Promise<{ ok: boolean }>;
}) {
  return (
    <Card variant="outline" className="min-w-0 bg-panel">
      <CardHeader className="pb-4">
        <CardTitle role="heading" aria-level={2} className="text-lg">
          Global Flags
        </CardTitle>
        <CardDescription>
          Default state for every organization unless an override exists below.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {flags.length === 0 ? (
          <EmptyState
            heading="h3"
            title="No feature flags registered yet."
            description="Flags appear here when they are registered for the platform."
          />
        ) : (
          <AdminTable label="Global Flags" className="min-w-xl">
            <TableHeader className="bg-background">
              <TableRow>
                <TableHead>Key</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Enabled</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {flags.map((flag) => (
                <TableRow key={flag.key}>
                  <TableCell className="font-mono text-sm">{flag.key}</TableCell>
                  <TableCell className="whitespace-normal text-sm leading-snug text-muted-foreground">
                    {flag.description ?? "—"}
                  </TableCell>
                  <TableCell>
                    <Badge variant={flag.isEnabled ? "success" : "secondary"}>
                      {flag.isEnabled ? "on" : "off"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <FeatureToggleSwitch
                      checked={flag.isEnabled}
                      ariaLabel={`Toggle feature flag ${flag.key}`}
                      toggleAction={toggleFlagAction?.bind(null, flag.key)}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </AdminTable>
        )}
      </CardContent>
    </Card>
  );
}

/** Displays workspace-specific exceptions to the global defaults. */
export function OrganizationOverrideTable({
  overrides,
  toggleOverrideAction,
}: {
  overrides: OrganizationOverride[];
  toggleOverrideAction?: (key: string, orgId: string, enabled: boolean) => Promise<{ ok: boolean }>;
}) {
  return (
    <Card variant="outline" className="min-w-0 bg-panel">
      <CardHeader className="pb-4">
        <CardTitle role="heading" aria-level={2} className="text-lg">
          Org Overrides
        </CardTitle>
        <CardDescription>
          Per-organization opt-ins that take precedence over the global flag value.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {overrides.length === 0 ? (
          <EmptyState
            heading="h3"
            title="No organization overrides configured."
            description="Organizations use the global flag settings until an override exists."
          />
        ) : (
          <AdminTable label="Org Overrides" className="min-w-lg">
            <TableHeader className="bg-background">
              <TableRow>
                <TableHead>Organization</TableHead>
                <TableHead>Feature</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Enabled</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {overrides.map((o) => (
                <TableRow key={`${o.orgId}:${o.featureKey}`}>
                  <TableCell className="text-ui">
                    <span className="block min-w-0 max-w-48 truncate" title={o.orgName}>
                      {o.orgName}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono text-sm">{o.featureKey}</TableCell>
                  <TableCell>
                    <Badge variant={o.isEnabled ? "success" : "secondary"}>
                      {o.isEnabled ? "opted-in" : "opted-out"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <FeatureToggleSwitch
                      checked={o.isEnabled}
                      ariaLabel={`Toggle ${o.featureKey} for ${o.orgName} (${o.orgId})`}
                      toggleAction={toggleOverrideAction?.bind(null, o.featureKey, o.orgId)}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </AdminTable>
        )}
      </CardContent>
    </Card>
  );
}
