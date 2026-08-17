"use client";

import { useState } from "react";
import { Bell, CheckCheck, Inbox, RefreshCw } from "lucide-react";
import { useNotifications, type NotificationItemData } from "@/hooks/use-notifications";
import { NotificationItem } from "./notification-item";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Popover, PopoverTrigger, PopoverContent, PopoverTitle } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

interface NotificationBellProps {
  pollingIntervalMs?: number;
  className?: string;
}

export function NotificationBell({ pollingIntervalMs = 30000, className }: NotificationBellProps) {
  const [open, setOpen] = useState(false);

  const {
    notifications,
    unreadCount,
    isLoading,
    isRefreshing,
    fetchNotifications,
    markAsRead,
    markAllAsRead,
  } = useNotifications({
    pollingIntervalMs,
    enabled: true,
  });

  const handleReadItem = (item: NotificationItemData) => {
    markAsRead(item.id);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Notifications (${unreadCount} unread)`}
            data-testid="notification-bell-button"
            className={cn(
              "relative text-muted-foreground hover:text-foreground transition-colors",
              className
            )}
          >
            <Bell className="size-4.5" />
            {unreadCount > 0 && (
              <span
                data-testid="unread-badge"
                className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground ring-2 ring-background animate-in zoom-in-50 duration-200"
              >
                {unreadCount > 99 ? "99+" : unreadCount}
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
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border/60 px-4 py-3 bg-muted/20">
          <div className="flex items-center gap-2">
            <PopoverTitle className="text-sm font-semibold">Notifications</PopoverTitle>
            {unreadCount > 0 ? (
              <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-medium">
                {unreadCount} unread
              </Badge>
            ) : null}
          </div>

          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => fetchNotifications()}
              disabled={isLoading || isRefreshing}
              title="Refresh notifications"
              className="text-muted-foreground hover:text-foreground"
            >
              <RefreshCw
                className={cn("size-3.5", (isLoading || isRefreshing) && "animate-spin")}
              />
            </Button>

            {unreadCount > 0 && (
              <Button
                variant="ghost"
                size="xs"
                onClick={markAllAsRead}
                className="gap-1 text-xs text-muted-foreground hover:text-foreground font-normal px-2"
                data-testid="mark-all-read-button"
              >
                <CheckCheck className="size-3.5" />
                <span>Mark all as read</span>
              </Button>
            )}
          </div>
        </div>

        {/* Notifications List */}
        <div className="max-h-[380px]">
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
                <p className="text-sm font-medium text-foreground">All caught up!</p>
                <p className="text-xs text-muted-foreground">
                  No new notifications or pending approvals.
                </p>
              </div>
            </div>
          ) : (
            <ScrollArea className="max-h-[380px]">
              <div className="divide-y divide-border/40 p-1">
                {notifications.map((item) => (
                  <NotificationItem
                    key={item.id}
                    notification={item}
                    onRead={handleReadItem}
                    onClosePopover={() => setOpen(false)}
                  />
                ))}
              </div>
            </ScrollArea>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
