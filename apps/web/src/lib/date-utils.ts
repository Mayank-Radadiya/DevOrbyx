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

/**
 * Formats a future expiry date as "Expires in N days/hours/minutes".
 * Returns null when the date is missing, invalid, or already past.
 */
export function formatExpiry(date: Date | string | number | null | undefined): string | null {
  if (!date) return null;

  const d = typeof date === "string" || typeof date === "number" ? new Date(date) : date;
  if (isNaN(d.getTime())) return null;

  const diffInSeconds = Math.floor((d.getTime() - Date.now()) / 1000);
  if (diffInSeconds <= 0) return null;

  if (diffInSeconds < 60) {
    return `Expires in ${Math.max(1, diffInSeconds)}s`;
  }

  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) {
    return `Expires in ${diffInMinutes}m`;
  }

  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours < 24) {
    return `Expires in ${diffInHours}h`;
  }

  const diffInDays = Math.floor(diffInHours / 24);
  return `Expires in ${diffInDays}d`;
}

/**
 * Formats a Date, timestamp string, or epoch number into an absolute
 * audit-log timestamp, e.g. "Oct 15, 2026, 14:32:05".
 * Returns "" when the date is missing or invalid.
 */
export function formatAuditTimestamp(date: Date | string | number | null | undefined): string {
  if (!date) return "";

  const d = typeof date === "string" || typeof date === "number" ? new Date(date) : date;
  if (isNaN(d.getTime())) return "";

  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}
