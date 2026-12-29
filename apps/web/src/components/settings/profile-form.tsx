"use client";

import Link from "next/link";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { User, Mail, ShieldCheck, Lock, CheckCircle2, Loader2 } from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { toastManager } from "@/components/ui/toast";
import {
  updateUserProfileSchema,
  type UpdateUserProfileInput,
  type UserProfile,
} from "@/lib/validations/user-preferences";

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className || "size-3.5"}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
      />
    </svg>
  );
}

export interface ProfileFormProps {
  user?: Partial<UserProfile> & { githubUsername?: string };
  onUserUpdate?: (user: UserProfile) => void;
  className?: string;
}

export function ProfileForm({ user, onUserUpdate, className }: ProfileFormProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);

  const initialName = user?.name || user?.githubUsername || "";
  const initialEmail = user?.email || "";
  const avatarUrl = user?.avatarUrl || undefined;

  const {
    register,
    handleSubmit,
    formState: { errors, isDirty },
    reset,
  } = useForm<UpdateUserProfileInput>({
    resolver: zodResolver(updateUserProfileSchema),
    defaultValues: {
      name: initialName,
    },
  });

  const getInitials = (name?: string, email?: string): string => {
    if (name && name.trim().length > 0) {
      const parts = name.trim().split(/\s+/);
      if (parts.length >= 2) {
        return (parts[0][0] + parts[1][0]).toUpperCase();
      }
      return name.slice(0, 2).toUpperCase();
    }
    if (email && email.trim().length > 0) {
      return email.slice(0, 2).toUpperCase();
    }
    return "DEV";
  };

  const onSubmit = async (data: UpdateUserProfileInput) => {
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: data.name }),
      });

      const responseData = await res.json();

      if (!res.ok) {
        toastManager.add({
          title: "Update Failed",
          description: responseData.error || "Could not update your display name.",
          type: "error",
        });
        return;
      }

      toastManager.add({
        title: "Profile Updated",
        description: "Your display name has been saved successfully.",
        type: "success",
      });

      reset({ name: data.name });

      if (onUserUpdate && responseData.user) {
        onUserUpdate(responseData.user);
      }
    } catch {
      toastManager.add({
        title: "Network Error",
        description: "Failed to connect to the server. Please try again.",
        type: "error",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card className={className} data-testid="profile-form-card">
      <CardHeader className="pb-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-lg bg-tint-accent text-primary">
              <User className="size-4.5" />
            </span>
            <div>
              <CardTitle className="text-lg font-semibold tracking-tight">
                Personal Information
              </CardTitle>
              <CardDescription>
                Manage your developer identity, avatar representation, and display credentials.
              </CardDescription>
            </div>
          </div>
          <Badge
            variant="outline"
            className="hidden sm:inline-flex items-center gap-1.5 border-hairline bg-surface font-normal text-xs text-muted-foreground"
          >
            <GitHubIcon className="size-3 text-foreground" />
            <span>GitHub Connected</span>
          </Badge>
        </div>
      </CardHeader>

      <form onSubmit={handleSubmit(onSubmit)}>
        <CardContent className="space-y-6">
          {/* Avatar Section */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 rounded-xl border border-hairline bg-surface p-4">
            <Avatar className="size-16 shrink-0 ring-2 ring-primary/20">
              {avatarUrl ? (
                <AvatarImage src={avatarUrl} alt={initialName || "User Avatar"} />
              ) : null}
              <AvatarFallback className="bg-tint-accent font-semibold text-primary text-base">
                {getInitials(initialName, initialEmail)}
              </AvatarFallback>
            </Avatar>

            <div className="flex-1 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-sm text-foreground">
                  {initialName || "Developer"}
                </span>
                {user?.githubUsername && (
                  <span className="text-xs text-muted-foreground font-mono">
                    @{user.githubUsername}
                  </span>
                )}
                <Badge variant="secondary" className="gap-1 text-[11px] font-normal py-0">
                  <ShieldCheck className="size-3 text-success" />
                  <span>Verified Identity</span>
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Your profile picture is automatically synchronized from your connected GitHub
                account.
              </p>
            </div>
          </div>

          {/* Form Inputs Grid */}
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            {/* Display Name Input (Editable) */}
            <div className="space-y-2">
              <Label htmlFor="display-name" className="text-xs font-medium text-foreground">
                Display Name
              </Label>
              <div className="relative">
                <Input
                  id="display-name"
                  data-testid="display-name-input"
                  placeholder="e.g. Alex Chen"
                  aria-invalid={Boolean(errors.name)}
                  {...register("name")}
                  className="pl-2.5"
                />
              </div>
              {errors.name ? (
                <p
                  className="text-xs font-medium text-destructive mt-1"
                  data-testid="display-name-error"
                >
                  {errors.name.message}
                </p>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  This name will appear on automated PR reviews and agent activity feeds.
                </p>
              )}
            </div>

            {/* Email Address (Read-only) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="email-address" className="text-xs font-medium text-foreground">
                  Email Address
                </Label>
                <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                  <Lock className="size-3" />
                  <span>Read-only</span>
                </span>
              </div>
              <div className="relative">
                <Input
                  id="email-address"
                  data-testid="email-input"
                  type="email"
                  value={initialEmail}
                  readOnly
                  disabled
                  nativeInput
                  className="bg-surface text-muted-foreground font-mono text-xs cursor-not-allowed opacity-90"
                />
              </div>
              <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                <Mail className="size-3 shrink-0" />
                <span>Managed by your external GitHub OAuth provider.</span>
              </p>
            </div>
          </div>
        </CardContent>

        <CardFooter className="flex items-center justify-between border-t border-hairline pt-4">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CheckCircle2 className="size-3.5 text-muted-foreground/80" />
            <span>Profile changes persist across all organizations.</span>
          </div>

          <Button
            type="submit"
            size="sm"
            data-testid="save-profile-button"
            disabled={isSubmitting || !isDirty}
            className="gap-2"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="size-3.5 motion-safe:animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <span>Save Changes</span>
            )}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

const personalSettings = [
  { id: "profile", label: "Profile & Preferences" },
  { id: "tokens", label: "Personal Access Tokens" },
  { id: "privacy", label: "Data & Privacy" },
] as const;

/** Links the account-level settings pages and identifies the current destination. */
export function PersonalSettingsNav({
  active,
}: {
  active: (typeof personalSettings)[number]["id"];
}) {
  return (
    <nav aria-label="Personal Settings" className="space-y-2">
      <Link
        href="/settings/profile"
        data-testid="breadcrumb-personal-settings"
        className="inline-flex min-h-(--target) items-center rounded-md px-2 text-caption font-medium text-text-muted hover:bg-surface-hover hover:text-text"
      >
        Personal Settings
      </Link>
      {active === "tokens" && (
        <p className="text-caption text-text-muted">Global DevOrbyx Core account</p>
      )}
      <ul className="flex flex-wrap gap-x-4 border-b border-hairline">
        {personalSettings.map(({ id, label }) => (
          <li key={id}>
            <Link
              href={`/settings/${id}`}
              data-testid={`tab-${id}-settings`}
              aria-current={active === id ? "page" : undefined}
              className="flex min-h-(--target) items-center border-b-2 border-transparent px-2 text-caption font-medium text-text-muted hover:text-text aria-[current=page]:border-primary aria-[current=page]:text-primary forced-colors:aria-[current=page]:border-[Highlight]"
            >
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
