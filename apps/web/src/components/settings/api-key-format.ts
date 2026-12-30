/** Formats API key dates for display, leaving unknown dates blank. */
export function formatDate(date: Date | string | null | undefined): string {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(date) : date;
  if (isNaN(d.getTime())) return "";

  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** Returns whether a known expiry date is in the past. */
export function isKeyExpired(expiresAt: Date | string | null | undefined, now = Date.now()): boolean {
  if (!expiresAt) return false;
  const d = typeof expiresAt === "string" ? new Date(expiresAt) : expiresAt;
  if (isNaN(d.getTime())) return false;
  return d.getTime() < now;
}
