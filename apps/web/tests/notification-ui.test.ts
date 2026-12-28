import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import * as React from "react";
import * as navigation from "next/navigation";
import { renderToString } from "react-dom/server";
import { formatRelativeTime, formatTimestamp } from "../src/lib/utils/time";
import { isSafeRedirectUrl, getSanitizedRedirectUrl } from "../src/lib/utils/url";
import { NotificationItem } from "../src/components/notifications/notification-item";
import {
  NotificationBell,
  NotificationDropdownContent,
} from "../src/components/notifications/notification-bell";
import { NotificationBell as LayoutNotificationBell } from "../src/components/notifications/notification-bell";
import { Header } from "../src/components/layout/header";
import { Separator } from "../src/components/ui/separator";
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

const testNotificationPhishing: NotificationItemData = {
  id: "e3333333-3333-4333-8333-333333333333",
  userId: "u1111111-1111-4111-8111-111111111111",
  orgId: "o1111111-1111-4111-8111-111111111111",
  type: "workflow_failed",
  title: "Workflow Failed",
  body: "An error occurred during workflow execution with a long stack trace error that needs clamping.",
  action_url: "https://evil-phishing-site.com/steal-creds",
  isRead: false,
  createdAt: new Date(Date.now() - 10 * 1000),
};

describe("Task 78: Notification Bell UI, Dropdown, and Security Suite", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  beforeEach(() => {
    const routerSpy = spyOn(navigation, "useRouter").mockReturnValue({
      push: () => {},
      refresh: () => {},
      back: () => {},
      forward: () => {},
      replace: () => {},
      prefetch: () => {},
    } as unknown as ReturnType<typeof navigation.useRouter>);
    activeSpies.push(routerSpy);
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("Open Redirect Protection & URL Sanitization", () => {
    it("The Open Redirect Test: allows internal relative paths and blocks external untrusted URLs", () => {
      // Safe relative paths
      expect(isSafeRedirectUrl("/dashboard/repos/settings")).toBe(true);
      expect(isSafeRedirectUrl("/orgs/acme/runs/123")).toBe(true);
      expect(isSafeRedirectUrl("/")).toBe(true);

      // Safe trusted DevOrbyx domains
      expect(isSafeRedirectUrl("https://devorbit.com/dashboard")).toBe(true);
      expect(isSafeRedirectUrl("https://app.devorbit.com/settings")).toBe(true);
      expect(isSafeRedirectUrl("http://localhost:3000/dashboard")).toBe(true);

      // Malicious phishing & open redirect vectors
      expect(isSafeRedirectUrl("https://evil-phishing-site.com")).toBe(false);
      expect(isSafeRedirectUrl("https://evil-phishing-site.com/steal-creds")).toBe(false);
      expect(isSafeRedirectUrl("//evil.com/exploit")).toBe(false);
      expect(isSafeRedirectUrl("/\\evil.com")).toBe(false);
      expect(isSafeRedirectUrl("javascript:alert(1)")).toBe(false);
      expect(isSafeRedirectUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
      expect(isSafeRedirectUrl("")).toBe(false);
      expect(isSafeRedirectUrl(null)).toBe(false);
      expect(isSafeRedirectUrl(undefined)).toBe(false);
    });

    it("getSanitizedRedirectUrl returns sanitized string or null", () => {
      expect(getSanitizedRedirectUrl("/dashboard")).toBe("/dashboard");
      expect(getSanitizedRedirectUrl("https://evil-phishing-site.com")).toBeNull();
    });
  });

  describe("formatRelativeTime Utility", () => {
    it("formats recent timestamps into relative labels", () => {
      const now = Date.now();

      // <30 seconds
      expect(formatRelativeTime(new Date(now - 10 * 1000))).toBe("just now");

      // 45 seconds
      expect(formatRelativeTime(new Date(now - 45 * 1000))).toBe("45s ago");
      expect(formatRelativeTime(new Date(now - 45 * 1000), { verbose: true })).toBe(
        "45 seconds ago"
      );

      // 5 minutes
      expect(formatRelativeTime(new Date(now - 5 * 60 * 1000))).toBe("5m ago");
      expect(formatRelativeTime(new Date(now - 5 * 60 * 1000), { verbose: true })).toBe(
        "5 mins ago"
      );

      // 3 hours
      expect(formatRelativeTime(new Date(now - 3 * 3600 * 1000))).toBe("3h ago");
      expect(formatRelativeTime(new Date(now - 3 * 3600 * 1000), { verbose: true })).toBe(
        "3 hours ago"
      );

      // 4 days
      expect(formatRelativeTime(new Date(now - 4 * 86400 * 1000))).toBe("4d ago");
      expect(formatRelativeTime(new Date(now - 4 * 86400 * 1000), { verbose: true })).toBe(
        "4 days ago"
      );
    });

    it("handles null, undefined, or invalid date safely", () => {
      expect(formatRelativeTime(null)).toBe("");
      expect(formatRelativeTime(undefined)).toBe("");
      expect(formatRelativeTime("invalid-date-string")).toBe("");
      expect(formatTimestamp(null)).toBe("");
    });
  });

  describe("<NotificationItem /> Component", () => {
    it("renders unread notification with unread indicator dot and title", () => {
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
      expect(html).toContain("line-clamp-2");
    });

    it("renders read notification without unread indicator", () => {
      const html = renderToString(
        React.createElement(NotificationItem, {
          notification: testNotificationRead,
        })
      );

      expect(html).toContain("Run Completed Successfully");
      expect(html).toContain("2h ago");
      expect(html).not.toContain("unread-indicator");
      expect(html).not.toContain("View details");
    });

    it("does not render View Details link when link is malicious or external phishing url", () => {
      const html = renderToString(
        React.createElement(NotificationItem, {
          notification: testNotificationPhishing,
        })
      );

      // Phishing URL is blocked from being rendered as a safe link
      expect(html).not.toContain("View details");
    });

    it("supports various notification types styling", () => {
      const types = [
        "success",
        "warning",
        "error",
        "info",
        "budget_exceeded",
        "takeover",
        "clarifying_question",
      ];
      for (const type of types) {
        const item: NotificationItemData = {
          id: `id-${type}`,
          type,
          title: `Test ${type}`,
          message: `Message for ${type}`,
          isRead: false,
        };
        const html = renderToString(
          React.createElement(NotificationItem, {
            notification: item,
          })
        );
        expect(html).toContain(`Test ${type}`);
      }
    });
  });

  describe("<NotificationBell /> & <NotificationDropdownContent /> Components", () => {
    it("renders bell icon with unread badge when unreadCount > 0", () => {
      const hookSpy = spyOn(useNotificationsHook, "useNotifications").mockReturnValue({
        notifications: [testNotificationUnread, testNotificationRead],
        unreadCount: 3,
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
      expect(html).toContain("3");
    });

    it("The Badge Cap Test: displays '99+' when unread count exceeds 99 (e.g. 150)", () => {
      const hookSpy = spyOn(useNotificationsHook, "useNotifications").mockReturnValue({
        notifications: [],
        unreadCount: 150,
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
      expect(html).not.toContain(">150<");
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

    it("renders dropdown content with items, badge, and 'Mark all as read' button", () => {
      const html = renderToString(
        React.createElement(NotificationDropdownContent, {
          notifications: [testNotificationUnread, testNotificationRead],
          unreadCount: 1,
          isLoading: false,
          isRefreshing: false,
          onRefresh: () => {},
          onMarkAsRead: () => {},
          onMarkAllAsRead: () => {},
        })
      );

      expect(html).toContain("Notifications");
      expect(html).toContain("1 unread");
      expect(html).toContain("Mark all as read");
      expect(html).toContain("Approval Required: High Blast Radius");
      expect(html).toContain("Run Completed Successfully");
    });

    it("renders empty state 'You\\'re all caught up!' when notification list is empty", () => {
      const html = renderToString(
        React.createElement(NotificationDropdownContent, {
          notifications: [],
          unreadCount: 0,
          isLoading: false,
          isRefreshing: false,
          onRefresh: () => {},
          onMarkAsRead: () => {},
          onMarkAllAsRead: () => {},
        })
      );

      expect(html).toContain("You&#x27;re all caught up!");
      expect(html).not.toContain("Mark all as read");
    });

    it("renders loading state when initial loading is true and list is empty", () => {
      const html = renderToString(
        React.createElement(NotificationDropdownContent, {
          notifications: [],
          unreadCount: 0,
          isLoading: true,
          isRefreshing: false,
          onRefresh: () => {},
          onMarkAsRead: () => {},
          onMarkAllAsRead: () => {},
        })
      );

      expect(html).toContain("Loading alerts...");
    });

    it("The Mark-As-Read Mutation Test: unread badge displays count 3 and clears after mark all as read", () => {
      // 1. Initial State: 3 unread notifications
      let unreadCountState = 3;
      let notificationsState = [
        { ...testNotificationUnread, id: "item-1", isRead: false },
        { ...testNotificationUnread, id: "item-2", isRead: false },
        { ...testNotificationUnread, id: "item-3", isRead: false },
      ];

      const markAllAsReadMock = async () => {
        // Simulate mutation marking all read & revalidating
        unreadCountState = 0;
        notificationsState = notificationsState.map((n) => ({ ...n, isRead: true }));
      };

      const hookSpy = spyOn(useNotificationsHook, "useNotifications").mockImplementation(() => ({
        notifications: notificationsState,
        unreadCount: unreadCountState,
        isLoading: false,
        isRefreshing: false,
        error: null,
        fetchNotifications: async () => {},
        markAsRead: async () => {},
        markAllAsRead: markAllAsReadMock,
      }));
      activeSpies.push(hookSpy);

      // 2. Render initial NotificationBell -> unread badge shows "3"
      const initialHtml = renderToString(
        React.createElement(NotificationBell, {
          pollingIntervalMs: 30000,
        })
      );

      expect(initialHtml).toContain("unread-badge");
      expect(initialHtml).toContain("3");

      // 3. Trigger mark-all-as-read mutation (simulating click handler)
      markAllAsReadMock();

      // 4. Re-render after state mutation & revalidation -> unread badge is removed
      const afterMutationHtml = renderToString(
        React.createElement(NotificationBell, {
          pollingIntervalMs: 30000,
        })
      );

      expect(afterMutationHtml).not.toContain("unread-badge");
      expect(afterMutationHtml).toContain("notification-bell-button");
    });

    it("renders layout alias and Header component correctly", () => {
      const hookSpy = spyOn(useNotificationsHook, "useNotifications").mockReturnValue({
        notifications: [],
        unreadCount: 0,
        isLoading: false,
        isRefreshing: false,
        error: null,
        fetchNotifications: async () => {},
        markAsRead: async () => {},
        markAllAsRead: async () => {},
      });
      activeSpies.push(hookSpy);

      const layoutBellHtml = renderToString(React.createElement(LayoutNotificationBell));
      expect(layoutBellHtml).toContain("notification-bell-button");

      const headerHtml = renderToString(React.createElement(Header));
      expect(headerHtml).toContain("app-header");
      expect(headerHtml).toContain("DevOrbyx");
      expect(headerHtml).toContain("notification-bell-button");
    });

    it("renders Separator UI component correctly", () => {
      const horizontal = renderToString(React.createElement(Separator));
      expect(horizontal).toContain('data-slot="separator"');

      const vertical = renderToString(React.createElement(Separator, { orientation: "vertical" }));
      expect(vertical).toContain('data-slot="separator"');
    });
  });
});
