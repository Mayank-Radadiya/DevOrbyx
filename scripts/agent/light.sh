#!/usr/bin/env bash
# Runs one memory-hungry check at a time across every worktree on this machine.
# Usage: scripts/agent/light.sh <command> [args...]
set -euo pipefail

if [ "$#" -eq 0 ]; then
  echo "usage: $0 <command> [args...]" >&2
  exit 64
fi

# Full builds belong in CI. The owner can override with ALLOW_BUILD=yes.
case " $* " in
  *" build "*)
    if [ "${ALLOW_BUILD:-}" != "yes" ]; then
      echo "blocked: full builds run in GitHub Actions" >&2
      exit 65
    fi
    ;;
esac

# Cap the Node heap so a single check cannot take over an 8 GB machine.
export NODE_OPTIONS="${NODE_OPTIONS:-} --max-old-space-size=${AGENT_NODE_MB:-2048}"

# The kernel releases this lock when the process exits, so it can never go stale.
exec perl -MFcntl=:flock -e '
  open(my $lock, ">>", "/tmp/agent-light.lock") or die "lock: $!\n";
  unless (flock($lock, LOCK_EX | LOCK_NB)) {
    print STDERR "waiting for another agent to finish its check...\n";
    flock($lock, LOCK_EX) or die "lock: $!\n";
  }
  my $status = system { $ARGV[0] } @ARGV;
  exit 127 if $status == -1;
  exit(($status & 127) ? 128 + ($status & 127) : $status >> 8);
' -- nice -n 10 "$@"
