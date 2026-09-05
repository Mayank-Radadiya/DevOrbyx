import { redirect } from "next/navigation";

/**
 * Task 156: /admin entry point. Guarded by AdminLayout (404 for non-admins).
 * Redirects super-admins to the ops dashboard.
 */
export default function AdminPage() {
  redirect("/admin/overview");
}
