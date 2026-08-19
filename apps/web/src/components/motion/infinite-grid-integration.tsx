"use client";

import { useState, useRef, useEffect, useId, FC, ReactNode } from "react";
import {
  motion,
  useAnimationFrame,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  MotionValue,
} from "motion/react";
import { Moon, Settings2, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

export interface GridPatternProps {
  id?: string;
  offsetX: number | MotionValue<number>;
  offsetY: number | MotionValue<number>;
  size: number;
  className?: string;
  strokeClassName?: string;
}

export const GridPattern = ({
  id,
  offsetX,
  offsetY,
  size,
  className,
  strokeClassName = "text-white/10",
}: GridPatternProps) => {
  const generatedId = useId();
  const patternId = id || `infinite-grid-${generatedId}`;

  return (
    <svg className={cn("h-full w-full", className)} aria-hidden="true">
      <defs>
        <motion.pattern
          id={patternId}
          width={size}
          height={size}
          patternUnits="userSpaceOnUse"
          x={offsetX}
          y={offsetY}
        >
          <path
            d={`M ${size} 0 L 0 0 0 ${size}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            className={strokeClassName}
          />
        </motion.pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${patternId})`} />
    </svg>
  );
};

export interface InfiniteGridProps {
  className?: string;
  gridSize?: number;
  speedX?: number;
  speedY?: number;
  spotlightRadius?: number;
  showControls?: boolean;
  children?: ReactNode;
}

export const InfiniteGrid: FC<InfiniteGridProps> = ({
  className,
  gridSize: initialGridSize = 40,
  speedX = 0.4,
  speedY = 0.4,
  spotlightRadius = 500,
  showControls = false,
  children,
}) => {
  const [gridSize, setGridSize] = useState(initialGridSize);
  const containerRef = useRef<HTMLDivElement>(null);
  const shouldReduceMotion = useReducedMotion();

  const mouseX = useMotionValue(-1000);
  const mouseY = useMotionValue(-1000);
  const gridOffsetX = useMotionValue(0);
  const gridOffsetY = useMotionValue(0);

  // Global window mouse listener ensures spotlight tracks cursor smoothly anywhere on screen
  useEffect(() => {
    const handleGlobalMouseMove = (event: MouseEvent) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      mouseX.set(event.clientX - rect.left);
      mouseY.set(event.clientY - rect.top);
    };

    window.addEventListener("mousemove", handleGlobalMouseMove, { passive: true });
    return () => window.removeEventListener("mousemove", handleGlobalMouseMove);
  }, [mouseX, mouseY]);

  // Continuous subtle diagonal drifting animation (paused if reduced motion is requested)
  useAnimationFrame(() => {
    if (shouldReduceMotion) return;

    const currentX = gridOffsetX.get();
    const currentY = gridOffsetY.get();

    gridOffsetX.set((currentX + speedX) % gridSize);
    gridOffsetY.set((currentY + speedY) % gridSize);
  });

  const maskImage = useMotionTemplate`radial-gradient(${spotlightRadius}px circle at ${mouseX}px ${mouseY}px, black, transparent 80%)`;

  return (
    <div
      ref={containerRef}
      className={cn(
        "relative flex h-full w-full flex-col items-center justify-center overflow-hidden",
        className
      )}
    >
      {/* Ambient background grid with subtle baseline visibility */}
      <div className="pointer-events-none absolute inset-0 z-0 opacity-20 dark:opacity-15">
        <GridPattern
          offsetX={gridOffsetX}
          offsetY={gridOffsetY}
          size={gridSize}
          strokeClassName="text-zinc-900/30 dark:text-white/50"
        />
      </div>

      {/* Dynamic Cursor Spotlight Grid Layer */}
      <motion.div
        className="pointer-events-none absolute inset-0 z-0 opacity-100"
        style={{
          maskImage,
          WebkitMaskImage: maskImage,
        }}
      >
        <GridPattern
          offsetX={gridOffsetX}
          offsetY={gridOffsetY}
          size={gridSize}
          strokeClassName="text-blue-600/50 dark:text-blue-400/40"
        />
      </motion.div>

      {/* Optional Interactive Controls */}
      {showControls && (
        <div className="pointer-events-auto absolute right-6 bottom-6 z-30">
          <div className="min-w-48 space-y-2.5 rounded-xl border border-white/10 bg-[#0a0a0c]/85 p-3.5 shadow-2xl backdrop-blur-md">
            <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
              <Settings2 className="h-3.5 w-3.5 text-blue-400" />
              Grid Density
            </div>
            <input
              type="range"
              min="20"
              max="100"
              value={gridSize}
              onChange={(event) => setGridSize(Number(event.target.value))}
              className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-zinc-800 accent-blue-500"
            />
            <div className="flex justify-between font-mono text-[9px] tracking-widest text-zinc-400 uppercase">
              <span>Dense</span>
              <span>Sparse ({gridSize}px)</span>
            </div>
          </div>
        </div>
      )}

      {children}
    </div>
  );
};

export const InfiniteGridIntegration: FC = () => {
  const [isDark, setIsDark] = useState(true);

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  }, [isDark]);

  return (
    <div className="relative w-full min-h-screen bg-background">
      <button
        onClick={() => setIsDark((value) => !value)}
        className="group fixed top-4 right-4 z-50 flex items-center justify-center rounded-full border border-border bg-background/50 p-3 shadow-lg backdrop-blur-sm transition-all hover:scale-110 active:scale-95"
        aria-label="Toggle Theme"
      >
        {isDark ? (
          <Sun className="h-5 w-5 text-yellow-500 transition-transform group-hover:rotate-45" />
        ) : (
          <Moon className="h-5 w-5 text-indigo-500 transition-transform group-hover:-rotate-12" />
        )}
      </button>
      <main className="h-screen w-full">
        <InfiniteGrid showControls />
      </main>
    </div>
  );
};

export default InfiniteGridIntegration;
