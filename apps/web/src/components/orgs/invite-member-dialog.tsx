"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { UserPlus, AlertCircle, Shield, AtSign } from "lucide-react";
import {
  inviteMemberSchema,
  type InviteMemberInput,
  type OrgRole,
  type MemberWithUser,
} from "@/lib/validations/org";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toastManager } from "@/components/ui/toast";

interface InviteMemberDialogProps {
  orgId: string;
  currentUserRole: OrgRole;
  onMemberAdded?: (member: MemberWithUser) => void;
  disabled?: boolean;
}

export function InviteMemberDialog({
  orgId,
  currentUserRole,
  onMemberAdded,
  disabled = false,
}: InviteMemberDialogProps) {
  const [open, setOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const canInvite = currentUserRole === "owner" || currentUserRole === "maintainer";

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<InviteMemberInput>({
    resolver: zodResolver(inviteMemberSchema),
    defaultValues: {
      github_username: "",
      role: "contributor",
    },
  });

  const selectedRole = watch("role");

  // Escalation defense: maintainers cannot grant owner role
  const availableRoles: Array<{ role: OrgRole; label: string; description: string }> = [
    ...(currentUserRole === "owner"
      ? [
          {
            role: "owner" as const,
            label: "Owner",
            description: "Full administrative access to settings, billing, and member roles.",
          },
        ]
      : []),
    {
      role: "maintainer",
      label: "Maintainer",
      description: "Can manage repositories, invite members, and configure agents.",
    },
    {
      role: "contributor",
      label: "Contributor",
      description: "Can trigger workflows, view logs, and work with agent runs.",
    },
    {
      role: "viewer",
      label: "Viewer",
      description: "Read-only access to repositories and execution history.",
    },
  ];

  const onSubmit = async (values: InviteMemberInput) => {
    setErrorMessage(null);

    try {
      const response = await fetch(`/api/orgs/${orgId}/members`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(values),
      });

      const data = await response.json();

      if (!response.ok) {
        const message = data.error || "Failed to invite member. Please try again.";
        setErrorMessage(message);
        toastManager.add({
          title: "Invitation failed",
          description: message,
          type: "error",
        });
        return;
      }

      // Success
      toastManager.add({
        title: "Member added",
        description: `Successfully added ${data.user?.githubUsername || values.github_username} as a ${values.role}.`,
        type: "success",
      });

      if (onMemberAdded) {
        onMemberAdded(data as MemberWithUser);
      }

      reset();
      setOpen(false);
    } catch {
      const msg = "Network error while connecting to the server. Please try again.";
      setErrorMessage(msg);
      toastManager.add({
        title: "Network error",
        description: msg,
        type: "error",
      });
    }
  };

  if (!canInvite) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            size="sm"
            className="gap-2 font-medium"
            disabled={disabled}
            data-testid="invite-member-button"
          >
            <UserPlus className="size-4" />
            <span>Invite Member</span>
          </Button>
        }
      />
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus className="size-5 text-primary" />
              Invite Team Member
            </DialogTitle>
            <DialogDescription>
              Add a user to this organization workspace by their GitHub username or email.
            </DialogDescription>
          </DialogHeader>

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-destructive text-sm"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <p className="leading-tight">{errorMessage}</p>
            </div>
          )}

          <div className="space-y-4 py-2">
            {/* GitHub Username or Email */}
            <div className="space-y-2">
              <Label
                htmlFor="github_username"
                className="flex items-center gap-1.5 font-medium text-sm"
              >
                <AtSign className="size-3.5 text-muted-foreground" />
                GitHub Username or Email
              </Label>
              <Input
                id="github_username"
                placeholder="e.g. octocat or user@example.com"
                disabled={isSubmitting}
                aria-invalid={Boolean(errors.github_username)}
                aria-describedby={
                  errors.github_username ? "github-username-error" : "github-username-desc"
                }
                {...register("github_username")}
              />
              {errors.github_username ? (
                <p id="github-username-error" className="text-destructive text-xs font-medium">
                  {errors.github_username.message}
                </p>
              ) : (
                <p id="github-username-desc" className="text-muted-foreground text-xs">
                  The user must have signed in to DevOrbit with GitHub at least once.
                </p>
              )}
            </div>

            {/* Role Selection */}
            <div className="space-y-2">
              <Label
                htmlFor="member-role"
                className="flex items-center gap-1.5 font-medium text-sm"
              >
                <Shield className="size-3.5 text-muted-foreground" />
                Assigned Role
              </Label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {availableRoles.map((r) => (
                  <button
                    key={r.role}
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setValue("role", r.role, { shouldValidate: true })}
                    className={`flex flex-col items-start gap-1 rounded-lg border p-2.5 text-left transition-all outline-none ${
                      selectedRole === r.role
                        ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary"
                        : "border-border bg-card text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                    }`}
                  >
                    <span className="font-semibold text-sm capitalize">{r.label}</span>
                    <span className="line-clamp-2 text-[11px] leading-tight text-muted-foreground">
                      {r.description}
                    </span>
                  </button>
                ))}
              </div>
              {errors.role && (
                <p className="text-destructive text-xs font-medium">{errors.role.message}</p>
              )}
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <DialogClose render={<Button variant="outline" disabled={isSubmitting} />}>
              Cancel
            </DialogClose>
            <Button
              type="submit"
              loading={isSubmitting}
              disabled={isSubmitting}
              className="font-medium"
            >
              Send Invitation
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
