import { cn } from "@/lib/utils";
import type { Signal } from "./surface";

/**
 * The landing page's one section-header primitive.
 *
 * The page had two drifting problems here. The eyebrow label was set in the
 * headline's type scale in one section and in the label's in nine others, and
 * the label itself was authored as an `<h2>` in one section and a `<span>` in
 * the rest. Both are structural mistakes, so they are fixed structurally: the
 * label can only ever be a `<p>`, the headline can only ever be an `<h2>`.
 *
 * Strings are passed in, never authored here — the page copy is frozen.
 */
export interface SectionHeaderProps {
  /**
   * Mono label above the headline. Omitted by the one section that has no
   * label — the page copy is frozen, so it cannot invent one.
   */
  eyebrow?: string;
  /** Optional numeric prefix, the hero's `01` / `02` convention. */
  n?: string;
  title: React.ReactNode;
  /** Optional supporting sentence. */
  lede?: React.ReactNode;
  align?: "left" | "center";
  tone?: "neutral" | Signal;
  className?: string;
}

const TONE: Record<"neutral" | Signal, string> = {
  neutral: "text-white/40",
  amber: "text-signal-amber",
  emerald: "text-signal-emerald",
  red: "text-signal-red",
  indigo: "text-signal-indigo",
};

export function SectionHeader({
  eyebrow,
  n,
  title,
  lede,
  align = "left",
  tone = "neutral",
  className,
}: SectionHeaderProps) {
  return (
    <div className={cn("max-w-2xl", align === "center" && "mx-auto text-center", className)}>
      {eyebrow ? (
        <p className={cn("font-mono text-eyebrow tracking-[0.15em] uppercase", TONE[tone])}>
          {n ? <span className="mr-3 text-signal-amber">{n}</span> : null}
          {eyebrow}
        </p>
      ) : null}
      <h2
        className={cn(
          "text-title font-light tracking-[-0.02em] leading-[1.08] text-balance text-white",
          eyebrow ? "mt-6" : null
        )}
      >
        {title}
      </h2>
      {lede ? (
        <p className="mt-6 text-lede leading-relaxed text-pretty text-white/50">{lede}</p>
      ) : null}
    </div>
  );
}
