import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export { formatRelativeTime } from "./utils/time";
export { isSafeRedirectUrl, getSanitizedRedirectUrl } from "./utils/url";
