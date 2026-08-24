"use client";

import type React from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  DollarSign,
  HelpCircle,
  Info,
  Radio,
  ArrowUpRight,
  ShieldAlert,
  Wrench,
  GitPullRequest,
  Bell,
} from "lucide-react";
import type { NotificationItemData } from "@/hooks/use-notifications";
import { formatRelativeTime } from "@/lib/utils/time";
import { isSafeRedirectUrl } from "@/lib/utils/url";
import { cn } from "@/lib/utils";

export interface NotificationItemProps {
  notification: NotificationItemData;
  onRead?: (notification: NotificationItemData) => void;
  onClosePopover?: () => void;
}

interface NotificationTypeConfig {
  icon: React.ElementType;
  className: string;
  badgeLabel?: string;
}

function getNotificationTypeConfig(type: string): NotificationTypeConfig {
  const normalized = type.toLowerCase();

  switch (normalized) {
    case "guardrail_alert":
      return {
        icon: ShieldAlert,
        className: "text-destructive bg-destructive/10 border-destructive/20",
        badgeLabel: "Guardrail",
      };

    case "remediation_complete":
      return {
        icon: Wrench,
        className: "text-emerald-500 bg-emerald-500/10 border-emerald-500/20",
        badgeLabel: "Remediation",
      };

    case "pr_reviewed":
      return {
        icon: GitPullRequest,
        className: "text-indigo-400 bg-indigo-400/10 border-indigo-400/20",
        badgeLabel: "PR Review",
      };

    case "system":
      return {
        icon: Bell,
        className: "text-muted-foreground bg-muted/20 border-muted/40",
        badgeLabel: "System",
      };

    case "success":
    case "run_completed":
    case "indexing_completed":
      return {
        icon: CheckCircle2,
        className: "text-emerald-500 bg-emerald-500/10 border-emerald-500/20",
        badgeLabel: "Success",
      };

    case "warning":
    case "approval_requested":
    case "workflow_warning":
      return {
        icon: AlertTriangle,
        className: "text-amber-500 bg-amber-500/10 border-amber-500/20",
        badgeLabel: "Warning",
      };

    case "error":
    case "run_failed":
    case "workflow_failed":
      return {
        icon: AlertCircle,
        className: "text-destructive bg-destructive/10 border-destructive/20",
        badgeLabel: "Error",
      };

    case "budget_exceeded":
      return {
        icon: DollarSign,
        className: "text-rose-500 bg-rose-500/10 border-rose-500/20",
        badgeLabel: "Budget",
      };

    case "takeover":
      return {
        icon: Radio,
        className: "text-orange-500 bg-orange-500/10 border-orange-500/20",
        badgeLabel: "Takeover",
      };

    case "clarifying_question":
      return {
        icon: HelpCircle,
        className: "text-blue-500 bg-blue-500/10 border-blue-500/20",
        badgeLabel: "Question",
      };

    case "info":
    default:
      return {
        icon: Info,
        className: "text-blue-400 bg-blue-400/10 border-blue-400/20",
        badgeLabel: "Info",
      };
  }
}

export function NotificationItem({
  notification,
  onRead,
  onClosePopover,
}: NotificationItemProps): React.ReactElement {
  const router = useRouter();

  const { icon: Icon, className: iconClass } = getNotificationTypeConfig(notification.type);

  const isUnread = !(notification.isRead ?? notification.is_read ?? false);
  const actionUrl = notification.action_url ?? notification.link ?? notification.actionUrl ?? null;
  const messageText = notification.message ?? notification.body ?? "";
  const createdAt = notification.createdAt ?? notification.created_at;

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();

    // 1. Mark as read immediately (optimistic UI update)
    if (isUnread && onRead) {
      onRead(notification);
    }

    // 2. Open Redirect Protected Navigation
    if (actionUrl && typeof actionUrl === "string" && actionUrl.trim().length > 0) {
      const trimmedUrl = actionUrl.trim();
      if (isSafeRedirectUrl(trimmedUrl)) {
        onClosePopover?.();
        router.push(trimmedUrl);
      } else {
        console.warn(
          `[NotificationItem] Blocked navigation to potentially unsafe external URL: ${trimmedUrl}`
        );
      }
    }
  };

  const hasSafeLink = Boolean(
    actionUrl && typeof actionUrl === "string" && isSafeRedirectUrl(actionUrl.trim())
  );

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={handleClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          handleClick(e as unknown as React.MouseEvent);
        }
      }}
      data-testid={`notification-item-${notification.id}`}
      data-unread={isUnread}
      className={cn(
        "group relative flex w-full items-start gap-3 p-3.5 text-left transition-all outline-none rounded-lg cursor-pointer",
        "hover:bg-accent/60 focus-visible:bg-accent/80 focus-visible:ring-1 focus-visible:ring-ring",
        isUnread ? "bg-primary/5 hover:bg-primary/10" : "opacity-85 hover:opacity-100"
      )}
    >
      {/* Type Icon */}
      <div
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-lg border",
          iconClass
        )}
      >
        <Icon className="size-4" />
      </div>

      {/* Content */}
      <div className="flex flex-1 flex-col min-w-0 pr-1">
        <div className="flex items-center justify-between gap-1.5">
          <span
            className={cn(
              "text-xs leading-tight truncate",
              isUnread ? "font-bold text-foreground" : "font-medium text-foreground/80"
            )}
          >
            {notification.title}
          </span>
          <span className="shrink-0 text-[10px] text-muted-foreground whitespace-nowrap">
            {formatRelativeTime(createdAt)}
          </span>
        </div>

        {/* Message clamped to 2 lines to prevent layout breakage */}
        {messageText ? (
          <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground break-words">
            {messageText}
          </p>
        ) : null}

        {hasSafeLink && (
          <div className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-primary opacity-0 group-hover:opacity-100 transition-opacity">
            <span>View details</span>
            <ArrowUpRight className="size-3" />
          </div>
        )}
      </div>

      {/* Unread Indicator Dot */}
      {isUnread && (
        <span
          data-testid="unread-indicator"
          className="absolute top-4 right-3 size-2 rounded-full bg-primary ring-2 ring-background"
          aria-label="Unread notification"
        />
      )}
    </div>
  );
}
