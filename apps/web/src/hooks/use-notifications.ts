"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import type { NotificationType } from "@/db";

export interface NotificationItemData {
  id: string;
  userId?: string;
  orgId?: string;
  type: NotificationType | "success" | "warning" | "error" | "info" | string;
  title: string;
  body?: string | null;
  message?: string | null;
  link?: string | null;
  action_url?: string | null;
  actionUrl?: string | null;
  isRead?: boolean;
  is_read?: boolean;
  relatedRunId?: string | null;
  createdAt?: string | Date | number;
  created_at?: string | Date | number;
}

export interface UseNotificationsOptions {
  pollingIntervalMs?: number;
  refreshInterval?: number;
  unreadOnly?: boolean;
  limit?: number;
  enabled?: boolean;
}

export interface UseNotificationsResult {
  notifications: NotificationItemData[];
  unreadCount: number;
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  fetchNotifications: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
}

/**
 * Normalizes a raw notification object so standard properties are always available.
 */
function normalizeNotification(raw: Record<string, unknown>): NotificationItemData {
  const isRead = raw.isRead !== undefined ? Boolean(raw.isRead) : Boolean(raw.is_read);
  const link = (raw.link ?? raw.action_url ?? raw.actionUrl ?? null) as string | null;
  const body = (raw.body ?? raw.message ?? "") as string;
  const createdAt = (raw.createdAt ?? raw.created_at ?? new Date()) as string | Date | number;

  return {
    id: String(raw.id || ""),
    userId: raw.userId ? String(raw.userId) : undefined,
    orgId: raw.orgId ? String(raw.orgId) : undefined,
    type: String(raw.type || "info"),
    title: String(raw.title || ""),
    body,
    message: body,
    link,
    action_url: link,
    actionUrl: link,
    isRead,
    is_read: isRead,
    relatedRunId: raw.relatedRunId ? String(raw.relatedRunId) : null,
    createdAt,
    created_at: createdAt,
  };
}

export function useNotifications({
  pollingIntervalMs,
  refreshInterval,
  unreadOnly = false,
  limit = 20,
  enabled = true,
}: UseNotificationsOptions = {}): UseNotificationsResult {
  const intervalMs = refreshInterval ?? pollingIntervalMs ?? 30000;

  const [notifications, setNotifications] = useState<NotificationItemData[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const isMountedRef = useRef<boolean>(true);
  const isFetchingRef = useRef<boolean>(false);

  const fetchNotifications = useCallback(
    async (isBackground = false) => {
      if (isFetchingRef.current) return;
      isFetchingRef.current = true;

      if (!isBackground) {
        setIsLoading(true);
      } else {
        setIsRefreshing(true);
      }
      setError(null);

      try {
        const queryParams = new URLSearchParams({
          limit: limit.toString(),
          page: "1",
        });

        if (unreadOnly) {
          queryParams.set("unreadOnly", "true");
        }

        const res = await fetch(`/api/notifications?${queryParams.toString()}`, {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
          },
        });

        if (!res.ok) {
          if (res.status === 401) {
            // User unauthenticated
            if (isMountedRef.current) {
              setNotifications([]);
              setUnreadCount(0);
            }
            return;
          }
          throw new Error(`Failed to fetch notifications: HTTP ${res.status}`);
        }

        const data = await res.json();
        if (isMountedRef.current) {
          const rawItems = Array.isArray(data.notifications)
            ? data.notifications
            : Array.isArray(data.data)
              ? data.data
              : [];
          const normalized = rawItems.map((item: Record<string, unknown>) =>
            normalizeNotification(item)
          );
          setNotifications(normalized);

          const count = data.unreadCount ?? data.unread_count;
          if (typeof count === "number") {
            setUnreadCount(count);
          } else {
            setUnreadCount(normalized.filter((n: NotificationItemData) => !n.isRead).length);
          }
        }
      } catch (err: unknown) {
        if (isMountedRef.current) {
          const msg = err instanceof Error ? err.message : "Failed to load notifications";
          setError(msg);
        }
      } finally {
        isFetchingRef.current = false;
        if (isMountedRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [limit, unreadOnly]
  );

  // Mark single notification as read with optimistic UI update
  const markAsRead = useCallback(async (id: string) => {
    // 1. Optimistic local state update
    setNotifications((prev) =>
      prev.map((item) => (item.id === id ? { ...item, isRead: true, is_read: true } : item))
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));

    // 2. Call backend API (try mark-read endpoint, fallback to [id]/read)
    try {
      const res = await fetch(`/api/notifications/mark-read`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ notification_id: id }),
      });

      if (!res.ok) {
        // Fallback to legacy route if needed
        await fetch(`/api/notifications/${id}/read`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
        });
      }
    } catch {
      // Network error, keep optimistic state
    }
  }, []);

  // Mark all listed unread notifications as read with optimistic UI update
  const markAllAsRead = useCallback(async () => {
    // 1. Optimistically update all to read
    setNotifications((prev) => prev.map((item) => ({ ...item, isRead: true, is_read: true })));
    setUnreadCount(0);

    // 2. Call backend mark-read API without ID to mark all
    try {
      const res = await fetch(`/api/notifications/mark-read`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ markAll: true }),
      });

      if (!res.ok) {
        // Fallback to PATCH /api/notifications
        await fetch(`/api/notifications`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ markAll: true }),
        });
      }
    } catch {
      // Network error, keep optimistic state
    }
  }, []);

  // Initial fetch on mount
  useEffect(() => {
    isMountedRef.current = true;

    if (enabled) {
      fetchNotifications(false);
    }

    return () => {
      isMountedRef.current = false;
    };
  }, [enabled, fetchNotifications]);

  // Periodic polling interval
  useEffect(() => {
    if (!enabled || intervalMs <= 0) return;

    const intervalId = setInterval(() => {
      // Only poll when document is visible
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      fetchNotifications(true);
    }, intervalMs);

    return () => clearInterval(intervalId);
  }, [enabled, intervalMs, fetchNotifications]);

  return {
    notifications,
    unreadCount,
    isLoading,
    isRefreshing,
    error,
    fetchNotifications: () => fetchNotifications(false),
    markAsRead,
    markAllAsRead,
  };
}
