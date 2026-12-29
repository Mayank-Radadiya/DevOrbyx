"use client";

import { useRef, type ReactNode } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";

/** Brings each evidence panel into emphasis as its step crosses the viewport. */
export function WalkthroughEvidence({ children }: { children: ReactNode }) {
  const evidence = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: evidence,
    offset: ["start end", "start center"],
  });
  const y = useTransform(scrollYProgress, [0, 1], [8, 0]);

  return (
    <div ref={evidence} className="min-w-0">
      <motion.div
        className="min-w-0 motion-reduce:transform-none!"
        style={reduced ? undefined : { y }}
      >
        {children}
      </motion.div>
    </div>
  );
}
