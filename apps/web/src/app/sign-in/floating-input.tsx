"use client";

import { useState, useId, forwardRef, type InputHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export interface FloatingInputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
}

export const FloatingInput = forwardRef<HTMLInputElement, FloatingInputProps>(
  (
    {
      label,
      error,
      className,
      id: customId,
      value,
      defaultValue,
      onChange,
      onFocus,
      onBlur,
      ...props
    },
    ref
  ) => {
    const autoId = useId();
    const inputId = customId || autoId;
    const [isFocused, setIsFocused] = useState(false);
    const [hasVal, setHasVal] = useState(
      Boolean(value !== undefined ? value : defaultValue !== undefined ? defaultValue : false)
    );

    const isFloating = isFocused || hasVal;

    return (
      <div className="relative w-full">
        <div
          className={cn(
            "group relative flex h-12 w-full items-center rounded-xl border bg-zinc-950/40 px-3.5 transition-[border-color,box-shadow,background-color] duration-150 ease-out",
            // Border & Glow States
            error
              ? "border-red-500/50 shadow-[0_0_12px_-2px_rgba(239,68,68,0.25)]"
              : isFocused
                ? "border-blue-500/60 shadow-[inset_0_0_0_1px_rgba(59,130,246,0.3),0_0_20px_-4px_rgba(59,130,246,0.2)] bg-zinc-950/70"
                : "border-white/10 hover:border-white/20",
            className
          )}
        >
          <input
            id={inputId}
            ref={ref}
            value={value}
            defaultValue={defaultValue}
            onChange={(e) => {
              setHasVal(e.target.value.length > 0);
              onChange?.(e);
            }}
            onFocus={(e) => {
              setIsFocused(true);
              onFocus?.(e);
            }}
            onBlur={(e) => {
              setIsFocused(false);
              setHasVal(e.target.value.length > 0);
              onBlur?.(e);
            }}
            className="peer w-full bg-transparent pt-3.5 text-sm font-normal text-zinc-100 placeholder-transparent outline-none autofill:bg-transparent"
            placeholder={label}
            {...props}
          />
          <label
            htmlFor={inputId}
            className={cn(
              "pointer-events-none absolute left-3.5 font-sans transition-all duration-150 ease-out select-none",
              isFloating
                ? "top-1.5 text-[10px] font-medium tracking-wide text-blue-400"
                : "top-3.5 text-xs text-zinc-500 group-hover:text-zinc-400"
            )}
          >
            {label}
          </label>
        </div>

        {error && (
          <p className="mt-1.5 px-1 font-mono text-[11px] text-red-400" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }
);

FloatingInput.displayName = "FloatingInput";
