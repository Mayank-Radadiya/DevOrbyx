"use client";

import { useState } from "react";
import { Bell, Check, Inbox, RefreshCw } from "lucide-react";
import { useNotifications, type NotificationItemData } from "@/hooks/use-notifications";
import { NotificationItem } from "./notification-item";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface NotificationDropdownContentProps {
  notifications: NotificationItemData[];
  unreadCount: number;
  isLoading: boolean;
  isRefreshing: boolean;
  onRefresh: () => void;
  onMarkAsRead: (id: string) => void;
  onMarkAllAsRead: () => void;
  onClose?: () => void;
  className?: string;
}

export function NotificationDropdownContent({
  notifications,
  unreadCount,
  isLoading,
  isRefreshing,
  onRefresh,
  onMarkAsRead,
  onMarkAllAsRead,
  onClose,
  className,
}: NotificationDropdownContentProps) {
  return (
    <div
      data-testid="notification-dropdown-content"
      className={cn(
        "w-80 sm:w-96 p-0 shadow-xl border-border/80 overflow-hidden bg-popover text-popover-foreground",
        className
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border/60 px-4 py-3 bg-muted/20">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-foreground">Notifications</h3>
          {unreadCount > 0 ? (
            <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-medium">
              {`${unreadCount} unread`}
            </Badge>
          ) : null}
        </div>

        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={onRefresh}
            disabled={isLoading || isRefreshing}
            title="Refresh notifications"
            className="text-muted-foreground hover:text-foreground"
          >
            <RefreshCw className={cn("size-3.5", (isLoading || isRefreshing) && "animate-spin")} />
          </Button>

          {unreadCount > 0 && (
            <Button
              variant="ghost"
              size="xs"
              onClick={onMarkAllAsRead}
              className="gap-1 text-xs text-muted-foreground hover:text-foreground font-normal px-2"
              data-testid="mark-all-read-button"
            >
              <Check className="size-3.5" />
              <span>Mark all as read</span>
            </Button>
          )}
        </div>
      </div>

      {/* Notifications List */}
      <div className="max-h-95">
        {isLoading && notifications.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center text-muted-foreground space-y-2">
            <RefreshCw className="size-5 animate-spin text-muted-foreground/60" />
            <p className="text-xs">Loading alerts...</p>
          </div>
        ) : notifications.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center text-muted-foreground space-y-2">
            <div className="flex size-10 items-center justify-center rounded-full bg-muted/60 text-muted-foreground">
              <Inbox className="size-5" />
            </div>
            <div className="space-y-0.5">
              <p className="text-sm font-medium text-foreground">You&apos;re all caught up!</p>
              <p className="text-xs text-muted-foreground">
                No new notifications or pending alerts.
              </p>
            </div>
          </div>
        ) : (
          <ScrollArea className="max-h-95">
            <div className="divide-y divide-border/40 p-1">
              {notifications.map((item) => (
                <NotificationItem
                  key={item.id}
                  notification={item}
                  onRead={() => onMarkAsRead(item.id)}
                  onClosePopover={onClose}
                />
              ))}
            </div>
          </ScrollArea>
        )}
      </div>
    </div>
  );
}

export interface NotificationBellProps {
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  pollingIntervalMs?: number;
  refreshInterval?: number;
  className?: string;
}

export function NotificationBell({
  defaultOpen = false,
  open: openProp,
  onOpenChange,
  pollingIntervalMs,
  refreshInterval,
  className,
}: NotificationBellProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isControlled = openProp !== undefined;
  const isOpen = isControlled ? openProp : uncontrolledOpen;

  const handleOpenChange = (nextOpen: boolean) => {
    if (!isControlled) {
      setUncontrolledOpen(nextOpen);
    }
    onOpenChange?.(nextOpen);
  };

  const {
    notifications,
    unreadCount,
    isLoading,
    isRefreshing,
    fetchNotifications,
    markAsRead,
    markAllAsRead,
  } = useNotifications({
    pollingIntervalMs: pollingIntervalMs ?? refreshInterval ?? 30000,
    enabled: true,
  });

  const badgeText = unreadCount > 99 ? "99+" : String(unreadCount);

  return (
    <Popover open={isOpen} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Notifications (${unreadCount} unread)`}
            data-testid="notification-bell-button"
            data-slot="notification-bell"
            className={cn(
              "relative text-muted-foreground hover:text-foreground transition-colors",
              className
            )}
          >
            <Bell className="size-4" />
            {unreadCount > 0 && (
              <span
                data-testid="unread-badge"
                className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground ring-2 ring-background animate-in zoom-in-50 duration-200"
              >
                {badgeText}
              </span>
            )}
          </Button>
        }
      />
      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-80 sm:w-96 p-0 shadow-xl border-border/80 overflow-hidden"
      >
        <NotificationDropdownContent
          notifications={notifications}
          unreadCount={unreadCount}
          isLoading={isLoading}
          isRefreshing={isRefreshing}
          onRefresh={() => fetchNotifications()}
          onMarkAsRead={markAsRead}
          onMarkAllAsRead={markAllAsRead}
          onClose={() => handleOpenChange(false)}
        />
      </PopoverContent>
    </Popover>
  );
}
