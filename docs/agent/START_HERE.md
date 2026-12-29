# Start here

1. Update Orca and Codex CLI. In Terminal run `gh auth login`.
2. Unzip into your repo without overwriting anything:
   `unzip -n devorbyx-agent-kit.zip -d /path/to/DevOrbyx`
   If you already have `AGENTS.md` or `docs/DESIGN.md`, yours is kept: unzip the kit elsewhere and merge the two by hand.
3. In Orca settings:
   - Set **Nested worker depth** to **1**, so workers cannot start more workers.
   - Turn on orchestration under Experimental, if your version shows that switch.
   - Optional, read the account warning first: **AI Provider Accounts > Switch accounts automatically**.
4. In Codex, use the workspace-write sandbox with Auto-review. Do not use full access. Trust the project folder when asked, so `.codex/rules` load.
5. On GitHub, add branch protection to `main` if your plan allows it for this repo.
6. Plug the Mac in and run `caffeinate -i` in a spare Terminal window so it does not sleep.
7. Fill in "Owner input" in `docs/agent/ORCA_PROMPT.md`. Then start a Codex agent in Orca at the repo root and send:
   `Read docs/agent/ORCA_PROMPT.md and follow it.`
8. Read the plan it shows you, change what you like, then approve it.

After any interruption, send:
`Read docs/agent/STATE.md and docs/agent/ORCA_PROMPT.md, then continue.`
