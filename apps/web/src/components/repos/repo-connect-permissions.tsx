import { AnimatePresence, motion } from "motion/react";
import { FileCode2, GitPullRequest, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { EASE_OUT_EXPO } from "./repo-connect-motion";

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
    <AnimatePresence>
      {open && (
        <motion.div
          id={id}
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.25, ease: EASE_OUT_EXPO }}
          className="overflow-hidden"
        >
          <div className="mt-4 rounded-2xl border border-zinc-200/70 bg-zinc-50/60 p-4 dark:border-white/8 dark:bg-white/2">
            <div className="flex items-center justify-between mb-3 pb-2 border-b border-zinc-200/50 dark:border-white/5">
              <span className="text-[11px] font-semibold text-zinc-900 dark:text-zinc-200 uppercase tracking-wider flex items-center gap-1.5">
                <ShieldCheck className="size-3.5 text-emerald-500" />
                Required GitHub App Scopes
              </span>
              <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                Least-privilege security model
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {REQUIRED_PERMISSIONS.map((perm) => {
                const Icon = perm.icon;
                return (
                  <div
                    key={perm.name}
                    className="flex gap-3 rounded-xl border border-zinc-200/60 bg-white/80 p-3 shadow-2xs dark:border-white/6 dark:bg-[#0a0b10]/60"
                  >
                    <div className="flex size-7 items-center justify-center rounded-lg border border-blue-500/20 bg-blue-500/10 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5">
                      <Icon className="size-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {perm.name}
                        </span>
                        <span className="font-mono text-[9px] text-zinc-600 dark:text-zinc-400 rounded-md border border-zinc-200/60 bg-zinc-100 px-1.5 py-0.5 dark:border-white/10 dark:bg-white/5">
                          {perm.level}
                        </span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                        {perm.purpose}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-3 flex items-center gap-2 pt-2 border-t border-zinc-200/40 text-[10px] text-zinc-500 dark:border-white/5 dark:text-zinc-400">
              <span className="size-1.5 rounded-full bg-emerald-500 inline-block shrink-0" />
              <span>
                Zero code training on private repositories · SOC2 compliant · Encrypted webhooks
              </span>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
