import { cn } from "@/lib/utils";

interface SectionHeaderProps {
  eyebrow?: string;
  title: React.ReactNode;
  lede?: React.ReactNode;
  align?: "left" | "center";
  className?: string;
}

/** Gives each landing section a consistent heading and reading measure. */
export function SectionHeader({
  eyebrow,
  title,
  lede,
  align = "left",
  className,
}: SectionHeaderProps) {
  return (
    <div className={cn("max-w-2xl", align === "center" && "mx-auto text-center", className)}>
      {eyebrow && <p className="mb-3 text-caption font-medium text-text-muted">{eyebrow}</p>}
      <h2 className="text-2xl leading-tight font-medium tracking-tight text-balance text-text md:text-display">
        {title}
      </h2>
      {lede && <p className="mt-4 text-base leading-relaxed text-pretty text-text-muted">{lede}</p>}
    </div>
  );
}
