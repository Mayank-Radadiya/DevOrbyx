"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface NewChatButtonProps {
  orgId: string;
  slug: string;
  repoId: string;
  variant?: "default" | "outline" | "secondary";
  size?: "default" | "sm";
  className?: string;
}

/**
 * Creates a chat session for this repo and navigates into it.
 * All chats are forced through sessions — there is no sessionless chat.
 */
export function NewChatButton({
  orgId,
  slug,
  repoId,
  variant = "default",
  size = "sm",
  className,
}: NewChatButtonProps) {
  const router = useRouter();
  const [error, setError] = useState(false);
  const [creating, setCreating] = useState(false);
  const [navigating, startNavigation] = useTransition();
  const pending = creating || navigating;

  const createSession = async () => {
    setError(false);
    setCreating(true);
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/chat/sessions`, {
        method: "POST",
      });
      if (!res.ok) throw new Error("Failed to create chat session");
      const { session } = (await res.json()) as { session: { id: string } };
      startNavigation(() => {
        router.push(`/dashboard/${slug}/repos/${repoId}/chat/${session.id}`);
      });
    } catch {
      setError(true);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="grid justify-items-start gap-1">
      <Button
        type="button"
        variant={variant}
        size={size}
        className={className}
        onClick={() => void createSession()}
        disabled={pending}
        aria-label="Start new chat"
      >
        {pending ? (
          <Loader2
            className="size-3.5 animate-spin motion-reduce:animate-none"
            aria-hidden="true"
          />
        ) : (
          <Plus className="size-3.5" aria-hidden="true" />
        )}
        <span>{pending ? "Starting…" : "New chat"}</span>
      </Button>
      {error && (
        <p role="alert" className="text-caption text-danger">
          Couldn’t start chat. Try again.
        </p>
      )}
    </div>
  );
}
