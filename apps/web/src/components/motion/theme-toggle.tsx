"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState, type ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/utils";

export interface ThemeToggleProps
  extends Omit<ComponentPropsWithoutRef<"button">, "children" | "onClick"> {
  iconClassName?: string;
  /** Legacy reveal options are consumed here so they never reach the button. */
  variant?: "circle" | "circle-blur" | "blinds";
  start?: "top-left" | "top-right" | "bottom-left" | "bottom-right" | "center" | "bottom-up";
}

/** Switches the resolved theme immediately, keeping the icon slot stable during hydration. */
export function ThemeToggle({
  variant: _variant,
  start: _start,
  className,
  iconClassName,
  ...rest
}: ThemeToggleProps) {
  const { setTheme, resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const isDark = mounted && resolvedTheme === "dark";
  const Icon = isDark ? Sun : Moon;

  return (
    <button
      type="button"
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      onClick={() => setTheme(isDark ? "light" : "dark")}
      className={cn(
        "flex size-(--target) items-center justify-center rounded-lg text-text-muted hover:bg-surface-hover hover:text-text",
        className,
        "min-h-(--target) min-w-(--target) transition-none"
      )}
      {...rest}
    >
      <Icon aria-hidden="true" className={cn("size-4", iconClassName, !mounted && "invisible")} />
    </button>
  );
}
