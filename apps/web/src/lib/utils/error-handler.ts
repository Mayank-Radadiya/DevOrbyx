import { toastManager } from "@/components/ui/toast";

const MAX_SERVER_MESSAGE_LENGTH = 200;

/**
 * Safely extracts a human-readable server-provided error string from parsed
 * JSON. Returns null for anything that isn't a short plain string, so raw
 * stack traces or internal messages never reach the UI.
 */
export function getApiErrorMessage(data: unknown, fallback: string): string {
  if (!data || typeof data !== "object" || !("error" in data)) {
    return fallback;
  }
  const message = (data as { error?: unknown }).error;
  if (
    typeof message !== "string" ||
    message.length === 0 ||
    message.length > MAX_SERVER_MESSAGE_LENGTH
  ) {
    return fallback;
  }
  return message;
}

/**
 * Resolves an error source (a fetch Response, pre-parsed JSON body, Error,
 * or nothing) into a safe display message and fires a destructive toast.
 * Returns the message so forms can also show it in inline banners.
 *
 * - Response: body is parsed defensively; server `error` field wins.
 * - Object: treated as pre-parsed JSON (`{ error }`).
 * - Anything else / network failure: generic fallback copy.
 */
export async function handleApiError(
  title: string,
  source?: Response | unknown,
  fallback?: string
): Promise<string> {
  const genericFallback = fallback ?? `${title}. Please try again.`;
  let message = genericFallback;

  try {
    if (source instanceof Response) {
      const data: unknown = await source.json();
      message = getApiErrorMessage(data, genericFallback);
    } else if (typeof source === "string") {
      message = source;
    } else if (source && typeof source === "object") {
      message = getApiErrorMessage(source, genericFallback);
    }
  } catch {
    message = genericFallback;
  }

  toastManager.add({
    title,
    description: message,
    type: "error",
  });

  return message;
}
