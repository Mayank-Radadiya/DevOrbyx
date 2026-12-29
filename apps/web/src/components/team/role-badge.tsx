import { Badge } from "@/components/ui/badge";
import type { OrgRole } from "@/lib/validations/invite";

const ROLE_LABELS: Record<OrgRole, string> = {
  owner: "Owner",
  maintainer: "Maintainer",
  contributor: "Contributor",
  viewer: "Viewer",
};

/** Displays a role label consistently in roster and invitation tables. */
export function RoleBadge({ role }: { role: OrgRole }) {
  return <Badge variant="secondary">{ROLE_LABELS[role]}</Badge>;
}
