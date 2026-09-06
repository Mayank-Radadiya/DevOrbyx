"use client";

import { useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { UserPlus, AlertCircle, Shield, AtSign, Mail } from "lucide-react";
import {
  inviteMemberSchema,
  type InviteMemberInput,
  type MemberWithUser,
} from "@/lib/validations/org";
import {
  createInviteSchema,
  getAssignableRoles,
  type CreateInviteInput,
  type PendingInvite,
} from "@/lib/validations/invite";
import type { OrgRole } from "@/lib/rbac";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toastManager } from "@/components/ui/toast";

const ROLE_LABELS: Record<OrgRole, string> = {
  owner: "Owner",
  maintainer: "Maintainer",
  contributor: "Contributor",
  viewer: "Viewer",
};

/**
 * Role dropdown for the email-invite form. Rendered standalone (exported) so
 * the privilege-escalation test can assert the owner option's presence/absence
 * without opening the portal-based dialog.
 */
export function InviteRoleSelect({
  value,
  onValueChange,
  currentUserRole,
  disabled = false,
}: {
  value: OrgRole;
  onValueChange: (role: string) => void;
  currentUserRole: OrgRole;
  disabled?: boolean;
}) {
  const assignableRoles = getAssignableRoles(currentUserRole);

  return (
    <Select value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectTrigger data-testid="invite-role-trigger">
        <SelectValue placeholder="Select a role" />
      </SelectTrigger>
      <SelectContent>
        {assignableRoles.map((role) => (
          <SelectItem key={role} value={role} data-testid={`invite-role-${role}`}>
            {ROLE_LABELS[role]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const AVAILABLE_ROLES: Array<{ role: OrgRole; label: string; description: string }> = [
  {
    role: "owner",
    label: "Owner",
    description: "Full administrative access to settings, billing, and member roles.",
  },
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

interface InviteFormShellProps {
  title: string;
  description: string;
  children: ReactNode;
}

/** Shared dialog chrome for both invite modes. */
function InviteFormShell({ title, description, children }: InviteFormShellProps) {
  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <UserPlus className="size-5 text-primary" />
          {title}
        </DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      {children}
    </>
  );
}

function ErrorBanner({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-destructive text-sm"
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0" />
      <p className="leading-tight">{message}</p>
    </div>
  );
}

/**
 * Adds an existing DevOrbit user by GitHub username/email via
 * POST /api/orgs/:orgId/members (members table).
 */
function DirectInviteForm({
  orgId,
  currentUserRole,
  onMemberAdded,
}: {
  orgId: string;
  currentUserRole: OrgRole;
  onMemberAdded?: (member: MemberWithUser) => void;
}) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<InviteMemberInput>({
    resolver: zodResolver(inviteMemberSchema),
    defaultValues: { github_username: "", role: "contributor" },
  });

  const selectedRole = watch("role");

  // Escalation defense: maintainers cannot grant owner role.
  const assignableRoles =
    currentUserRole === "owner"
      ? AVAILABLE_ROLES
      : AVAILABLE_ROLES.filter((r) => r.role !== "owner");

  const onSubmit = async (values: InviteMemberInput) => {
    setErrorMessage(null);
    try {
      const response = await fetch(`/api/orgs/${orgId}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const data = await response.json();
      if (!response.ok) {
        const message = data.error || "Failed to invite member. Please try again.";
        setErrorMessage(message);
        toastManager.add({ title: "Invitation failed", description: message, type: "error" });
        return;
      }
      toastManager.add({
        title: "Member added",
        description: `Successfully added ${data.user?.githubUsername || values.github_username} as a ${values.role}.`,
        type: "success",
      });
      onMemberAdded?.(data as MemberWithUser);
      reset();
    } catch {
      const msg = "Network error while connecting to the server. Please try again.";
      setErrorMessage(msg);
      toastManager.add({ title: "Network error", description: msg, type: "error" });
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <InviteFormShell
        title="Invite Team Member"
        description="Add a user to this organization workspace by their GitHub username or email."
      >
        {errorMessage && <ErrorBanner message={errorMessage} />}

        <div className="space-y-4 py-2">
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

          <div className="space-y-2">
            <Label className="flex items-center gap-1.5 font-medium text-sm">
              <Shield className="size-3.5 text-muted-foreground" />
              Assigned Role
            </Label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {assignableRoles.map((r) => (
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
      </InviteFormShell>
    </form>
  );
}

/**
 * Sends an invitation email via POST /api/orgs/:orgId/invites (pending invites
 * list).
 */
function EmailInviteForm({
  orgId,
  currentUserRole,
  onCreated,
}: {
  orgId: string;
  currentUserRole: OrgRole;
  onCreated?: (invite: PendingInvite) => void;
}) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateInviteInput>({
    resolver: zodResolver(createInviteSchema),
    defaultValues: { email: "", role: "viewer" },
  });

  const onSubmit = async (values: CreateInviteInput) => {
    setErrorMessage(null);
    try {
      const response = await fetch(`/api/orgs/${orgId}/invites`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const data = await response.json();
      if (!response.ok) {
        // Surface field-level errors (e.g. already a member) under the input.
        const emailError =
          data?.details?.fieldErrors?.email?.[0] ??
          ((response.status === 400 || response.status === 409) && typeof data?.error === "string"
            ? data.error
            : null);
        const message = emailError ?? data.error ?? "Failed to send invitation. Please try again.";
        if (emailError) {
          setError("email", { type: "server", message: emailError });
        } else {
          setErrorMessage(message);
        }
        toastManager.add({ title: "Invitation failed", description: message, type: "error" });
        return;
      }
      toastManager.add({
        title: "Invitation sent",
        description: `An invitation email was sent to ${data.email}.`,
        type: "success",
      });
      onCreated?.({
        id: data.id,
        email: data.email,
        role: data.role as OrgRole,
        expiresAt: data.expiresAt ?? data.expires_at,
        createdAt: data.createdAt,
        isExpired: false,
      });
      reset();
    } catch {
      const msg = "Network error while connecting to the server. Please try again.";
      setErrorMessage(msg);
      toastManager.add({ title: "Network error", description: msg, type: "error" });
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <InviteFormShell
        title="Invite Member"
        description="Send an email invitation to join this organization."
      >
        {errorMessage && <ErrorBanner message={errorMessage} />}

        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="invite-email" className="flex items-center gap-1.5 font-medium text-sm">
              <Mail className="size-3.5 text-muted-foreground" />
              Email Address
            </Label>
            <Input
              id="invite-email"
              type="email"
              placeholder="e.g. user@example.com"
              autoComplete="off"
              disabled={isSubmitting}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? "invite-email-error" : undefined}
              {...register("email")}
            />
            {errors.email && (
              <p id="invite-email-error" className="text-destructive text-xs font-medium">
                {errors.email.message}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label className="flex items-center gap-1.5 font-medium text-sm">
              <Shield className="size-3.5 text-muted-foreground" />
              Assigned Role
            </Label>
            <InviteRoleSelect
              value={watch("role")}
              currentUserRole={currentUserRole}
              disabled={isSubmitting}
              onValueChange={(v) => setValue("role", v as OrgRole, { shouldValidate: true })}
            />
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
      </InviteFormShell>
    </form>
  );
}

/**
 * Shared invite dialog.
 *
 * - mode="direct": add an existing DevOrbit user by GitHub username/email.
 * - mode="email": send an invitation email.
 */
export function InviteMemberDialog({
  orgId,
  currentUserRole,
  mode = "direct",
  onMemberAdded,
  onCreated,
  disabled = false,
}: {
  orgId: string;
  currentUserRole: OrgRole;
  mode?: "direct" | "email";
  onMemberAdded?: (member: MemberWithUser) => void;
  onCreated?: (invite: PendingInvite) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);

  if (currentUserRole !== "owner" && currentUserRole !== "maintainer") {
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
        {mode === "direct" ? (
          <DirectInviteForm
            orgId={orgId}
            currentUserRole={currentUserRole}
            onMemberAdded={onMemberAdded}
          />
        ) : (
          <EmailInviteForm orgId={orgId} currentUserRole={currentUserRole} onCreated={onCreated} />
        )}
      </DialogContent>
    </Dialog>
  );
}
