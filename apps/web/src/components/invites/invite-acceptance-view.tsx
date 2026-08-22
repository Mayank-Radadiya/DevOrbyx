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
}

export function InviteAcceptanceView({
  token,
  orgName,
  role,
  userEmail,
}: InviteAcceptanceViewProps) {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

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
      <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/80 p-5 dark:border-white/8 dark:bg-white/3">
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="font-mono text-xs text-zinc-500 dark:text-zinc-400">Assigned Role</div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-blue-500 dark:text-blue-400" />
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                {formattedRole}
              </span>
            </div>
          </div>
          <Badge
            variant={role === "owner" ? "default" : role === "maintainer" ? "secondary" : "outline"}
            className="capitalize px-3 py-1 font-mono text-xs"
          >
            {role}
          </Badge>
        </div>

        <div className="mt-4 pt-4 border-t border-zinc-200/60 dark:border-white/6 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
          <span>Signed in as</span>
          <span className="font-mono text-zinc-800 dark:text-zinc-200 font-medium">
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
        className="relative w-full h-12 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-medium text-sm shadow-md transition-all active:scale-[0.99] disabled:opacity-75 disabled:cursor-not-allowed"
      >
        {isLoading ? (
          <div className="flex items-center gap-2">
            <Loader2 className="size-4 animate-spin" />
            <span>Joining {orgName}…</span>
          </div>
        ) : isSuccess ? (
          <div className="flex items-center gap-2 text-white">
            <CheckCircle2 className="size-4 text-emerald-300" />
            <span>Joined! Redirecting…</span>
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
