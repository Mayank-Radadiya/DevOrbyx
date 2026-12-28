import {
  isValidElement,
  memo,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import styles from "./chat-markdown.module.css";

/**
 * Task 67 — Markdown renderer for Project Brain chat messages.
 * react-markdown escapes arbitrary HTML by default (no dangerouslySetInnerHTML),
 * remark-gfm enables tables/strikethrough, rehype-highlight tokenizes fenced
 * code blocks via highlight.js.
 */
export const ChatMarkdownRenderer = memo(function ChatMarkdownRenderer({
  content,
}: {
  content: string;
}) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[rehypeHighlight]}
      components={markdownComponents}
    >
      {content}
    </ReactMarkdown>
  );
});

const markdownComponents: Components = {
  pre(preProps) {
    const { children } = preProps;
    return (
      <CodeBlock language={extractLanguage(children)} code={extractText(children)}>
        {children}
      </CodeBlock>
    );
  },
  code({
    className,
    children,
    // Strip react-markdown's hast `node` prop so it never reaches the DOM
    node: _node,
    ...props
  }: ComponentPropsWithoutRef<"code"> & { node?: unknown }) {
    // Block code (inside our custom <pre>) carries hljs/language-* classes from
    // rehype-highlight and must pass through untouched to preserve tokens.
    if (/language-|\bhljs\b/.test(className ?? "")) {
      return (
        <code className={className} {...props}>
          {children}
        </code>
      );
    }
    return (
      <code
        className="rounded-sm border border-border bg-surface px-1 py-0.5 font-mono text-[0.85em]"
        {...props}
      >
        {children}
      </code>
    );
  },
  p: ({ children }) => <p className="leading-relaxed [&:not(:first-child)]:mt-2">{children}</p>,
  // Keep rendered replies subordinate to the page heading.
  h1: ({ children }) => <h2 className="mt-4 mb-2 text-lg font-semibold first:mt-0">{children}</h2>,
  h2: ({ children }) => (
    <h3 className="mt-4 mb-2 text-base font-semibold first:mt-0">{children}</h3>
  ),
  h3: ({ children }) => (
    <h4 className="mt-3 mb-1.5 text-sm font-semibold first:mt-0">{children}</h4>
  ),
  h4: ({ children }) => <h5 className="my-2 text-sm font-semibold">{children}</h5>,
  h5: ({ children }) => <h6 className="my-2 text-sm font-semibold">{children}</h6>,
  h6: ({ children }) => <p className="my-2 text-sm font-semibold">{children}</p>,
  ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>,
  a: ({ children, href }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="rounded-sm text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {children}
    </a>
  ),
  blockquote: ({ children }) => (
    <blockquote className="border-border text-muted-foreground my-2 border-l-2 pl-3 italic">
      {children}
    </blockquote>
  ),
  table: ({ children }) => (
    <div
      role="region"
      aria-label="Markdown table"
      tabIndex={0}
      className="my-3 overflow-x-auto rounded-md border border-border outline-hidden focus-visible:inset-ring-2 focus-visible:inset-ring-ring"
    >
      <table className="w-full border-collapse text-xs">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border-border bg-surface border px-2.5 py-1.5 text-left font-medium">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border-border border px-2.5 py-1.5 align-top">{children}</td>
  ),
};

function extractLanguage(children: ReactNode): string | null {
  if (!isValidElement(children)) return null;
  const className = (children.props as { className?: string }).className;
  const match = /language-([\w#+.-]+)/.exec(className ?? "");
  return match ? match[1] : null;
}

function extractText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return "";
}

function CodeBlock({
  language,
  code,
  children,
}: {
  language: string | null;
  code: string;
  children: ReactNode;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard?.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="my-3 rounded-[var(--radius-panel)] border border-border bg-background">
      <div className="flex items-center justify-between gap-2 rounded-t-[var(--radius-panel)] border-b border-border bg-surface px-3 py-1">
        <span className="min-w-0 font-mono text-xs wrap-anywhere text-muted-foreground">
          {language ?? "code"}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={handleCopy}
          aria-label={copied ? "Copied" : "Copy code"}
        >
          {copied ? (
            <Check aria-hidden="true" className="text-success size-3" />
          ) : (
            <Copy aria-hidden="true" className="text-muted-foreground size-3" />
          )}
        </Button>
      </div>
      <pre
        tabIndex={0}
        aria-label="Code block"
        className={`${styles.codeBlock} overflow-x-auto rounded-b-[var(--radius-panel)] p-3 font-mono text-xs leading-relaxed text-foreground outline-hidden focus-visible:inset-ring-2 focus-visible:inset-ring-ring`}
      >
        {children}
      </pre>
    </div>
  );
}
