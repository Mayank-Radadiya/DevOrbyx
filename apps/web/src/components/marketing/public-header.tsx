"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { ThemeToggle } from "@/components/motion/theme-toggle";
import { buttonVariants } from "@/components/ui/button";
import { useSession } from "@/lib/auth-client";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { cn } from "@/lib/utils";
import { PublicBrand, publicFocus, publicLinks } from "./public-footer";

const navLink = cn(
  "flex min-h-(--target) items-center rounded-md px-2 text-caption font-medium text-text-muted hover:bg-surface-hover hover:text-text",
  publicFocus
);
const iconControl = cn(
  "inline-flex size-(--target) shrink-0 items-center justify-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text",
  publicFocus
);

function AccountLinks({
  pending,
  authenticated,
  onNavigate,
}: {
  pending: boolean;
  authenticated: boolean;
  onNavigate?: () => void;
}) {
  if (pending) {
    return <div aria-hidden="true" className="h-8 w-28 animate-pulse rounded-md bg-surface motion-reduce:animate-none" />;
  }

  if (authenticated) {
    return (
      <Link href="/dashboard" onClick={onNavigate} className={cn(buttonVariants({ size: "sm" }), "min-h-(--target)")}>
        Dashboard
      </Link>
    );
  }

  return (
    <>
      <Link href="/sign-in" onClick={onNavigate} className={navLink}>Sign in</Link>
      <Link href="/sign-in" onClick={onNavigate} className={cn(buttonVariants({ size: "sm" }), "min-h-(--target)")}>
        Start building
      </Link>
    </>
  );
}

/** Shows the public navigation and session action with a compact mobile disclosure. */
export function PublicHeader({ className }: { className?: string }) {
  const { data: session, isPending } = useSession();
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const headerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);
  const account = { pending: hydrated && isPending, authenticated: Boolean(hydrated && session?.user) };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !headerRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  return (
    <header
      ref={headerRef}
      data-testid="marketing-header"
      className={cn("sticky top-0 z-50 h-14 border-b border-hairline bg-bg text-text", className)}
    >
      <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 xl:px-8">
        <PublicBrand />
        <nav aria-label="Main navigation" className="hidden items-center gap-1 lg:flex">
          {publicLinks.map(({ href, label }) => <Link key={href} href={href} className={navLink}>{label}</Link>)}
        </nav>
        <div className="hidden shrink-0 items-center gap-2 lg:flex">
          <ThemeToggle className={iconControl} iconClassName="size-4" />
          <AccountLinks {...account} />
        </div>
        <div className="flex shrink-0 items-center gap-1 lg:hidden">
          <ThemeToggle className={iconControl} iconClassName="size-4" />
          <button
            ref={triggerRef}
            type="button"
            onClick={() => setOpen((current) => !current)}
            className={iconControl}
            aria-controls={menuId}
            aria-expanded={open}
            aria-label={open ? "Close menu" : "Open menu"}
          >
            {open ? <X aria-hidden="true" className="size-4" /> : <Menu aria-hidden="true" className="size-4" />}
          </button>
        </div>
      </div>
      <div
        id={menuId}
        hidden={!open}
        className="absolute inset-x-0 top-full max-h-[calc(100dvh-3.5rem)] overflow-y-auto overscroll-contain border-b border-hairline bg-panel px-4 py-3 shadow-[var(--shadow-float)] lg:hidden"
      >
        {open && (
          <>
            <nav aria-label="Mobile navigation" className="grid gap-1">
              {publicLinks.map(({ href, label }) => (
                <Link key={href} href={href} onClick={close} className={navLink}>{label}</Link>
              ))}
            </nav>
            <div className="mt-2 flex items-center gap-2 border-t border-hairline pt-3">
              <AccountLinks {...account} onNavigate={close} />
            </div>
          </>
        )}
      </div>
    </header>
  );
}
