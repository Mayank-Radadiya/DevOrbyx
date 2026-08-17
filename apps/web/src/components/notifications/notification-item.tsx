"use client";

import type React from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  XCircle,
  DollarSign,
  HelpCircle,
  Radio,
  Bell,
  ArrowUpRight,
} from "lucide-react";
import type { NotificationItemData } from "@/hooks/use-notifications";
import type { NotificationType } from "@/db";
import { formatRelativeTime } from "@/lib/date-utils";
import { cn } from "@/lib/utils";

interface NotificationItemProps {
  notification: NotificationItemData;
  onRead?: (notification: NotificationItemData) => void;
  onClosePopover?: () => void;
}

function getNotificationIcon(type: NotificationType) {
  switch (type) {
    case "approval_requested":
      return {
        icon: AlertTriangle,
        className: "text-amber-500 bg-amber-500/10 border-amber-500/20",
      };
    case "budget_exceeded":
      return {
        icon: DollarSign,
        className: "text-rose-500 bg-rose-500/10 border-rose-500/20",
      };
    case "run_completed":
      return {
        icon: CheckCircle2,
        className: "text-emerald-500 bg-emerald-500/10 border-emerald-500/20",
      };
    case "run_failed":
      return {
        icon: XCircle,
        className: "text-destructive bg-destructive/10 border-destructive/20",
      };
    case "takeover":
      return {
        icon: Radio,
        className: "text-orange-500 bg-orange-500/10 border-orange-500/20",
      };
    case "clarifying_question":
      return {
        icon: HelpCircle,
        className: "text-blue-500 bg-blue-500/10 border-blue-500/20",
      };
    default:
      return {
        icon: Bell,
        className: "text-muted-foreground bg-muted border-border",
      };
  }
}

export function NotificationItem({
  notification,
  onRead,
  onClosePopover,
}: NotificationItemProps): React.ReactElement {
  const router = useRouter();
  const { icon: Icon, className: iconClass } = getNotificationIcon(notification.type);

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();

    // 1. Mark as read optimistically and on backend
    if (!notification.isRead && onRead) {
      onRead(notification);
    }

    // 2. Safe navigation if valid link exists
    if (notification.link && notification.link.trim().length > 0) {
      onClosePopover?.();
      router.push(notification.link.trim());
    }
  };

  const hasLink = Boolean(notification.link && notification.link.trim().length > 0);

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
      data-unread={!notification.isRead}
      className={cn(
        "group relative flex w-full items-start gap-3 p-3.5 text-left transition-all outline-none rounded-lg",
        "hover:bg-accent/60 focus-visible:bg-accent/80 focus-visible:ring-1 focus-visible:ring-ring",
        !notification.isRead ? "bg-primary/5 hover:bg-primary/10" : "opacity-80 hover:opacity-100"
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
              !notification.isRead
                ? "font-semibold text-foreground"
                : "font-medium text-foreground/80"
            )}
          >
            {notification.title}
          </span>
          <span className="shrink-0 text-[10px] text-muted-foreground whitespace-nowrap">
            {formatRelativeTime(notification.createdAt)}
          </span>
        </div>

        <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
          {notification.body}
        </p>

        {hasLink && (
          <div className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-primary opacity-0 group-hover:opacity-100 transition-opacity">
            <span>View details</span>
            <ArrowUpRight className="size-3" />
          </div>
        )}
      </div>

      {/* Unread Indicator Dot */}
      {!notification.isRead && (
        <span
          data-testid="unread-indicator"
          className="absolute top-4 right-3 size-2 rounded-full bg-primary ring-2 ring-background"
          aria-label="Unread notification"
        />
      )}
    </div>
  );
}
