"use client";

import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
} from "motion/react";
import { useCallback } from "react";
import { cn } from "@/lib/utils";

export function HeroBackground({ className }: { className?: string }) {
  const reduce = useReducedMotion();
  const mx = useMotionValue(0.5);
  const my = useMotionValue(0.35);
  const sx = useSpring(mx, { stiffness: 80, damping: 22, mass: 0.8 });
  const sy = useSpring(my, { stiffness: 80, damping: 22, mass: 0.8 });

  // Cursor spotlight — tight, precise, premium feel
  const spotlight = useMotionTemplate`radial-gradient(520px circle at calc(${sx} * 100%) calc(${sy} * 100%), oklch(0.6315 0.1974 263.2789 / 0.07), transparent 65%)`;

  const onMove = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (reduce) return;
      const r = e.currentTarget.getBoundingClientRect();
      mx.set((e.clientX - r.left) / r.width);
      my.set((e.clientY - r.top) / r.height);
    },
    [mx, my, reduce]
  );

  return (
    <div
      aria-hidden
      onMouseMove={onMove}
      className={cn(
        "pointer-events-none absolute inset-0 overflow-hidden",
        className
      )}
    >
      {/* Ambient orb — top right, blue-indigo */}
      <div className="hero-orb-primary absolute" />

      {/* Secondary orb — bottom left, subtle violet accent */}
      <div className="hero-orb-secondary absolute" />

      {/* Fine dot-grid, masked to center */}
      <div className="hero-dotgrid absolute inset-0" />

      {/* Hairline rule grid on top — governance aesthetic */}
      <div className="hero-grid absolute inset-0" />

      {/* Cursor spotlight */}
      {!reduce && (
        <motion.div
          className="hero-spotlight absolute inset-0 hidden [@media(pointer:fine)]:block"
          style={{ background: spotlight }}
        />
      )}

      {/* Film grain — keeps it from feeling too digital */}
      <div className="signin-noise absolute inset-0" style={{ opacity: 0.04 }} />

      {/* Bottom vignette — content fades into page bg */}
      <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-background to-transparent" />

      {/* Left edge fade */}
      <div className="absolute inset-y-0 left-0 w-32 bg-gradient-to-r from-background/60 to-transparent" />
    </div>
  );
}
