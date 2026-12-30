"use client";
// beui.dev/components/motion/tooltip

import { AnimatePresence, motion, useReducedMotion, type Variants } from "motion/react";
import {
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useHoverCapable } from "@/lib/hooks/use-hover-capable";
import { cn } from "@/lib/utils";

type Side = "top" | "right" | "bottom" | "left";

export interface TooltipProps {
  content?: ReactNode;
  children?: ReactNode;
  side?: Side;
  /** Delay before showing (ms). Default 120. */
  delay?: number;
  className?: string;
  /** Classes for the outer wrapper span. Use to fix baseline / fill parent. */
  wrapperClassName?: string;
}

export function TooltipProvider({ children }: { children?: ReactNode }) {
  return <>{children}</>;
}

export function TooltipTrigger({
  children,
  asChild: _asChild,
}: {
  children?: ReactNode;
  asChild?: boolean;
}) {
  return <>{children}</>;
}

export function TooltipContent({
  children,
  className,
  side: _side,
}: {
  children?: ReactNode;
  className?: string;
  side?: Side;
}) {
  return <div className={className}>{children}</div>;
}

// Gap between trigger and tooltip, in px.
const GAP = 8;

// Centering transform for the fixed-positioned anchor point, per side.
const anchorTransform: Record<Side, string> = {
  top: "translate(-50%, -100%)",
  bottom: "translate(-50%, 0)",
  left: "translate(-100%, -50%)",
  right: "translate(0, -50%)",
};

const transformOrigin: Record<Side, string> = {
  top: "center bottom",
  bottom: "center top",
  left: "right center",
  right: "left center",
};

// Offset is in the direction *away* from the trigger — content originates near
// the trigger and rises into resting position.
const offsetFrom: Record<Side, { x?: number; y?: number }> = {
  top: { y: 8 },
  bottom: { y: -8 },
  left: { x: 8 },
  right: { x: -8 },
};

function buildVariants(side: Side): Variants {
  const offset = offsetFrom[side];
  return {
    initial: { opacity: 0, ...offset },
    animate: {
      opacity: 1,
      x: 0,
      y: 0,
      transition: { duration: 0.16, ease: [0.2, 0, 0, 1] },
    },
    exit: {
      opacity: 0,
      ...offset,
      transition: { duration: 0.16, ease: [0.4, 0, 1, 1] },
    },
  };
}

const REDUCED_VARIANTS: Variants = {
  initial: { opacity: 1 },
  animate: { opacity: 1 },
  exit: { opacity: 0, transition: { duration: 0 } },
};

// Once any tooltip has just closed, neighbouring tooltips open without the
// initial delay — moving along a toolbar feels instant after the first one.
const WARM_WINDOW_MS = 300;
let lastHiddenAt = 0;

/** Positions an accessible description beside its trigger. */
export function Tooltip({
  content: directContent,
  children,
  side = "top",
  delay = 120,
  className,
  wrapperClassName,
}: TooltipProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const id = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  const canHover = useHoverCapable();

  let resolvedContent = directContent;
  let resolvedTriggerElement: ReactElement<Record<string, unknown>> | null = null;

  if (Array.isArray(children)) {
    for (const child of children) {
      if (isValidElement<{ side?: Side; children?: ReactNode }>(child)) {
        if (child.type === TooltipContent || child.props.side !== undefined) {
          resolvedContent = child.props.children;
        } else if (child.type === TooltipTrigger) {
          const triggerChild = child.props.children;
          if (isValidElement(triggerChild)) {
            resolvedTriggerElement = triggerChild as ReactElement<Record<string, unknown>>;
          }
        } else {
          resolvedTriggerElement = child as ReactElement<Record<string, unknown>>;
        }
      }
    }
  } else if (isValidElement(children)) {
    resolvedTriggerElement = children as ReactElement<Record<string, unknown>>;
  }

  // Anchor point in viewport coords, on the edge of the trigger facing `side`.
  // Position:fixed means these viewport coords place the tooltip directly, so
  // it escapes every ancestor's stacking context and overflow.
  const place = useCallback(() => {
    const el = anchorRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const point: Record<Side, { top: number; left: number }> = {
      top: { top: r.top - GAP, left: cx },
      bottom: { top: r.bottom + GAP, left: cx },
      left: { top: cy, left: r.left - GAP },
      right: { top: cy, left: r.right + GAP },
    };
    setCoords(point[side]);
  }, [side]);

  const show = useCallback(() => {
    if (!canHover) return;
    if (timer.current) clearTimeout(timer.current);
    const warm = Date.now() - lastHiddenAt < WARM_WINDOW_MS;
    timer.current = setTimeout(
      () => {
        place();
        setOpen(true);
      },
      warm ? 0 : delay
    );
  }, [canHover, delay, place]);

  const hide = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (open) lastHiddenAt = Date.now();
    setOpen(false);
  }, [open]);

  // Keep the tooltip pinned to the trigger while it's open and the page scrolls
  // or resizes (fixed coords are viewport-relative).
  useEffect(() => {
    if (!open) return;
    const onMove = () => place();
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open, place]);

  const variants = useMemo(() => (reduce ? REDUCED_VARIANTS : buildVariants(side)), [reduce, side]);

  // A trigger passed by a Server Component can be opaque until the client resolves it.
  const trigger = resolvedTriggerElement
    ? cloneElement(resolvedTriggerElement, {
        onMouseEnter: show,
        onMouseLeave: hide,
        onFocus: show,
        onBlur: hide,
        ...(open && coords ? { "aria-describedby": id } : {}),
      })
    : children;

  return (
    <>
      <span ref={anchorRef} className={cn("relative inline-flex align-middle", wrapperClassName)}>
        {trigger}
      </span>
      {typeof document !== "undefined"
        ? createPortal(
            <AnimatePresence>
              {open && coords ? (
                <span
                  aria-hidden
                  className="pointer-events-none fixed z-9999"
                  style={{
                    top: coords.top,
                    left: coords.left,
                    transform: anchorTransform[side],
                  }}
                >
                  <motion.span
                    id={id}
                    role="tooltip"
                    variants={variants}
                    initial="initial"
                    animate="animate"
                    exit="exit"
                    style={{ transformOrigin: transformOrigin[side] }}
                    className={cn(
                      "block whitespace-nowrap rounded-lg border border-hairline bg-surface-raised px-2.5 py-1 text-xs font-medium text-foreground shadow-[var(--shadow-float)]",
                      className
                    )}
                  >
                    {resolvedContent}
                  </motion.span>
                </span>
              ) : null}
            </AnimatePresence>,
            document.body
          )
        : null}
    </>
  );
}
