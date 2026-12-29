"use client";

import { memo } from "react";
import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";

const Renderer = dynamic(
  () => import("./chat-markdown-renderer").then((module) => module.ChatMarkdownRenderer),
  {
    loading: () => (
      <Skeleton aria-hidden="true" className="my-1 h-4 w-2/3 motion-reduce:animate-none" />
    ),
  }
);

/** Defers the Markdown parser and syntax highlighter to rendered chat content. */
export const ChatMarkdown = memo(function ChatMarkdown({ content }: { content: string }) {
  return <Renderer content={content} />;
});
