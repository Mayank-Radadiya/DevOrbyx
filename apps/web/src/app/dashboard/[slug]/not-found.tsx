import { ErrorState } from "@/components/errors/error-state";

/** Uses the same recovery for missing workspaces and inaccessible workspace pages. */
export default function OrgNotFound() {
  return (
    <ErrorState
      title="Workspace not found (404)"
      description="This page may be missing or you do not have access to it."
      className="min-h-[60vh] content-center"
    />
  );
}
