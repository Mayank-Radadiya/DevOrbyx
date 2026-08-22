import Link from "next/link";
import { Building2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function OrgNotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-4 text-center">
      <div className="flex size-12 items-center justify-center rounded-full border border-border/60 bg-muted/40">
        <Building2Icon className="size-6 text-muted-foreground" aria-hidden />
      </div>
      <div className="space-y-1.5">
        <p className="font-mono text-xs text-muted-foreground">404</p>
        <h1 className="text-lg font-semibold text-foreground">Workspace not found</h1>
        <p className="mx-auto max-w-sm text-sm text-muted-foreground">
          This organization does not exist or you do not have access to it.
        </p>
      </div>
      <Button render={<Link href="/dashboard" />} className="mt-2">
        Return to Dashboard
      </Button>
    </div>
  );
}
