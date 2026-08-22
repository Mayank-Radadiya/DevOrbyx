import { Badge } from "@/components/ui/badge";
import type { OrgRole } from "@/lib/validations/invite";

const ROLE_BADGE_VARIANT: Record<OrgRole, "default" | "info" | "success" | "secondary"> = {
  owner: "default",
  maintainer: "info",
  contributor: "success",
  viewer: "secondary",
};

export function RoleBadge({ role }: { role: OrgRole }) {
  return (
    <Badge variant={ROLE_BADGE_VARIANT[role]} className="capitalize">
      {role}
    </Badge>
  );
}
