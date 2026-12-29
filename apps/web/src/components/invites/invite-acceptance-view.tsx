"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, AlertCircle, Loader2, ArrowRight, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { handleApiError } from "@/lib/utils/error-handler";

interface InviteAcceptanceViewProps {
  token: string;
  orgName: string;
  orgSlug: string;
  role: string;
  userEmail: string;
  initialAccepted?: boolean;
}

/** Accepts the invitation and reports progress until the workspace opens. */
export function InviteAcceptanceView({
  token,
  orgName,
  role,
  userEmail,
  initialAccepted = false,
}: InviteAcceptanceViewProps) {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(initialAccepted);

  const handleAccept = async () => {
    if (isLoading || isSuccess) return;
    setIsLoading(true);
    setError(null);

    try {
      const res = await fetch(`/api/invites/${encodeURIComponent(token)}/accept`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
      });

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        const message = await handleApiError("Failed to accept invitation", data ?? undefined);
        setError(message);
        setIsLoading(false);
        return;
      }

      setIsSuccess(true);
      const targetSlug = data.slug || "dashboard";
      router.push(`/dashboard/${targetSlug}`);
    } catch {
      const message = await handleApiError("Failed to accept invitation");
      setError(message);
      setIsLoading(false);
    }
  };

  const formattedRole = role.charAt(0).toUpperCase() + role.slice(1);

  return (
    <div className="space-y-6">
      {/* Role and Invitation Context */}
      <div className="rounded-xl border border-hairline bg-surface p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="font-mono text-xs text-text-muted">Assigned Role</div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-primary" />
              <span className="font-semibold text-text">{formattedRole}</span>
            </div>
          </div>
          <Badge
            variant={role === "owner" ? "default" : role === "maintainer" ? "secondary" : "outline"}
            className="capitalize px-3 py-1 font-mono text-xs"
          >
            {role}
          </Badge>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-4 text-caption text-text-muted">
          <span>Signed in as</span>
          <span className="min-w-0 truncate font-mono font-medium text-text" title={userEmail}>
            {userEmail}
          </span>
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertTitle>Acceptance Failed</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Primary Action Button */}
      <Button
        onClick={handleAccept}
        disabled={isLoading || isSuccess}
        className="min-h-(--target) w-full"
      >
        {isSuccess ? (
          <span role="status" className="flex items-center gap-2">
            <CheckCircle2 aria-hidden="true" className="size-4" />
            Joined! Redirecting…
          </span>
        ) : isLoading ? (
          <div className="flex min-w-0 items-center gap-2">
            <Loader2 className="size-4 motion-safe:animate-spin" />
            <span className="min-w-0 truncate">Joining {orgName}…</span>
          </div>
        ) : (
          <div className="flex items-center justify-center gap-2">
            <span>Accept Invitation</span>
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </div>
        )}
      </Button>
    </div>
  );
}
