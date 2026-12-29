export const previewPath = "/ui-preview";
export const previewClock = "2026-06-15T12:00:00.000Z";

/** Encodes a canonical gallery link without loading the registry or fixtures. */
export function previewHref(screen: string, state: string, role: string) {
  return `${previewPath}?${new URLSearchParams({ screen, state, role })}`;
}
