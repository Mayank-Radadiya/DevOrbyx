"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { UserPlus, AlertCircle, Shield, Mail } from "lucide-react";
import {
  createInviteSchema,
  getAssignableRoles,
  type CreateInviteInput,
  type OrgRole,
  type PendingInvite,
} from "@/lib/validations/invite";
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
 * Role dropdown for the invite form. Rendered standalone (exported) so the
 * privilege-escalation test can assert the owner option's presence/absence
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

interface InviteMemberDialogProps {
  orgId: string;
  currentUserRole: OrgRole;
  onCreated?: (invite: PendingInvite) => void;
}

export function InviteMemberDialog({ orgId, currentUserRole, onCreated }: InviteMemberDialogProps) {
  const [open, setOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const canManage = currentUserRole === "owner" || currentUserRole === "maintainer";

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
    defaultValues: {
      email: "",
      role: "viewer",
    },
  });

  if (!canManage) {
    return null;
  }

  const onSubmit = async (values: CreateInviteInput) => {
    setErrorMessage(null);

    try {
      const response = await fetch(`/api/orgs/${orgId}/invites`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(values),
      });

      const data = await response.json();

      if (!response.ok) {
        // Surface field-level errors (e.g. already a member) under the input.
        const emailError =
          data?.details?.fieldErrors?.email?.[0] ??
          (response.status === 400 && typeof data?.error === "string" ? data.error : null);

        const message = emailError ?? data.error ?? "Failed to send invitation. Please try again.";

        if (emailError) {
          setError("email", { type: "server", message: emailError });
        } else {
          setErrorMessage(message);
        }

        toastManager.add({
          title: "Invitation failed",
          description: message,
          type: "error",
        });
        return;
      }

      toastManager.add({
        title: "Invitation sent",
        description: `An invitation email was sent to ${data.email}.`,
        type: "success",
      });

      if (onCreated) {
        onCreated({
          id: data.id,
          email: data.email,
          role: data.role as OrgRole,
          expiresAt: data.expiresAt ?? data.expires_at,
          createdAt: data.createdAt,
          isExpired: false,
        });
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

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button size="sm" className="gap-2 font-medium" data-testid="invite-member-button">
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
              Invite Member
            </DialogTitle>
            <DialogDescription>
              Send an email invitation to join this organization.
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
            <div className="space-y-2">
              <Label
                htmlFor="invite-email"
                className="flex items-center gap-1.5 font-medium text-sm"
              >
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
              <Label
                htmlFor="invite-role"
                className="flex items-center gap-1.5 font-medium text-sm"
              >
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
        </form>
      </DialogContent>
    </Dialog>
  );
}
