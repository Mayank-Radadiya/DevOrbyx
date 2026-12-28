interface AdminPageHeadingProps {
  title: string;
  description?: string;
}

/** Gives admin pages a consistent title and introductory description. */
export function AdminPageHeading({ title, description }: AdminPageHeadingProps) {
  return (
    <div className="space-y-2 border-b border-border pb-4">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-display">{title}</h1>
      {description && <p className="max-w-prose text-sm text-muted-foreground">{description}</p>}
    </div>
  );
}
