"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2, ShieldAlert, ShieldCheck, Shield, Eye, Crown, Search } from "lucide-react";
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
  AlertDialogPortal,
  AlertDialogBackdrop,
  AlertDialogViewport,
  AlertDialogPopup,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogClose,
} from "@/components/ui/alert-dialog";
import { toastManager } from "@/components/ui/toast";
import { InviteMemberDialog } from "./invite-member-dialog";

interface MembersTableProps {
  orgId: string;
  orgSlug: string;
  currentUserId: string;
  currentUserRole: OrgRole;
  initialMembers: MemberWithUser[];
}

export function MembersTable({
  orgId,
  orgSlug,
  currentUserId,
  currentUserRole,
  initialMembers,
}: MembersTableProps) {
  const router = useRouter();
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

  const getRoleBadge = (role: OrgRole) => {
    switch (role) {
      case "owner":
        return (
          <Badge
            variant="default"
            className="gap-1 font-medium bg-amber-500/15 text-amber-500 border-amber-500/30"
          >
            <Crown className="size-3" />
            <span>Owner</span>
          </Badge>
        );
      case "maintainer":
        return (
          <Badge
            variant="secondary"
            className="gap-1 font-medium bg-blue-500/15 text-blue-400 border-blue-500/30"
          >
            <ShieldCheck className="size-3" />
            <span>Maintainer</span>
          </Badge>
        );
      case "contributor":
        return (
          <Badge
            variant="outline"
            className="gap-1 font-medium bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
          >
            <Shield className="size-3" />
            <span>Contributor</span>
          </Badge>
        );
      case "viewer":
        return (
          <Badge variant="outline" className="gap-1 font-medium text-muted-foreground">
            <Eye className="size-3" />
            <span>Viewer</span>
          </Badge>
        );
    }
  };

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
    <div className="space-y-4">
      {/* Search & Invite Action Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full max-w-sm">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search members by username or email..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>

        {canManageMembers && (
          <div className="flex shrink-0 items-center gap-2">
            <InviteMemberDialog
              orgId={orgId}
              currentUserRole={currentUserRole}
              onMemberAdded={(newMember) => {
                setMembers((prev) => {
                  const exists = prev.some((m) => m.userId === newMember.userId);
                  if (exists) return prev;
                  return [newMember, ...prev];
                });
              }}
            />
          </div>
        )}
      </div>

      {/* Members Table */}
      <div className="rounded-xl border border-border bg-card shadow-xs overflow-hidden">
        <Table>
          <TableHeader className="bg-muted/40">
            <TableRow>
              <TableHead className="w-[40%]">User</TableHead>
              <TableHead className="w-[30%]">Role</TableHead>
              <TableHead className="w-[20%] hidden md:table-cell">Joined</TableHead>
              <TableHead className="w-[10%] text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredMembers.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="h-32 text-center text-muted-foreground">
                  No members found matching your search.
                </TableCell>
              </TableRow>
            ) : (
              filteredMembers.map((member) => {
                const isSelf = member.userId === currentUserId;
                const isSoleOwner = member.role === "owner" && ownerCount <= 1;
                const removeAllowed = canRemoveMember(member);
                const roleDisabled = isRoleSelectDisabled(member);

                return (
                  <TableRow key={member.id} className="hover:bg-muted/30 transition-colors">
                    {/* User Profile Column */}
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Avatar className="size-9 border border-border/80">
                          <AvatarImage
                            src={member.user?.avatarUrl || undefined}
                            alt={member.user?.githubUsername || "Avatar"}
                          />
                          <AvatarFallback className="bg-primary/10 text-primary font-semibold text-xs uppercase">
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
                            className={`h-8 rounded-lg border border-input bg-background px-2.5 py-1 text-xs font-medium text-foreground shadow-xs outline-none transition-all focus:border-ring focus:ring-1 focus:ring-ring ${
                              roleDisabled
                                ? "opacity-60 cursor-not-allowed bg-muted/40"
                                : "cursor-pointer hover:border-border"
                            }`}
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
                              className="text-[11px] text-muted-foreground/80 italic hidden lg:inline"
                              title="Sole owner cannot be demoted"
                            >
                              (Sole Owner)
                            </span>
                          )}
                          {isMaintainer && member.role === "owner" && (
                            <span
                              className="text-[11px] text-muted-foreground/80 italic hidden lg:inline"
                              title="Maintainers cannot modify organization owners"
                            >
                              (Owner)
                            </span>
                          )}
                        </div>
                      ) : (
                        getRoleBadge(member.role)
                      )}
                    </TableCell>

                    {/* Joined Date Column */}
                    <TableCell className="hidden md:table-cell text-xs text-muted-foreground">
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
                          onClick={() => setRemoveTarget(member)}
                          className="text-muted-foreground hover:text-destructive hover:bg-destructive/10 disabled:opacity-30"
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
              })
            )}
          </TableBody>
        </Table>
      </div>

      {/* Confirmation Alert Dialog for Removal */}
      {removeTarget && (
        <AlertDialog
          open={Boolean(removeTarget)}
          onOpenChange={(open) => !open && setRemoveTarget(null)}
        >
          <AlertDialogPortal>
            <AlertDialogBackdrop />
            <AlertDialogViewport>
              <AlertDialogPopup className="max-w-md">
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
                      <span className="block mt-2 font-medium text-amber-500">
                        You are removing yourself. You will immediately lose access and be
                        redirected to the dashboard.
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
                      <Button
                        variant="outline"
                        disabled={removingUserId === removeTarget.userId}
                        onClick={() => setRemoveTarget(null)}
                      />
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
              </AlertDialogPopup>
            </AlertDialogViewport>
          </AlertDialogPortal>
        </AlertDialog>
      )}
    </div>
  );
}
