import { expect, mock, test } from "bun:test";
import { renderToString } from "react-dom/server";

const getServerSession = mock<() => Promise<{ user: { id?: string } } | null>>();
mock.module("@/lib/auth", () => ({ getServerSession }));
mock.module("@/components/feedback/report-issue-dialog", () => ({
  ReportIssueButton: () => <button>Report an issue</button>,
}));

const { default: DashboardLayout } = await import("@/app/dashboard/layout");

test("checks the session before rendering and preserves the sign-in callback", async () => {
  getServerSession.mockResolvedValueOnce(null).mockResolvedValueOnce({ user: {} });

  for (let attempt = 0; attempt < 2; attempt++) {
    await expect(DashboardLayout({ children: <p>Workspace content</p> })).rejects.toHaveProperty(
      "digest",
      "NEXT_REDIRECT;replace;/sign-in?callbackUrl=/dashboard;307;"
    );
  }
  expect(getServerSession).toHaveBeenCalledTimes(2);
});

test("renders authorized content and the feedback control", async () => {
  getServerSession.mockResolvedValueOnce({ user: { id: "user-1" } });

  const html = renderToString(await DashboardLayout({ children: <p>Workspace content</p> }));

  expect(html).toContain("Workspace content");
  expect(html).toContain("Report an issue");
});
