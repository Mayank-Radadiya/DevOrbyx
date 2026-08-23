"use client";

import type React from "react";
import { Toaster as SonnerToaster, toast as sonnerToast } from "sonner";

type ToastType = "error" | "info" | "loading" | "success" | "warning";

export interface ToastAddOptions {
  title?: string;
  description?: string;
  type?: ToastType;
}

const TYPE_METHODS = {
  error: sonnerToast.error,
  info: sonnerToast.info,
  loading: sonnerToast.loading,
  success: sonnerToast.success,
  warning: sonnerToast.warning,
} as const;

/**
 * Sonner-backed toast manager. Keeps the previous `toastManager.add({title,
 * description, type})` call signature so the 18 consumer files stay untouched.
 */
export const toastManager = {
  add({ title, description, type }: ToastAddOptions): string {
    if (type && type in TYPE_METHODS) {
      return String(TYPE_METHODS[type](title ?? "", { description }));
    }
    return String(sonnerToast(title ?? "", { description }));
  },
};

export function ToastProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <>
      {children}
      <SonnerToaster closeButton richColors />
    </>
  );
}
