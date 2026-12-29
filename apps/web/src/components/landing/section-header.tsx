import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface SectionHeaderProps {
  id?: string;
  title: ReactNode;
  lede?: ReactNode;
  className?: string;
}

/** Gives each landing section a consistent heading and reading measure. */
export function SectionHeader({ id, title, lede, className }: SectionHeaderProps) {
  return (
    <div className={cn("max-w-2xl", className)}>
      <h2
        id={id}
        className="text-title font-medium tracking-tight text-balance text-text md:text-display md:tracking-display"
      >
        {title}
      </h2>
      {lede && <p className="mt-2 text-body text-pretty text-text-muted">{lede}</p>}
    </div>
  );
}
