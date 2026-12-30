"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

const fixtures: Readonly<Record<string, { value: string; verdict: string }>> = {
  "safe-change": { value: "safe", verdict: "Safe change. PR created." },
  "no-go-zone": { value: "scope", verdict: "No-Go Zone. Blocked by a No-Go Zone." },
  "over-budget": { value: "budget", verdict: "Over budget. Paused at the monthly cap." },
  "diff-drift": { value: "drift", verdict: "Diff drift. Blocked by diff drift." },
};

/** Selects the existing simulation radio and waits for its final announcement. */
export function PreviewSimulation({ state, children }: { state: string; children: ReactNode }) {
  const wrapper = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const root = wrapper.current;
    const fixture = fixtures[state];
    if (!root || !fixture) return;
    const radio = root.querySelector<HTMLInputElement>(`input[type="radio"][value="${fixture.value}"]`);
    if (!radio) return;

    const check = () => {
      if (root.querySelector('[role="status"]')?.textContent === fixture.verdict) {
        setReady(true);
        observer.disconnect();
      }
    };
    const observer = new MutationObserver(check);
    observer.observe(root, { childList: true, characterData: true, subtree: true });
    if (!radio.checked) radio.click();
    check();
    return () => observer.disconnect();
  }, [state]);

  return <div ref={wrapper} data-preview-pending={ready ? undefined : "true"}>{children}</div>;
}
