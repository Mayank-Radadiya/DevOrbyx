"use client";

import type React from "react";
import { Toaster as SonnerToaster, toast as sonnerToast } from "sonner";

type ToastType = "error" | "info" | "loading" | "success" | "warning";

export interface ToastAddOptions {
  title?: string;
  description?: React.ReactNode | string;
  type?: ToastType;
  action?: {
    label: string;
    onClick: () => void;
  };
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
 * description, type, action})` call signature so existing consumer files stay untouched.
 */
export const toastManager = {
  add({ title, description, type, action }: ToastAddOptions): string {
    const opts = { description, action };
    if (type && type in TYPE_METHODS) {
      return String(TYPE_METHODS[type](title ?? "", opts));
    }
    return String(sonnerToast(title ?? "", opts));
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
