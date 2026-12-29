/**
 * URL safety validation utility to prevent open redirect vulnerabilities.
 */

const ALLOWED_DOMAINS = [
  "devorbit.com",
  "app.devorbit.com",
  "api.devorbit.com",
  "localhost",
  "127.0.0.1",
];

const LOCAL_REDIRECT_ORIGIN = "https://redirect.invalid";
const AMBIGUOUS_PATH_PREFIX = /^\/(?:\/|%(?:25)*(?:2f|5c))/i;
const ENCODED_PATH_CONTROL = /%(?:25)*(?:[01][\da-f]|7f)/i;
// eslint-disable-next-line no-control-regex -- URL parsing can strip raw control characters.
const UNSAFE_REDIRECT_CHARACTER = /[\s\\\u0000-\u001f\u007f-\u009f]/u;

/** Returns a same-origin root-relative redirect path, including its query and fragment. */
export function getLocalRedirectPath(value: string | null | undefined): string | null {
  if (
    !value?.startsWith("/") ||
    AMBIGUOUS_PATH_PREFIX.test(value) ||
    UNSAFE_REDIRECT_CHARACTER.test(value)
  ) {
    return null;
  }

  const url = new URL(value, LOCAL_REDIRECT_ORIGIN);
  // Check the parsed path too because URL parsing resolves dot segments.
  if (
    url.origin !== LOCAL_REDIRECT_ORIGIN ||
    !url.pathname.startsWith("/") ||
    AMBIGUOUS_PATH_PREFIX.test(url.pathname) ||
    ENCODED_PATH_CONTROL.test(url.pathname)
  ) {
    return null;
  }

  return value;
}

/**
 * Validates whether a redirection target URL is safe.
 *
 * Rules:
 * 1. Safe relative paths: Must begin with a single "/" and not "//" (which would be protocol-relative redirect).
 * 2. Absolute URLs: Must explicitly match allowed DevOrbit domains via HTTPS/HTTP protocol.
 * 3. Rejects javascript:, data:, and external untrusted phishing origins.
 */
export function isSafeRedirectUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== "string") {
    return false;
  }

  const trimmed = url.trim();
  if (!trimmed) {
    return false;
  }

  // Block protocol-relative URLs (e.g. "//evil.com")
  if (trimmed.startsWith("//")) {
    return false;
  }

  // Allow internal relative paths (e.g. "/dashboard/repos/settings")
  if (trimmed.startsWith("/")) {
    // Disallow relative paths that try tricky bypasses like "/\evil.com"
    if (trimmed.startsWith("/\\") || trimmed.includes("://")) {
      return false;
    }
    return true;
  }

  // Check absolute URLs
  try {
    const parsed = new URL(trimmed);

    // Only allow http/https protocols (blocks javascript:, blob:, data:, etc.)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }

    const hostname = parsed.hostname.toLowerCase();

    // Check if domain matches allowed hostnames or subdomains
    const isAllowed = ALLOWED_DOMAINS.some(
      (domain) => hostname === domain || hostname.endsWith(`.${domain}`)
    );

    return isAllowed;
  } catch {
    return false;
  }
}

/**
 * Returns a sanitized URL for internal navigation, or null if the URL is unsafe.
 */
export function getSanitizedRedirectUrl(url: string | null | undefined): string | null {
  if (!url || !isSafeRedirectUrl(url)) {
    return null;
  }
  return url.trim();
}
