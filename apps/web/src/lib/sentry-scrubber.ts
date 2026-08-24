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

export function isSensitiveKey(key: string): boolean {
  if (SENSITIVE_HEADERS.has(key.toLowerCase())) {
    return true;
  }
  return SENSITIVE_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

export function scrubData(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value !== "object") {
    return value;
  }

  if (seen.has(value)) {
    return "[CIRCULAR]";
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => scrubData(item, seen));
  }

  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (isSensitiveKey(k)) {
      result[k] = FILTERED_VALUE;
    } else if (typeof v === "object" && v !== null) {
      result[k] = scrubData(v, seen);
    } else {
      result[k] = v;
    }
  }

  return result;
}

export function scrubSentryEvent(event: ErrorEvent, _hint?: EventHint): ErrorEvent | null {
  if (!event) {
    return event;
  }

  // 1. Scrub Request Headers & Cookies & Query/Data
  if (event.request) {
    if (event.request.headers) {
      const scrubbedHeaders: Record<string, string> = {};
      for (const [key, val] of Object.entries(event.request.headers)) {
        if (isSensitiveKey(key)) {
          scrubbedHeaders[key] = FILTERED_VALUE;
        } else {
          scrubbedHeaders[key] = val;
        }
      }
      event.request.headers = scrubbedHeaders;
    }

    if (event.request.cookies) {
      if (typeof event.request.cookies === "string") {
        (event.request as any).cookies = FILTERED_VALUE;
      } else if (typeof event.request.cookies === "object") {
        const scrubbedCookies: Record<string, string> = {};
        for (const [k] of Object.entries(event.request.cookies)) {
          scrubbedCookies[k] = FILTERED_VALUE;
        }
        event.request.cookies = scrubbedCookies;
      }
    }

    if (event.request.data) {
      if (typeof event.request.data === "object") {
        event.request.data = scrubData(event.request.data);
      } else if (typeof event.request.data === "string") {
        try {
          const parsed = JSON.parse(event.request.data);
          event.request.data = JSON.stringify(scrubData(parsed));
        } catch {
          // Leave non-JSON strings as is
        }
      }
    }

    if (event.request.query_string) {
      if (typeof event.request.query_string === "object") {
        event.request.query_string = scrubData(event.request.query_string) as any;
      }
    }
  }

  // 2. Scrub Extra Data
  if (event.extra && typeof event.extra === "object") {
    event.extra = scrubData(event.extra) as Record<string, unknown>;
  }

  // 3. Scrub Contexts
  if (event.contexts && typeof event.contexts === "object") {
    for (const [ctxName, ctxVal] of Object.entries(event.contexts)) {
      if (ctxVal && typeof ctxVal === "object") {
        event.contexts[ctxName] = scrubData(ctxVal) as any;
      }
    }
  }

  // 4. Scrub Breadcrumbs
  if (event.breadcrumbs && Array.isArray(event.breadcrumbs)) {
    for (const breadcrumb of event.breadcrumbs) {
      if (breadcrumb.data && typeof breadcrumb.data === "object") {
        breadcrumb.data = scrubData(breadcrumb.data) as Record<string, unknown>;
      }
    }
  }

  // 5. Scrub User Attributes
  if (event.user && typeof event.user === "object") {
    event.user = scrubData(event.user) as any;
  }

  return event;
}
