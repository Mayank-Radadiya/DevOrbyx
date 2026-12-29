import { FileCode2, GitPullRequest, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";

const REQUIRED_PERMISSIONS = [
  {
    name: "Repository Contents",
    level: "Read & Write",
    purpose:
      "Reads code for analysis and pushes branches/commits for automated AI fixes (matches the GitHub App's registered Contents scope).",
    icon: FileCode2,
  },
  {
    name: "Pull Requests",
    level: "Read & Write",
    purpose:
      "Publishes automated architecture reviews, diff summaries, and targeted fix proposals.",
    icon: GitPullRequest,
  },
  {
    name: "Issues & Discussions",
    level: "Read & Write",
    purpose:
      "Triages bugs, links error traces to files, and coordinates autonomous workflow agents.",
    icon: Sparkles,
  },
  {
    name: "Webhooks",
    level: "Read-only",
    purpose: "Listens for push and PR lifecycle events for zero-delay ingestion triggers.",
    icon: Zap,
  },
];

/** Shows the app's required GitHub scopes and why each is needed. */
export function RepoConnectPermissions({ id, open }: { id: string; open: boolean }) {
  return (
    <div id={id} hidden={!open} className="rounded-xl border border-border bg-background p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-success" />
          Required GitHub App Scopes
        </h2>
        <span className="text-caption text-muted-foreground">Least-privilege security model</span>
      </div>

      <ul className="mt-4 grid gap-x-6 gap-y-4 @xl:grid-cols-2">
        {REQUIRED_PERMISSIONS.map(({ name, level, purpose, icon: Icon }) => (
          <li key={name} className="flex min-w-0 gap-3 border-t border-border pt-3">
            <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-medium">{name}</h3>
                <Badge variant="secondary">{level}</Badge>
              </div>
              <p className="mt-1 max-w-prose text-caption text-muted-foreground">{purpose}</p>
            </div>
          </li>
        ))}
      </ul>

      <p className="mt-4 border-t border-border pt-3 text-caption text-muted-foreground">
        Zero code training on private repositories · SOC2 compliant · Encrypted webhooks
      </p>
    </div>
  );
}
