import type { ErrorEvent, EventHint } from "@sentry/nextjs";

export const FILTERED_VALUE = "[FILTERED]";

const SENSITIVE_KEY_PATTERNS = [
  /password/i,
  /secret/i,
  /token/i,
  /api[_-]?key/i,
  /auth/i,
  /credential/i,
  /private[_-]?key/i,
  /session/i,
  /cookie/i,
  /jwt/i,
  /bearer/i,
  /cvv/i,
  /card[_-]?number/i,
  /credit[_-]?card/i,
];

const SENSITIVE_HEADERS = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "proxy-authorization",
  "x-auth-token",
  "x-api-key",
  "x-internal-secret",
  "x-csrf-token",
  "x-xsrf-token",
]);

/** Identifies keys whose values must be redacted before sending an event. */
export function isSensitiveKey(key: string): boolean {
  if (SENSITIVE_HEADERS.has(key.toLowerCase())) {
    return true;
  }
  return SENSITIVE_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

function scrubRecord(value: object, seen = new WeakSet<object>()): Record<string, unknown> {
  seen.add(value);
  const entries: [string, unknown][] = Object.entries(value);
  return Object.fromEntries(
    entries.map(([key, item]) => [
      key,
      isSensitiveKey(key) ? FILTERED_VALUE : scrubData(item, seen),
    ])
  );
}

function scrubArray(value: unknown[], seen = new WeakSet<object>()): unknown[] {
  seen.add(value);
  return value.map((item) => scrubData(item, seen));
}

/** Redacts sensitive keys in JSON-like data without recursing through cycles. */
export function scrubData(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || typeof value !== "object") {
    return value;
  }

  if (seen.has(value)) {
    return "[CIRCULAR]";
  }

  if (Array.isArray(value)) {
    return scrubArray(value, seen);
  }

  return scrubRecord(value, seen);
}

function scrubStringFields(
  fields: Record<string, string>,
  redact: (key: string) => boolean
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, redact(key) ? FILTERED_VALUE : value])
  );
}

// Older request payloads can supply a cookie header string alongside the SDK's map format.
function scrubRequestCookies(request: { cookies?: Record<string, string> | string }): void {
  const { cookies } = request;
  if (typeof cookies === "string" && cookies) {
    request.cookies = FILTERED_VALUE;
  } else if (cookies && typeof cookies === "object") {
    request.cookies = scrubStringFields(cookies, () => true);
  }
}

function scrubRequestQuery(request: {
  query_string?: string | Record<string, unknown> | unknown[];
}): void {
  const query = request.query_string;
  if (query && typeof query === "object") {
    request.query_string = Array.isArray(query) ? scrubArray(query) : scrubRecord(query);
  }
}

/** Redacts sensitive event attributes in place before sending them to Sentry. */
export function scrubSentryEvent(event: ErrorEvent, _hint?: EventHint): ErrorEvent | null {
  if (!event) {
    return event;
  }

  // 1. Scrub Request Headers & Cookies & Query/Data
  if (event.request) {
    if (event.request.headers) {
      event.request.headers = scrubStringFields(event.request.headers, isSensitiveKey);
    }

    scrubRequestCookies(event.request);

    if (event.request.data) {
      if (typeof event.request.data === "object") {
        event.request.data = scrubData(event.request.data);
      } else if (typeof event.request.data === "string") {
        try {
          const parsed: unknown = JSON.parse(event.request.data);
          event.request.data = JSON.stringify(scrubData(parsed));
        } catch {
          // Leave non-JSON strings as is
        }
      }
    }

    scrubRequestQuery(event.request);
  }

  // 2. Scrub Extra Data
  if (event.extra && typeof event.extra === "object") {
    event.extra = scrubRecord(event.extra);
  }

  // 3. Scrub Contexts
  if (event.contexts && typeof event.contexts === "object") {
    for (const [ctxName, ctxVal] of Object.entries(event.contexts)) {
      if (ctxVal && typeof ctxVal === "object") {
        event.contexts[ctxName] = scrubRecord(ctxVal);
      }
    }
  }

  // 4. Scrub Breadcrumbs
  if (event.breadcrumbs && Array.isArray(event.breadcrumbs)) {
    for (const breadcrumb of event.breadcrumbs) {
      if (breadcrumb.data && typeof breadcrumb.data === "object") {
        breadcrumb.data = scrubRecord(breadcrumb.data);
      }
    }
  }

  // 5. Scrub User Attributes
  if (event.user && typeof event.user === "object") {
    event.user = scrubRecord(event.user);
  }

  return event;
}
