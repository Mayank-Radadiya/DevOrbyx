import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        {
          text: [
            "meta", "caption", "ui", "body", "lede", "eyebrow", "section", "title",
            "display", "hero-sm", "hero-md", "hero-lg", "hero-xl",
          ],
        },
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export { formatRelativeTime } from "./utils/time";
export { isSafeRedirectUrl, getSanitizedRedirectUrl } from "./utils/url";
