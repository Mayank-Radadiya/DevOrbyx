/**
 * Formats a Date, timestamp string, or epoch number into a human-readable relative time string.
 * Examples: "just now", "5m ago", "2h ago", "3d ago", "Oct 12".
 */
export function formatRelativeTime(date: Date | string | number | null | undefined): string {
  if (!date) return "";

  const d = typeof date === "string" || typeof date === "number" ? new Date(date) : date;
  if (isNaN(d.getTime())) return "";

  const now = new Date();
  const diffInSeconds = Math.max(0, Math.floor((now.getTime() - d.getTime()) / 1000));

  if (diffInSeconds < 30) {
    return "just now";
  }
  if (diffInSeconds < 60) {
    return `${diffInSeconds}s ago`;
  }

  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) {
    return `${diffInMinutes}m ago`;
  }

  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours < 24) {
    return `${diffInHours}h ago`;
  }

  const diffInDays = Math.floor(diffInHours / 24);
  if (diffInDays < 7) {
    return `${diffInDays}d ago`;
  }

  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
