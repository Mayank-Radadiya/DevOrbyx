import { describe, expect, it, spyOn, afterEach } from "bun:test";
import * as React from "react";
import * as navigation from "next/navigation";
import { renderToString } from "react-dom/server";
import { formatRelativeTime } from "../src/lib/date-utils";
import { NotificationItem } from "../src/components/notifications/notification-item";
import { NotificationBell } from "../src/components/notifications/notification-bell";
import type { NotificationItemData } from "../src/hooks/use-notifications";
import * as useNotificationsHook from "../src/hooks/use-notifications";

const testNotificationUnread: NotificationItemData = {
  id: "e1111111-1111-4111-8111-111111111111",
  userId: "u1111111-1111-4111-8111-111111111111",
  orgId: "o1111111-1111-4111-8111-111111111111",
  type: "approval_requested",
  title: "Approval Required: High Blast Radius",
  body: "Agent requested approval to deploy changes to production environment.",
  link: "/dashboard/acme/runs/run-123",
  isRead: false,
  relatedRunId: "r1111111-1111-4111-8111-111111111111",
  createdAt: new Date(Date.now() - 5 * 60 * 1000), // 5m ago
};

const testNotificationRead: NotificationItemData = {
  id: "e2222222-2222-4222-8222-222222222222",
  userId: "u1111111-1111-4111-8111-111111111111",
  orgId: "o1111111-1111-4111-8111-111111111111",
  type: "run_completed",
  title: "Run Completed Successfully",
  body: "Agent successfully resolved issue #42 and generated pull request.",
  link: null, // Null link edge case
  isRead: true,
  relatedRunId: "r2222222-2222-4222-8222-222222222222",
  createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000), // 2h ago
};

describe("Task 42: In-App Notification UI Component", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("formatRelativeTime Utility", () => {
    it("formats recent timestamps into relative labels", () => {
      const now = Date.now();

      // <30 seconds
      expect(formatRelativeTime(new Date(now - 10 * 1000))).toBe("just now");

      // 45 seconds
      expect(formatRelativeTime(new Date(now - 45 * 1000))).toBe("45s ago");

      // 5 minutes
      expect(formatRelativeTime(new Date(now - 5 * 60 * 1000))).toBe("5m ago");

      // 3 hours
      expect(formatRelativeTime(new Date(now - 3 * 3600 * 1000))).toBe("3h ago");

      // 4 days
      expect(formatRelativeTime(new Date(now - 4 * 86400 * 1000))).toBe("4d ago");
    });

    it("handles null, undefined, or invalid date safely", () => {
      expect(formatRelativeTime(null)).toBe("");
      expect(formatRelativeTime(undefined)).toBe("");
      expect(formatRelativeTime("invalid-date-string")).toBe("");
    });
  });

  describe("<NotificationItem /> Component", () => {
    it("renders unread notification with unread indicator dot and title", () => {
      const routerSpy = spyOn(navigation, "useRouter").mockReturnValue({
        push: () => {},
        refresh: () => {},
        back: () => {},
        forward: () => {},
        replace: () => {},
        prefetch: () => {},
      } as unknown as ReturnType<typeof navigation.useRouter>);
      activeSpies.push(routerSpy);

      const html = renderToString(
        React.createElement(NotificationItem, {
          notification: testNotificationUnread,
        })
      );

      expect(html).toContain("Approval Required: High Blast Radius");
      expect(html).toContain("Agent requested approval to deploy changes");
      expect(html).toContain("5m ago");
      expect(html).toContain("unread-indicator");
      expect(html).toContain("View details");
    });

    it("renders read notification without unread indicator", () => {
      const routerSpy = spyOn(navigation, "useRouter").mockReturnValue({
        push: () => {},
        refresh: () => {},
        back: () => {},
        forward: () => {},
        replace: () => {},
        prefetch: () => {},
      } as unknown as ReturnType<typeof navigation.useRouter>);
      activeSpies.push(routerSpy);

      const html = renderToString(
        React.createElement(NotificationItem, {
          notification: testNotificationRead,
        })
      );

      expect(html).toContain("Run Completed Successfully");
      expect(html).toContain("2h ago");
      expect(html).not.toContain("unread-indicator");
      // Null link should not render "View details" link
      expect(html).not.toContain("View details");
    });
  });

  describe("<NotificationBell /> Component", () => {
    it("renders bell icon with unread badge when unreadCount > 0", () => {
      const hookSpy = spyOn(useNotificationsHook, "useNotifications").mockReturnValue({
        notifications: [testNotificationUnread, testNotificationRead],
        unreadCount: 1,
        isLoading: false,
        isRefreshing: false,
        error: null,
        fetchNotifications: async () => {},
        markAsRead: async () => {},
        markAllAsRead: async () => {},
      });
      activeSpies.push(hookSpy);

      const html = renderToString(
        React.createElement(NotificationBell, {
          pollingIntervalMs: 30000,
        })
      );

      expect(html).toContain("notification-bell-button");
      expect(html).toContain("unread-badge");
      expect(html).toContain("1");
    });

    it("hides unread badge when unreadCount is 0", () => {
      const hookSpy = spyOn(useNotificationsHook, "useNotifications").mockReturnValue({
        notifications: [testNotificationRead],
        unreadCount: 0,
        isLoading: false,
        isRefreshing: false,
        error: null,
        fetchNotifications: async () => {},
        markAsRead: async () => {},
        markAllAsRead: async () => {},
      });
      activeSpies.push(hookSpy);

      const html = renderToString(
        React.createElement(NotificationBell, {
          pollingIntervalMs: 30000,
        })
      );

      expect(html).toContain("notification-bell-button");
      expect(html).not.toContain("unread-badge");
    });

    it("formats unread badge as '99+' when unread count exceeds 99", () => {
      const hookSpy = spyOn(useNotificationsHook, "useNotifications").mockReturnValue({
        notifications: [],
        unreadCount: 120,
        isLoading: false,
        isRefreshing: false,
        error: null,
        fetchNotifications: async () => {},
        markAsRead: async () => {},
        markAllAsRead: async () => {},
      });
      activeSpies.push(hookSpy);

      const html = renderToString(
        React.createElement(NotificationBell, {
          pollingIntervalMs: 30000,
        })
      );

      expect(html).toContain("unread-badge");
      expect(html).toContain("99+");
    });
  });
});
