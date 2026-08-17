"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import type { NotificationType } from "@/db";

export interface NotificationItemData {
  id: string;
  userId: string;
  orgId: string;
  type: NotificationType;
  title: string;
  body: string;
  link?: string | null;
  isRead: boolean;
  relatedRunId?: string | null;
  createdAt: string | Date;
}

interface UseNotificationsOptions {
  pollingIntervalMs?: number;
  unreadOnly?: boolean;
  limit?: number;
  enabled?: boolean;
}

interface UseNotificationsResult {
  notifications: NotificationItemData[];
  unreadCount: number;
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  fetchNotifications: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
}

export function useNotifications({
  pollingIntervalMs = 30000,
  unreadOnly = false,
  limit = 20,
  enabled = true,
}: UseNotificationsOptions = {}): UseNotificationsResult {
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
          setNotifications(data.notifications || []);
          setUnreadCount(data.unreadCount ?? 0);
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
      prev.map((item) => (item.id === id ? { ...item, isRead: true } : item))
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));

    // 2. Call backend API
    try {
      const res = await fetch(`/api/notifications/${id}/read`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
      });

      if (!res.ok) {
        // If request failed, could revert or refresh
        console.warn(`[useNotifications] Mark as read failed with status ${res.status}`);
      }
    } catch (err) {
      console.warn("[useNotifications] Mark as read network error:", err);
    }
  }, []);

  // Mark all listed unread notifications as read with optimistic UI update
  const markAllAsRead = useCallback(async () => {
    const unreadIds = notifications.filter((n) => !n.isRead).map((n) => n.id);
    if (unreadIds.length === 0) return;

    // 1. Optimistically update all to read
    setNotifications((prev) => prev.map((item) => ({ ...item, isRead: true })));
    setUnreadCount(0);

    // 2. Send mark-as-read requests in parallel
    try {
      await Promise.allSettled(
        unreadIds.map((id) =>
          fetch(`/api/notifications/${id}/read`, {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
            },
          })
        )
      );
    } catch (err) {
      console.warn("[useNotifications] Mark all as read error:", err);
    }
  }, [notifications]);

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
    if (!enabled || pollingIntervalMs <= 0) return;

    const intervalId = setInterval(() => {
      // Only poll when document is visible
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      fetchNotifications(true);
    }, pollingIntervalMs);

    return () => clearInterval(intervalId);
  }, [enabled, pollingIntervalMs, fetchNotifications]);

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
