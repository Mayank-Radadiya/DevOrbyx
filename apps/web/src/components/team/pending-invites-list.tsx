"use client";

import { useState } from "react";
import { Clock, RotateCcw } from "lucide-react";
import { type OrgRole, type PendingInvite } from "@/lib/validations/invite";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { formatSettingsTimestamp } from "@/components/settings/settings-timestamp";
import { formatExpiry } from "@/lib/date-utils";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toastManager } from "@/components/ui/toast";
import { RoleBadge } from "@/components/team/role-badge";
import { InviteMemberDialog } from "@/components/orgs/invite-member-dialog";

interface PendingInvitesListProps {
  orgId: string;
  currentUserRole: OrgRole;
  initialInvites: PendingInvite[];
  initialExpiryLabels?: Record<string, string | null>;
}

function toPendingInvite(data: Record<string, unknown>): PendingInvite {
  const expiresAt = new Date((data.expiresAt ?? data.expires_at) as string);
  return {
    id: data.id as string,
    email: data.email as string,
    role: data.role as OrgRole,
    expiresAt,
    createdAt: data.createdAt as string | undefined,
    isExpired: isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now(),
  };
}

function upsertInvite(current: PendingInvite[], invite: PendingInvite): PendingInvite[] {
  const email = invite.email.trim().toLowerCase();
  return [...current.filter((item) => item.email.trim().toLowerCase() !== email), invite];
}

/** Shows pending invitations and updates the list after invite, resend, or revoke. */
export function PendingInvitesList({
  orgId,
  currentUserRole,
  initialInvites,
  initialExpiryLabels,
}: PendingInvitesListProps) {
  const hydrated = useHydrated();
  const [invites, setInvites] = useState<PendingInvite[]>(initialInvites);
  const [busyId, setBusyId] = useState<string | null>(null);

  const canManage = currentUserRole === "owner" || currentUserRole === "maintainer";

  const handleRevoke = async (invite: PendingInvite) => {
    const inviteId = invite.id;
    setBusyId(inviteId);
    // Optimistic removal; restored on failure.
    setInvites((current) => current.filter((i) => i.id !== inviteId));

    try {
      const response = await fetch(`/api/orgs/${orgId}/invites/${inviteId}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || "Failed to revoke invitation.");
      }
      toastManager.add({
        title: "Invitation revoked",
        description: "The pending invitation was revoked.",
        type: "success",
      });
    } catch (error) {
      const email = invite.email.trim().toLowerCase();
      setInvites((current) =>
        current.some((item) => item.email.trim().toLowerCase() === email)
          ? current
          : [...current, invite]
      );
      toastManager.add({
        title: "Failed to revoke",
        description: error instanceof Error ? error.message : "Network error. Please try again.",
        type: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleResend = async (invite: PendingInvite) => {
    setBusyId(invite.id);

    try {
      const response = await fetch(`/api/orgs/${orgId}/invites`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: invite.email, role: invite.role }),
      });
      const data = await response.json();
      if (response.status !== 201) {
        throw new Error(data?.error || "Failed to resend invitation.");
      }

      const refreshed = toPendingInvite(data);
      setInvites((current) => upsertInvite(current, refreshed));
      toastManager.add({
        title: "Invitation resent",
        description: `A fresh invitation email was sent to ${invite.email}.`,
        type: "success",
      });
    } catch (error) {
      toastManager.add({
        title: "Failed to resend",
        description: error instanceof Error ? error.message : "Network error. Please try again.",
        type: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="min-w-0 space-y-4">
      {canManage && (
        <div className="flex items-center justify-end">
          <InviteMemberDialog
            orgId={orgId}
            currentUserRole={currentUserRole}
            onCreated={(invite) => setInvites((current) => upsertInvite(current, invite))}
          />
        </div>
      )}

      {invites.length === 0 ? (
        <EmptyState
          heading="h3"
          title="No pending invitations."
          description="Email invitations appear here until they are accepted or revoked."
          data-testid="no-pending-invites"
          className="rounded-[var(--radius-panel)] border border-hairline bg-surface"
        />
      ) : (
        <div className="rounded-[var(--radius-panel)] border border-hairline bg-background">
          <Table
            aria-label="Pending invitations"
            className="min-w-[34rem]"
            render={
              <div
                role="region"
                aria-label="Invitation list"
                tabIndex={0}
                className="rounded-[var(--radius-panel)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              />
            }
          >
            <TableHeader className="bg-surface">
              <TableRow>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Expires</TableHead>
                {canManage && <TableHead className="text-right">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {invites.map((invite) => {
                const expiryLabel = invite.isExpired
                  ? null
                  : !hydrated && initialExpiryLabels && invite.id in initialExpiryLabels
                    ? initialExpiryLabels[invite.id]
                    : formatExpiry(invite.expiresAt);
                const expired = expiryLabel === null;

                return (
                  <TableRow
                    key={invite.id}
                    data-testid="pending-invite-row"
                    data-invite-email={invite.email}
                  >
                    <TableCell className="max-w-64 whitespace-normal wrap-anywhere font-medium">
                      {invite.email}
                    </TableCell>
                    <TableCell>
                      <RoleBadge role={invite.role} />
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {expired ? (
                        <Badge variant="warning" size="sm" data-testid="expired-badge">
                          Expired
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground inline-flex items-center gap-1.5 text-sm tabular-nums">
                          <Clock aria-hidden="true" className="size-3.5" />
                          {expiryLabel}
                        </span>
                      )}
                      <span className="block text-meta text-text-muted">
                        {formatSettingsTimestamp(invite.expiresAt)}
                      </span>
                    </TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          {expired && (
                            <Button
                              variant="outline"
                              size="sm"
                              loading={busyId === invite.id}
                              disabled={busyId !== null}
                              onClick={() => void handleResend(invite)}
                              data-testid={`resend-button-${invite.email}`}
                            >
                              <RotateCcw className="size-3.5" />
                              Resend
                            </Button>
                          )}
                          <Button
                            variant="destructive-outline"
                            size="sm"
                            loading={busyId === invite.id}
                            disabled={busyId !== null}
                            onClick={() => void handleRevoke(invite)}
                            data-testid={`revoke-button-${invite.email}`}
                          >
                            Revoke
                          </Button>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
