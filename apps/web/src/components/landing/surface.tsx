import { cn } from "@/lib/utils";

/**
 * The landing page's one surface primitive.
 *
 * Every card below the hero is the same object: a hairline-edged plane that
 * lifts a coloured hairline along its top edge when you approach it. That
 * affordance lives in the hero's ledger row and was being re-pasted — slightly
 * differently, and once in the wrong colour — into four separate sections.
 * Composing from here keeps it correct once.
 *
 * `signal` is a policy meaning, not a palette choice. See the `--signal-*`
 * tokens in globals.css: emerald means passed/allowed, so nothing decorative
 * may claim it.
 */
export type Signal = "amber" | "emerald" | "red" | "indigo" | "neutral";

const RAIL: Record<Signal, string> = {
  amber: "from-signal-amber/80 via-signal-amber/30 to-transparent",
  emerald: "from-signal-emerald/80 via-signal-emerald/30 to-transparent",
  red: "from-signal-red/80 via-signal-red/30 to-transparent",
  indigo: "from-signal-indigo/80 via-signal-indigo/30 to-transparent",
  neutral: "from-white/40 via-white/15 to-transparent",
};

const TINT: Record<Signal, string> = {
  amber: "border-signal-amber/20 bg-signal-amber/[0.02]",
  emerald: "border-signal-emerald/20 bg-signal-emerald/[0.02]",
  red: "border-signal-red/20 bg-signal-red/[0.02]",
  indigo: "border-signal-indigo/20 bg-signal-indigo/[0.02]",
  neutral: "",
};

export interface SurfaceProps {
  /** Accent for the hover rail and, when `tinted`, the border and fill. */
  signal?: Signal;
  /** Draw the hover rail. Turn off for surfaces that are not a click target. */
  interactive?: boolean;
  /** Give the signal a faint border tint and fill, not just a rail. */
  tinted?: boolean;
  /** Deeper fill for wells and terminal frames. */
  raised?: boolean;
  className?: string;
  children?: React.ReactNode;
}

export function Surface({
  signal = "amber",
  interactive = true,
  tinted = false,
  raised = false,
  className,
  children,
}: SurfaceProps) {
  return (
    <div
      className={cn(
        "group/surface relative overflow-hidden rounded-2xl border border-white/[0.06]",
        raised ? "bg-ink-raised" : "bg-white/[0.02]",
        // A border tint alone is too weak to feel like the card responded.
        // One pixel of lift is enough to read as "this is a thing you can
        // touch"; `.surface-lift` is neutralised under reduced motion in
        // globals.css, which the app-wide duration kill-switch cannot do.
        interactive &&
          "surface-lift hover:-translate-y-0.5 hover:border-white/[0.12] transition-[color,border-color,transform] duration-300 ease-out",
        tinted && TINT[signal],
        className
      )}
    >
      {interactive ? (
        <span
          aria-hidden
          className={cn(
            "absolute inset-x-0 top-0 h-px origin-left scale-x-0 bg-gradient-to-r transition-transform duration-500 ease-out group-hover/surface:scale-x-100",
            RAIL[signal]
          )}
        />
      ) : null}
      {children}
    </div>
  );
}
