"use client";

import { useRef } from "react";
import { useInView, useReducedMotion } from "motion/react";
import { EASE_OUT } from "@/lib/ease";

/**
 * The landing page's scroll-in system, in one place.
 *
 * Nine sections used to each hand-roll the same twelve lines — a ref, a
 * `useInView`, a `useReducedMotion`, and an `enter(i)` factory — in four
 * slightly different variants. They had drifted (two different viewport
 * margins, three different offsets) and, because every section used the same
 * 0.7s / 24px / 6px blur / 0.08s stagger, the page announced itself as a
 * metronome no matter how the sections were arranged underneath it.
 *
 * `enter` is returned as props to spread on a `motion.*`, and the same `ref`
 * doubles as the trigger for whatever else a section animates off-screen. A
 * section needs one call, not two.
 */

type Preset = "statement" | "dense" | "sequence";

const PRESETS: Record<Preset, { y: number; blur: boolean; duration: number; stagger: number }> = {
  // One idea on a lot of air, so it arrives slowly and out of focus. The delay
  // reads as weight rather than lag.
  statement: { y: 32, blur: true, duration: 0.9, stagger: 0.08 },
  // Technical grids land fast and sharp. A 0.9s blur across a bento of seven
  // cards makes the whole section feel like a slideshow.
  dense: { y: 16, blur: false, duration: 0.6, stagger: 0.06 },
  // The governance spine already spends the section's drama on its rail; these
  // cards only need to have arrived by the time the sweep reaches them.
  sequence: { y: 14, blur: false, duration: 0.6, stagger: 0.06 },
};

export function useSectionEnter<T extends HTMLElement = HTMLElement>(preset: Preset = "dense") {
  // One trigger point for the whole page. Two sections used to differ by 20px,
  // which was drift rather than intent.
  const ref = useRef<T | null>(null);
  const inView = useInView(ref, { once: true, margin: "-120px" });
  const reducedMotion = useReducedMotion();
  const { y, blur, duration, stagger } = PRESETS[preset];

  const enter = (i: number) => {
    if (reducedMotion) return {};
    const from = blur ? { opacity: 0, y, filter: "blur(6px)" } : { opacity: 0, y };
    const to = blur ? { opacity: 1, y: 0, filter: "blur(0px)" } : { opacity: 1, y: 0 };
    return {
      initial: from,
      animate: inView ? to : from,
      // Capped so a seven-item list does not take half a second to settle.
      transition: { duration, ease: EASE_OUT, delay: Math.min(i, 6) * stagger },
    };
  };

  return { ref, inView, reducedMotion, enter };
}
