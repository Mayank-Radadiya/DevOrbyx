"use client";

import { useEffect, useState, useTransition } from "react";
import { useTheme } from "next-themes";
import {
  Bell,
  Mail,
  GitPullRequest,
  Bot,
  Sun,
  Moon,
  Monitor,
  Palette,
  CheckCircle2,
  AlertCircle,
  Volume2,
  Sparkles,
  Loader2,
  Shield,
} from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { toastManager } from "@/components/ui/toast";
import {
  DEFAULT_USER_PREFERENCES,
  type Theme,
  type UserPreferences,
} from "@/lib/validations/user-preferences";
import { cn } from "@/lib/utils";

export interface NotificationPreferencesProps {
  initialPreferences?: Partial<UserPreferences>;
  className?: string;
  onPreferencesChange?: (prefs: UserPreferences) => void;
}

export function NotificationPreferences({
  initialPreferences,
  className,
  onPreferencesChange,
}: NotificationPreferencesProps) {
  const { setTheme } = useTheme();
  const [isPending, startTransition] = useTransition();
  const [isSaving, setIsSaving] = useState(false);
  const [mounted, setMounted] = useState(false);

  // Initialize preferences cleanly with default fallbacks
  const [preferences, setPreferences] = useState<UserPreferences>(() => ({
    theme: (initialPreferences?.theme as Theme) || DEFAULT_USER_PREFERENCES.theme,
    enableInAppNotifications:
      initialPreferences?.enableInAppNotifications ??
      DEFAULT_USER_PREFERENCES.enableInAppNotifications,
    enableEmailNotifications:
      initialPreferences?.enableEmailNotifications ??
      DEFAULT_USER_PREFERENCES.enableEmailNotifications,
    notifyOnAiPrReviews:
      initialPreferences?.notifyOnAiPrReviews ?? DEFAULT_USER_PREFERENCES.notifyOnAiPrReviews,
    notifyOnAiIssueTriage:
      initialPreferences?.notifyOnAiIssueTriage ?? DEFAULT_USER_PREFERENCES.notifyOnAiIssueTriage,
  }));

  // Fetch preferences on mount if initialPreferences was not fully provided
  useEffect(() => {
    setMounted(true);
    let isCancelled = false;

    async function loadPreferences() {
      try {
        const res = await fetch("/api/user/preferences");
        if (!res.ok) return;
        const data = await res.json();
        if (isCancelled) return;

        const serverPrefs = data.preferences || data;
        setPreferences((prev) => ({
          theme: (serverPrefs.theme as Theme) || prev.theme || "system",
          enableInAppNotifications:
            serverPrefs.enableInAppNotifications ??
            serverPrefs.enable_in_app_notifications ??
            prev.enableInAppNotifications,
          enableEmailNotifications:
            serverPrefs.enableEmailNotifications ??
            serverPrefs.enable_email_notifications ??
            prev.enableEmailNotifications,
          notifyOnAiPrReviews:
            serverPrefs.notifyOnAiPrReviews ??
            serverPrefs.notify_on_ai_pr_reviews ??
            prev.notifyOnAiPrReviews,
          notifyOnAiIssueTriage:
            serverPrefs.notifyOnAiIssueTriage ??
            serverPrefs.notify_on_ai_issue_triage ??
            prev.notifyOnAiIssueTriage,
        }));
      } catch {
        // Fallback gracefully to default preferences
      }
    }

    loadPreferences();
    return () => {
      isCancelled = true;
    };
  }, []);

  /**
   * Dispatches optimistic preference update to backend with automatic reversion on failure.
   */
  const updatePreference = async (
    key: keyof UserPreferences,
    newValue: UserPreferences[keyof UserPreferences]
  ) => {
    const previousPreferences = { ...preferences };
    const updatedPreferences: UserPreferences = {
      ...preferences,
      [key]: newValue,
    };

    // Optimistic UI state update
    setPreferences(updatedPreferences);
    onPreferencesChange?.(updatedPreferences);

    // If theme was changed, update next-themes immediately
    if (key === "theme" && typeof newValue === "string") {
      setTheme(newValue);
    }

    try {
      const res = await fetch("/api/user/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [key]: newValue }),
      });

      const responseData = await res.json();

      if (!res.ok) {
        // Rollback state on error
        setPreferences(previousPreferences);
        if (key === "theme" && typeof previousPreferences.theme === "string") {
          setTheme(previousPreferences.theme);
        }
        onPreferencesChange?.(previousPreferences);

        toastManager.add({
          title: "Update Failed",
          description:
            responseData.error || "Could not save preference. Reverting to previous state.",
          type: "error",
        });
        return;
      }

      toastManager.add({
        title: "Preference Saved",
        description: "Your settings have been updated.",
        type: "success",
      });
    } catch {
      // Revert on network exception
      setPreferences(previousPreferences);
      if (key === "theme" && typeof previousPreferences.theme === "string") {
        setTheme(previousPreferences.theme);
      }
      onPreferencesChange?.(previousPreferences);

      toastManager.add({
        title: "Network Error",
        description: "Failed to connect to the server. Preference change was reverted.",
        type: "error",
      });
    }
  };

  /**
   * Explicit full save action for the entire form.
   */
  const handleSaveAll = async () => {
    setIsSaving(true);
    try {
      const res = await fetch("/api/user/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(preferences),
      });

      const data = await res.json();

      if (!res.ok) {
        toastManager.add({
          title: "Save Failed",
          description: data.error || "Failed to save preferences.",
          type: "error",
        });
        return;
      }

      toastManager.add({
        title: "Preferences Saved",
        description: "All notification and appearance preferences have been successfully updated.",
        type: "success",
      });
    } catch {
      toastManager.add({
        title: "Network Error",
        description: "Failed to save preferences due to a network error.",
        type: "error",
      });
    } finally {
      setIsSaving(false);
    }
  };

  // Master toggle dependency check
  const areInAppSubTogglesDisabled = !preferences.enableInAppNotifications;

  return (
    <div className={cn("space-y-6", className)} data-testid="notification-preferences-container">
      {/* 1. Appearance & Theme Section */}
      <Card data-testid="appearance-card">
        <CardHeader className="pb-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Palette className="size-4.5" />
              </span>
              <div>
                <CardTitle className="text-lg font-semibold tracking-tight">
                  Appearance &amp; Theme
                </CardTitle>
                <CardDescription>
                  Customize your visual experience across light, dark, and system modes.
                </CardDescription>
              </div>
            </div>
            <Badge
              variant="outline"
              className="text-xs font-normal text-muted-foreground border-border/80"
            >
              Real-time Sync
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-border/60 bg-muted/20 p-4">
            <div className="space-y-1 max-w-md">
              <Label htmlFor="theme-select" className="text-sm font-medium text-foreground">
                Interface Theme
              </Label>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Select your preferred color theme. "System" will dynamically match your operating
                system settings.
              </p>
            </div>

            <div className="w-full sm:w-56 shrink-0">
              <Select
                value={mounted ? preferences.theme : "system"}
                onValueChange={(val) => {
                  startTransition(() => {
                    updatePreference("theme", val as Theme);
                  });
                }}
              >
                <SelectTrigger data-testid="theme-select-trigger" className="w-full">
                  <div className="flex items-center gap-2">
                    {preferences.theme === "light" && <Sun className="size-4 text-amber-500" />}
                    {preferences.theme === "dark" && <Moon className="size-4 text-blue-400" />}
                    {preferences.theme === "system" && (
                      <Monitor className="size-4 text-muted-foreground" />
                    )}
                    <SelectValue placeholder="Select Theme" />
                  </div>
                </SelectTrigger>
                <SelectContent className="w-full">
                  <SelectItem value="light">
                    <div className="flex items-center gap-2 py-0.5">
                      <Sun className="size-4 text-amber-500" />
                      <span>Light</span>
                    </div>
                  </SelectItem>
                  <SelectItem value="dark">
                    <div className="flex items-center gap-2 py-0.5">
                      <Moon className="size-4 text-blue-400" />
                      <span>Dark</span>
                    </div>
                  </SelectItem>
                  <SelectItem value="system">
                    <div className="flex items-center gap-2 py-0.5">
                      <Monitor className="size-4 text-muted-foreground" />
                      <span>System</span>
                    </div>
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. Notification Preferences Section */}
      <Card data-testid="notification-preferences-card">
        <CardHeader className="pb-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Bell className="size-4.5" />
              </span>
              <div>
                <CardTitle className="text-lg font-semibold tracking-tight">
                  Notification Channels &amp; Delivery
                </CardTitle>
                <CardDescription>
                  Configure alert channels to prevent notification fatigue from automated AI agent
                  workflows.
                </CardDescription>
              </div>
            </div>
            <div className="hidden sm:flex items-center gap-1.5 text-xs text-muted-foreground">
              <Shield className="size-3.5 text-primary" />
              <span>Fatigue Prevention</span>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          {/* Global Toggles Container */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground pb-1 border-b border-border/40">
              <Volume2 className="size-3.5" />
              <span>Global Channels</span>
            </div>

            {/* 1. Global: Enable In-App Notifications (Master Toggle) */}
            <div
              className={cn(
                "flex items-start sm:items-center justify-between gap-4 rounded-xl border p-4 transition-all duration-200",
                preferences.enableInAppNotifications
                  ? "border-border/80 bg-card shadow-xs"
                  : "border-border/50 bg-muted/20"
              )}
              data-testid="in-app-notifications-row"
            >
              <div className="space-y-1 flex-1 min-w-0 pr-2">
                <div className="flex items-center gap-2">
                  <Label
                    htmlFor="in-app-notifications-switch"
                    className="text-sm font-semibold text-foreground cursor-pointer"
                  >
                    Enable In-App Notifications
                  </Label>
                  <Badge variant="secondary" className="text-[10px] py-0 font-normal">
                    Master Toggle
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Receive live alerts, approval requests, and telemetry feeds in DevOrbit's
                  notification inbox.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0 pt-1 sm:pt-0">
                <span className="text-xs text-muted-foreground font-medium select-none">
                  {preferences.enableInAppNotifications ? "Enabled" : "Disabled"}
                </span>
                <Switch
                  id="in-app-notifications-switch"
                  data-testid="in-app-notifications-switch"
                  checked={preferences.enableInAppNotifications}
                  onCheckedChange={(checked) => {
                    updatePreference("enableInAppNotifications", checked);
                  }}
                  aria-label="Enable In-App Notifications"
                />
              </div>
            </div>

            {/* 2. Global: Enable Email Notifications */}
            <div
              className={cn(
                "flex items-start sm:items-center justify-between gap-4 rounded-xl border p-4 transition-all duration-200",
                preferences.enableEmailNotifications
                  ? "border-border/80 bg-card shadow-xs"
                  : "border-border/50 bg-muted/20"
              )}
              data-testid="email-notifications-row"
            >
              <div className="space-y-1 flex-1 min-w-0 pr-2">
                <div className="flex items-center gap-2">
                  <Label
                    htmlFor="email-notifications-switch"
                    className="text-sm font-semibold text-foreground cursor-pointer"
                  >
                    Enable Email Notifications
                  </Label>
                  <Badge
                    variant="outline"
                    className="text-[10px] py-0 font-normal text-muted-foreground border-border/80"
                  >
                    <Mail className="size-2.5 mr-1" />
                    Digest Alerts
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Receive email notifications for critical blockers, human takeover requests, and
                  budget alarms.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0 pt-1 sm:pt-0">
                <span className="text-xs text-muted-foreground font-medium select-none">
                  {preferences.enableEmailNotifications ? "Enabled" : "Disabled"}
                </span>
                <Switch
                  id="email-notifications-switch"
                  data-testid="email-notifications-switch"
                  checked={preferences.enableEmailNotifications}
                  onCheckedChange={(checked) => {
                    updatePreference("enableEmailNotifications", checked);
                  }}
                  aria-label="Enable Email Notifications"
                />
              </div>
            </div>
          </div>

          {/* Event-Specific Toggles (Dependent on Master Toggle) */}
          <div className="space-y-4 pt-2">
            <div className="flex items-center justify-between pb-1 border-b border-border/40">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Sparkles className="size-3.5 text-primary" />
                <span>Event-Specific AI Triggers</span>
              </div>
              {areInAppSubTogglesDisabled && (
                <span
                  className="text-[11px] text-amber-500 flex items-center gap-1 font-medium"
                  data-testid="dependent-disabled-notice"
                >
                  <AlertCircle className="size-3" />
                  <span>Requires In-App Notifications</span>
                </span>
              )}
            </div>

            <div
              className={cn(
                "space-y-3 transition-opacity duration-200 pl-2 sm:pl-4 border-l-2",
                areInAppSubTogglesDisabled
                  ? "opacity-50 pointer-events-none border-border/30"
                  : "border-primary/40"
              )}
              data-testid="dependent-toggles-wrapper"
            >
              {/* 3. Event-Specific: Notify on AI PR Reviews */}
              <div
                className={cn(
                  "flex items-start sm:items-center justify-between gap-4 rounded-xl border p-4 transition-all duration-200",
                  preferences.notifyOnAiPrReviews && !areInAppSubTogglesDisabled
                    ? "border-border/80 bg-card shadow-xs"
                    : "border-border/40 bg-muted/10"
                )}
                data-testid="ai-pr-reviews-row"
              >
                <div className="space-y-1 flex-1 min-w-0 pr-2">
                  <div className="flex items-center gap-2">
                    <Label
                      htmlFor="ai-pr-reviews-switch"
                      className={cn(
                        "text-sm font-semibold text-foreground",
                        areInAppSubTogglesDisabled
                          ? "cursor-not-allowed text-muted-foreground"
                          : "cursor-pointer"
                      )}
                    >
                      Notify on AI PR Reviews
                    </Label>
                    <Badge
                      variant="outline"
                      className="gap-1 text-[10px] py-0 font-normal border-border/80"
                    >
                      <GitPullRequest className="size-2.5 text-primary" />
                      <span>Code Reviews</span>
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Trigger in-app alert when the AI Project Brain finishes an automated pull
                    request review or comments on code.
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0 pt-1 sm:pt-0">
                  <span className="text-xs text-muted-foreground font-medium select-none">
                    {preferences.notifyOnAiPrReviews && !areInAppSubTogglesDisabled ? "On" : "Off"}
                  </span>
                  <Switch
                    id="ai-pr-reviews-switch"
                    data-testid="ai-pr-reviews-switch"
                    checked={preferences.notifyOnAiPrReviews}
                    disabled={areInAppSubTogglesDisabled}
                    onCheckedChange={(checked) => {
                      updatePreference("notifyOnAiPrReviews", checked);
                    }}
                    aria-label="Notify on AI PR Reviews"
                  />
                </div>
              </div>

              {/* 4. Event-Specific: Notify on AI Issue Triage */}
              <div
                className={cn(
                  "flex items-start sm:items-center justify-between gap-4 rounded-xl border p-4 transition-all duration-200",
                  preferences.notifyOnAiIssueTriage && !areInAppSubTogglesDisabled
                    ? "border-border/80 bg-card shadow-xs"
                    : "border-border/40 bg-muted/10"
                )}
                data-testid="ai-issue-triage-row"
              >
                <div className="space-y-1 flex-1 min-w-0 pr-2">
                  <div className="flex items-center gap-2">
                    <Label
                      htmlFor="ai-issue-triage-switch"
                      className={cn(
                        "text-sm font-semibold text-foreground",
                        areInAppSubTogglesDisabled
                          ? "cursor-not-allowed text-muted-foreground"
                          : "cursor-pointer"
                      )}
                    >
                      Notify on AI Issue Triage
                    </Label>
                    <Badge
                      variant="outline"
                      className="gap-1 text-[10px] py-0 font-normal border-border/80"
                    >
                      <Bot className="size-2.5 text-primary" />
                      <span>Issue Triage</span>
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Trigger in-app alert when new GitHub issues are parsed, classified, or
                    prioritized by the AI agent.
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0 pt-1 sm:pt-0">
                  <span className="text-xs text-muted-foreground font-medium select-none">
                    {preferences.notifyOnAiIssueTriage && !areInAppSubTogglesDisabled
                      ? "On"
                      : "Off"}
                  </span>
                  <Switch
                    id="ai-issue-triage-switch"
                    data-testid="ai-issue-triage-switch"
                    checked={preferences.notifyOnAiIssueTriage}
                    disabled={areInAppSubTogglesDisabled}
                    onCheckedChange={(checked) => {
                      updatePreference("notifyOnAiIssueTriage", checked);
                    }}
                    aria-label="Notify on AI Issue Triage"
                  />
                </div>
              </div>
            </div>
          </div>
        </CardContent>

        <CardFooter className="flex items-center justify-between border-t border-border/50 pt-4">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CheckCircle2 className="size-3.5 text-muted-foreground/80" />
            <span>Toggles save automatically with instant rollback protection.</span>
          </div>

          <Button
            type="button"
            size="sm"
            data-testid="save-preferences-button"
            onClick={handleSaveAll}
            disabled={isSaving || isPending}
            className="gap-2"
          >
            {isSaving ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <span>Save Preferences</span>
            )}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
