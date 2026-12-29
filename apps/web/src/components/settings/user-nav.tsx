"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import {
  Settings,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  ChevronDown,
  Key,
  HelpCircle,
} from "lucide-react";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { signOutAndRedirect, useSession } from "@/lib/auth-client";
import { FeedbackModal } from "@/components/feedback/feedback-modal";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { cn } from "@/lib/utils";

export interface UserNavProps {
  className?: string;
}

/** Renders the account menu with a consistent avatar during hydration. */
export function UserNav({ className }: UserNavProps) {
  const { data: session } = useSession();
  const isHydrated = useHydrated();
  const [isOpen, setIsOpen] = useState(false);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Another consumer can load the session before this header hydrates.
  const user = isHydrated ? session?.user : undefined;
  const name = user?.name || "Developer";
  const email = user?.email || "";
  const avatarUrl = user?.image || undefined;

  const getInitials = (n: string, e: string): string => {
    if (n && n.trim().length > 0) {
      const parts = n.trim().split(/\s+/);
      if (parts.length >= 2) {
        return (parts[0][0] + parts[1][0]).toUpperCase();
      }
      return n.slice(0, 2).toUpperCase();
    }
    if (e && e.trim().length > 0) {
      return e.slice(0, 2).toUpperCase();
    }
    return "DEV";
  };

  // Close dropdown on outside click or escape
  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const handleSignOut = signOutAndRedirect;

  return (
    <div ref={menuRef} className={cn("relative inline-block text-left", className)}>
      <button
        type="button"
        id="user-nav-trigger"
        data-testid="user-nav-trigger"
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-label="User account menu"
        className="flex items-center gap-2 rounded-full p-0.5 outline-none transition-all hover:ring-2 hover:ring-primary/20 focus-visible:ring-2 focus-visible:ring-primary"
      >
        <Avatar className="size-8 ring-1 ring-border/80">
          {avatarUrl ? <AvatarImage src={avatarUrl} alt={name} /> : null}
          <AvatarFallback className="bg-primary/10 text-primary font-semibold text-xs">
            {getInitials(name, email)}
          </AvatarFallback>
        </Avatar>
        <ChevronDown className="size-3.5 text-muted-foreground hidden sm:inline-block" />
      </button>

      {isOpen && (
        <div
          role="menu"
          aria-orientation="vertical"
          aria-labelledby="user-nav-trigger"
          data-testid="user-nav-dropdown"
          className="absolute right-0 top-full mt-2 z-50 w-64 origin-top-right rounded-xl border border-border/80 bg-popover p-1 text-popover-foreground shadow-xl outline-none animate-in fade-in-0 zoom-in-95 duration-100"
        >
          {/* User Profile Summary */}
          <div className="flex items-center gap-3 p-2.5 border-b border-border/60">
            <Avatar className="size-9 ring-1 ring-primary/20">
              {avatarUrl ? <AvatarImage src={avatarUrl} alt={name} /> : null}
              <AvatarFallback className="bg-primary/15 text-primary font-semibold text-xs">
                {getInitials(name, email)}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="font-semibold text-xs text-foreground truncate">{name}</p>
                <ShieldCheck className="size-3 text-success shrink-0" />
              </div>
              {email && (
                <p className="font-mono text-[11px] text-muted-foreground truncate">{email}</p>
              )}
            </div>
          </div>

          {/* Navigation Links */}
          <div className="py-1">
            <Link
              href="/settings/profile"
              onClick={() => setIsOpen(false)}
              role="menuitem"
              data-testid="nav-profile-settings-link"
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:bg-muted outline-none"
            >
              <Settings className="size-3.5 text-muted-foreground" />
              <span>Personal Settings</span>
            </Link>

            <Link
              href="/settings/tokens"
              onClick={() => setIsOpen(false)}
              role="menuitem"
              data-testid="nav-tokens-settings-link"
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:bg-muted outline-none"
            >
              <Key className="size-3.5 text-muted-foreground" />
              <span>Access Tokens</span>
            </Link>

            <Link
              href="/dashboard"
              onClick={() => setIsOpen(false)}
              role="menuitem"
              data-testid="nav-dashboard-link"
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:bg-muted outline-none"
            >
              <LayoutDashboard className="size-3.5 text-muted-foreground" />
              <span>Organizations &amp; Repos</span>
            </Link>

            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                setIsFeedbackOpen(true);
              }}
              role="menuitem"
              data-testid="nav-feedback-button"
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:bg-muted outline-none"
            >
              <HelpCircle className="size-3.5 text-muted-foreground" />
              <span>Help &amp; Feedback</span>
            </button>
          </div>

          {/* Sign Out Action */}
          <div className="border-t border-border/60 pt-1">
            <button
              type="button"
              onClick={handleSignOut}
              role="menuitem"
              data-testid="nav-sign-out-button"
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 focus-visible:bg-destructive/10 outline-none"
            >
              <LogOut className="size-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}
      <FeedbackModal open={isFeedbackOpen} onOpenChange={setIsFeedbackOpen} />
    </div>
  );
}
