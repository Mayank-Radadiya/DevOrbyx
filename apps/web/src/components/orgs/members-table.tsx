"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2, ShieldAlert, Search } from "lucide-react";
import type { MemberWithUser, OrgRole } from "@/lib/validations/org";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogPopup,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogClose,
} from "@/components/ui/alert-dialog";
import { toastManager } from "@/components/ui/toast";
import { EmptyState } from "@/components/ui/empty-state";
import { RoleBadge } from "@/components/team/role-badge";
import { InviteMemberDialog } from "./invite-member-dialog";

interface MembersTableProps {
  orgId: string;
  orgSlug: string;
  currentUserId: string;
  currentUserRole: OrgRole;
  initialMembers: MemberWithUser[];
  showInvite?: boolean;
}

/** Displays the active roster and its member-management controls. */
export function MembersTable({
  orgId,
  orgSlug,
  currentUserId,
  currentUserRole,
  initialMembers,
  showInvite = true,
}: MembersTableProps) {
  const router = useRouter();
  const searchRef = useRef<HTMLInputElement>(null);
  const removeTriggerRef = useRef<HTMLButtonElement>(null);
  const [members, setMembers] = useState<MemberWithUser[]>(initialMembers);
  const [searchQuery, setSearchQuery] = useState("");
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [removingUserId, setRemovingUserId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<MemberWithUser | null>(null);

  const isOwner = currentUserRole === "owner";
  const isMaintainer = currentUserRole === "maintainer";
  const canManageMembers = isOwner || isMaintainer;

  // Calculate the total number of owners currently in the organization
  const ownerCount = members.filter((m) => m.role === "owner").length;

  const filteredMembers = members.filter((m) => {
    if (!searchQuery.trim()) return true;
    const query = searchQuery.toLowerCase();
    const username = m.user?.githubUsername?.toLowerCase() || "";
    const email = m.user?.email?.toLowerCase() || "";
    return username.includes(query) || email.includes(query);
  });

  const handleRoleChange = async (targetMember: MemberWithUser, newRole: OrgRole) => {
    if (targetMember.role === newRole) return;

    // Last owner defense in UI
    if (targetMember.role === "owner" && newRole !== "owner" && ownerCount <= 1) {
      toastManager.add({
        title: "Action Blocked",
        description: "Cannot demote the last remaining owner of the organization.",
        type: "error",
      });
      return;
    }

    // Maintainer escalation/owner defense in UI
    if (isMaintainer && newRole === "owner") {
      toastManager.add({
        title: "Action Blocked",
        description: "Maintainers cannot assign the owner role.",
        type: "error",
      });
      return;
    }
    if (isMaintainer && targetMember.role === "owner") {
      toastManager.add({
        title: "Action Blocked",
        description: "Maintainers cannot modify organization owners.",
        type: "error",
      });
      return;
    }

    // Optimistic UI updates with rollback state
    const previousMembers = members;
    setMembers((prev) =>
      prev.map((m) => (m.userId === targetMember.userId ? { ...m, role: newRole } : m))
    );
    setUpdatingUserId(targetMember.userId);

    try {
      const response = await fetch(`/api/orgs/${orgId}/members/${targetMember.userId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ role: newRole }),
      });

      const data = await response.json();

      if (!response.ok) {
        // Revert optimistic update on failure
        setMembers(previousMembers);
        toastManager.add({
          title: "Role update failed",
          description: data.error || "Could not update member role.",
          type: "error",
        });
        return;
      }

      toastManager.add({
        title: "Role updated",
        description: `Changed ${targetMember.user?.githubUsername || "member"}'s role to ${newRole}.`,
        type: "success",
      });

      // Self-demotion handling: if user demoted themselves, reload or redirect if lost permissions
      if (targetMember.userId === currentUserId) {
        if (newRole !== "owner" && newRole !== "maintainer") {
          toastManager.add({
            title: "Access updated",
            description: "You have changed your own role and will be redirected to the dashboard.",
            type: "info",
          });
          router.push(`/dashboard/${orgSlug}`);
          router.refresh();
        }
      }
    } catch {
      // Revert optimistic update on network error
      setMembers(previousMembers);
      toastManager.add({
        title: "Network error",
        description: "Failed to update member role due to a network issue.",
        type: "error",
      });
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleRemoveMember = async () => {
    if (!removeTarget) return;

    // Last owner defense
    if (removeTarget.role === "owner" && ownerCount <= 1) {
      toastManager.add({
        title: "Action Blocked",
        description: "Cannot remove the last owner of the organization.",
        type: "error",
      });
      setRemoveTarget(null);
      return;
    }

    try {
      setRemovingUserId(removeTarget.userId);

      const response = await fetch(`/api/orgs/${orgId}/members/${removeTarget.userId}`, {
        method: "DELETE",
      });

      const data = await response.json();

      if (!response.ok) {
        toastManager.add({
          title: "Removal failed",
          description: data.error || "Could not remove member.",
          type: "error",
        });
        return;
      }

      // Success
      toastManager.add({
        title: "Member removed",
        description: `Removed ${removeTarget.user?.githubUsername || "member"} from organization.`,
        type: "success",
      });

      // Self-removal handling: redirect user back to main dashboard
      if (removeTarget.userId === currentUserId) {
        router.push("/dashboard");
        router.refresh();
        return;
      }

      // Remove from list
      setMembers((prev) => prev.filter((m) => m.userId !== removeTarget.userId));
      setRemoveTarget(null);
    } catch {
      toastManager.add({
        title: "Network error",
        description: "Failed to remove member due to a network issue.",
        type: "error",
      });
    } finally {
      setRemovingUserId(null);
    }
  };

  const canRemoveMember = (target: MemberWithUser): boolean => {
    // Cannot remove last owner
    if (target.role === "owner" && ownerCount <= 1) {
      return false;
    }

    if (isOwner) {
      return true;
    }

    if (isMaintainer) {
      // Maintainers cannot remove owners
      if (target.role === "owner") return false;
      // Maintainers cannot remove other maintainers (except themselves)
      if (target.role === "maintainer" && target.userId !== currentUserId) return false;
      return true;
    }

    return false;
  };

  const isRoleSelectDisabled = (target: MemberWithUser): boolean => {
    if (!canManageMembers) return true;
    if (updatingUserId === target.userId) return true;
    if (isMaintainer && target.role === "owner") return true;
    // Sole owner cannot be demoted
    if (target.role === "owner" && ownerCount <= 1) return true;
    return false;
  };

  return (
    <div className="min-w-0 space-y-4">
      {/* Search & Invite Action Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full max-w-sm">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            ref={searchRef}
            aria-label="Search members by username or email"
            placeholder="Search members…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>

        {showInvite && canManageMembers && (
          <div className="flex shrink-0 items-center gap-2">
            <InviteMemberDialog orgId={orgId} currentUserRole={currentUserRole} />
          </div>
        )}
      </div>

      {filteredMembers.length === 0 ? (
        <EmptyState
          heading="h3"
          title={members.length ? "No matching members" : "No active members"}
          description={
            members.length
              ? "Try another username or email address."
              : "Members appear here after they join the workspace."
          }
          className="rounded-[var(--radius-panel)] border border-border bg-surface"
        />
      ) : (
        <div className="rounded-[var(--radius-panel)] border border-border bg-background">
          <Table
            aria-label="Active members"
            className="min-w-[36rem]"
            render={
              <div
                role="region"
                aria-label="Member roster"
                tabIndex={0}
                className="rounded-[var(--radius-panel)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              />
            }
          >
            <TableHeader className="bg-surface">
              <TableRow>
                <TableHead className="w-[40%]">User</TableHead>
                <TableHead className="w-[30%]">Role</TableHead>
                <TableHead className="w-[20%]">Joined</TableHead>
                <TableHead className="w-[10%] text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredMembers.map((member) => {
                const isSelf = member.userId === currentUserId;
                const isSoleOwner = member.role === "owner" && ownerCount <= 1;
                const removeAllowed = canRemoveMember(member);
                const roleDisabled = isRoleSelectDisabled(member);

                return (
                  <TableRow key={member.id}>
                    {/* User Profile Column */}
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Avatar className="size-9 border border-border">
                          <AvatarImage
                            src={member.user?.avatarUrl || undefined}
                            alt={member.user?.githubUsername || "Avatar"}
                          />
                          <AvatarFallback className="bg-surface text-foreground font-semibold text-xs uppercase">
                            {member.user?.githubUsername?.slice(0, 2) || "U"}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex flex-col min-w-0">
                          <div className="flex items-center gap-1.5 font-medium text-foreground text-sm truncate">
                            <span>{member.user?.githubUsername || "Unknown User"}</span>
                            {isSelf && (
                              <Badge
                                variant="outline"
                                className="text-[10px] py-0 px-1 font-normal text-muted-foreground"
                              >
                                You
                              </Badge>
                            )}
                          </div>
                          {member.user?.email && (
                            <span className="text-muted-foreground text-xs truncate max-w-50 sm:max-w-70">
                              {member.user.email}
                            </span>
                          )}
                        </div>
                      </div>
                    </TableCell>

                    {/* Role Column */}
                    <TableCell>
                      {canManageMembers ? (
                        <div className="flex items-center gap-2">
                          <select
                            data-testid={`role-select-${member.userId}`}
                            value={member.role}
                            disabled={roleDisabled}
                            onChange={(e) => handleRoleChange(member, e.target.value as OrgRole)}
                            aria-label={`Change role for ${member.user?.githubUsername || "member"}`}
                            className="h-8 cursor-pointer rounded-[var(--radius-control)] border border-input bg-background px-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:bg-surface disabled:text-muted-foreground"
                          >
                            {isOwner && <option value="owner">Owner</option>}
                            {isMaintainer && member.role === "owner" && (
                              <option value="owner">Owner</option>
                            )}
                            <option value="maintainer">Maintainer</option>
                            <option value="contributor">Contributor</option>
                            <option value="viewer">Viewer</option>
                          </select>

                          {isSoleOwner && isOwner && (
                            <span
                              className="text-[11px] text-muted-foreground italic hidden lg:inline"
                              title="Sole owner cannot be demoted"
                            >
                              (Sole Owner)
                            </span>
                          )}
                          {isMaintainer && member.role === "owner" && (
                            <span
                              className="text-[11px] text-muted-foreground italic hidden lg:inline"
                              title="Maintainers cannot modify organization owners"
                            >
                              (Owner)
                            </span>
                          )}
                        </div>
                      ) : (
                        <RoleBadge role={member.role} />
                      )}
                    </TableCell>

                    {/* Joined Date Column */}
                    <TableCell className="text-xs tabular-nums text-muted-foreground">
                      {member.createdAt
                        ? new Date(member.createdAt).toLocaleDateString(undefined, {
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                          })
                        : "—"}
                    </TableCell>

                    {/* Actions Column */}
                    <TableCell className="text-right">
                      {canManageMembers ? (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          data-testid={`remove-member-${member.userId}`}
                          disabled={!removeAllowed || removingUserId === member.userId}
                          onClick={(event) => {
                            removeTriggerRef.current = event.currentTarget;
                            setRemoveTarget(member);
                          }}
                          className="text-muted-foreground hover:text-danger hover:bg-surface"
                          title={
                            isSoleOwner
                              ? "Cannot remove the sole owner"
                              : isMaintainer && member.role === "owner"
                                ? "Maintainers cannot remove organization owners"
                                : !removeAllowed
                                  ? "Insufficient permissions to remove this user"
                                  : "Remove member"
                          }
                          aria-label={`Remove ${member.user?.githubUsername || "member"}`}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      ) : (
                        <span className="text-muted-foreground text-xs">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Confirmation Alert Dialog for Removal */}
      <AlertDialog
        open={Boolean(removeTarget)}
        onOpenChange={(open) => !open && setRemoveTarget(null)}
      >
        <AlertDialogPopup
          className="max-w-md overflow-y-auto motion-reduce:transition-none"
          finalFocus={() =>
            removeTriggerRef.current?.isConnected ? removeTriggerRef.current : searchRef.current
          }
        >
          {removeTarget && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle className="flex items-center gap-2 text-destructive">
                  <ShieldAlert className="size-5" />
                  Remove Member
                </AlertDialogTitle>
                <AlertDialogDescription>
                  Are you sure you want to remove{" "}
                  <strong className="text-foreground">
                    @{removeTarget.user?.githubUsername || "this user"}
                  </strong>{" "}
                  from the organization?
                  {removeTarget.userId === currentUserId ? (
                    <span className="block mt-2 font-medium text-warning">
                      You are removing yourself. You will immediately lose access and be redirected
                      to the dashboard.
                    </span>
                  ) : (
                    <span className="block mt-1">
                      They will immediately lose access to all repositories, agent workflows, and
                      workspace settings.
                    </span>
                  )}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="gap-2 sm:gap-0">
                <AlertDialogClose
                  render={
                    <Button variant="outline" disabled={removingUserId === removeTarget.userId} />
                  }
                >
                  Cancel
                </AlertDialogClose>
                <Button
                  variant="destructive"
                  loading={removingUserId === removeTarget.userId}
                  disabled={removingUserId === removeTarget.userId}
                  onClick={handleRemoveMember}
                  className="font-medium"
                  data-testid="confirm-remove-button"
                >
                  Remove Member
                </Button>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogPopup>
      </AlertDialog>
    </div>
  );
}
