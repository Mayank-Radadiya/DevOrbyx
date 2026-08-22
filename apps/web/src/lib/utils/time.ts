/**
 * Time and relative date formatting utilities.
 */

export function formatRelativeTime(
  date: Date | string | number | null | undefined,
  options?: { verbose?: boolean }
): string {
  if (!date) return "";

  const d = typeof date === "string" || typeof date === "number" ? new Date(date) : date;
  if (isNaN(d.getTime())) return "";

  const now = new Date();
  const diffInSeconds = Math.max(0, Math.floor((now.getTime() - d.getTime()) / 1000));

  if (diffInSeconds < 30) {
    return "just now";
  }
  if (diffInSeconds < 60) {
    return options?.verbose ? `${diffInSeconds} seconds ago` : `${diffInSeconds}s ago`;
  }

  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) {
    if (options?.verbose) {
      return diffInMinutes === 1 ? "1 min ago" : `${diffInMinutes} mins ago`;
    }
    return `${diffInMinutes}m ago`;
  }

  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours < 24) {
    if (options?.verbose) {
      return diffInHours === 1 ? "1 hour ago" : `${diffInHours} hours ago`;
    }
    return `${diffInHours}h ago`;
  }

  const diffInDays = Math.floor(diffInHours / 24);
  if (diffInDays < 7) {
    if (options?.verbose) {
      return diffInDays === 1 ? "1 day ago" : `${diffInDays} days ago`;
    }
    return `${diffInDays}d ago`;
  }

  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function formatTimestamp(date: Date | string | number | null | undefined): string {
  if (!date) return "";
  const d = typeof date === "string" || typeof date === "number" ? new Date(date) : date;
  if (isNaN(d.getTime())) return "";
  return d.toLocaleString();
}
