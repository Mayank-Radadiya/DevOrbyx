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

/**
 * Task 67 — Markdown renderer for Project Brain chat messages.
 * react-markdown escapes arbitrary HTML by default (no dangerouslySetInnerHTML),
 * remark-gfm enables tables/strikethrough, rehype-highlight tokenizes fenced
 * code blocks via highlight.js (theme imported in globals.css).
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
        className="rounded-sm border border-border/40 bg-muted px-1 py-0.5 font-mono text-[0.85em]"
        {...props}
      >
        {children}
      </code>
    );
  },
  p: ({ children }) => <p className="leading-relaxed [&:not(:first-child)]:mt-2">{children}</p>,
  h1: ({ children }) => <h1 className="mt-4 mb-2 text-lg font-semibold first:mt-0">{children}</h1>,
  h2: ({ children }) => (
    <h2 className="mt-4 mb-2 text-base font-semibold first:mt-0">{children}</h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-3 mb-1.5 text-sm font-semibold first:mt-0">{children}</h3>
  ),
  ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>,
  a: ({ children, href }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-primary underline underline-offset-2"
    >
      {children}
    </a>
  ),
  blockquote: ({ children }) => (
    <blockquote className="border-border/60 text-muted-foreground my-2 border-l-2 pl-3 italic">
      {children}
    </blockquote>
  ),
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto rounded-md border border-border/60">
      <table className="w-full border-collapse text-xs">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border-border/60 bg-muted/50 border px-2.5 py-1.5 text-left font-medium">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border-border/60 border px-2.5 py-1.5 align-top">{children}</td>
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
    <div className="my-3 overflow-hidden rounded-md border border-border/60">
      <div className="flex items-center justify-between bg-muted/70 px-3 py-1">
        <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
          {language ?? "code"}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="hover:bg-muted size-5"
          onClick={handleCopy}
          aria-label={copied ? "Copied" : "Copy code"}
        >
          {copied ? (
            <Check className="text-success size-3" />
          ) : (
            <Copy className="text-muted-foreground size-3" />
          )}
        </Button>
      </div>
      {/* Matches the github-dark .hljs canvas so padding areas stay seamless */}
      <pre className="overflow-x-auto bg-[#0d1117] p-3 font-mono text-xs leading-relaxed">
        {children}
      </pre>
    </div>
  );
}
