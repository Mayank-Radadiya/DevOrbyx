import { z } from "zod";
import type { DiffEvidenceProps, DiffLine } from "@/components/redesign/diff-evidence";
import type { SnapshotView } from "@/components/runs/context-snapshots";

const conversation = z.array(z.object({ role: z.string(), content: z.string() }));
const command = z.object({
  tool: z.literal("run_command"),
  args: z.object({
    command: z.string().regex(/^git diff(?: (?:--no-color|--cached|--staged|HEAD))*$/),
  }),
});
const successfulDiff = "Observation:\nexit=0\ndiff --git ";

function readJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function readHunks(block: string[]): DiffLine[] {
  const lines: DiffLine[] = [];
  let oldNumber = 0;
  let newNumber = 0;
  let oldRemaining = 0;
  let newRemaining = 0;
  for (const line of block) {
    const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk) {
      if (oldRemaining || newRemaining) return [];
      oldNumber = Number(hunk[1]);
      newNumber = Number(hunk[3]);
      oldRemaining = Number(hunk[2] ?? "1");
      newRemaining = Number(hunk[4] ?? "1");
    } else if (oldRemaining > 0 && line.startsWith("-")) {
      lines.push({ kind: "delete", text: line.slice(1), oldNumber: oldNumber++ });
      oldRemaining--;
    } else if (newRemaining > 0 && line.startsWith("+")) {
      lines.push({ kind: "add", text: line.slice(1), newNumber: newNumber++ });
      newRemaining--;
    } else if (oldRemaining > 0 && newRemaining > 0 && line.startsWith(" ")) {
      lines.push({
        kind: "context",
        text: line.slice(1),
        oldNumber: oldNumber++,
        newNumber: newNumber++,
      });
      oldRemaining--;
      newRemaining--;
    } else if ((oldRemaining || newRemaining) && line !== "\\ No newline at end of file") {
      return [];
    }
  }
  return oldRemaining || newRemaining ? [] : lines;
}

function parseDiff(output: string): DiffEvidenceProps[] {
  return output
    .split(/^diff --git /m)
    .slice(1)
    .flatMap((file) => {
      const block = file.split("\n");
      const header = block.findIndex(
        (line, index) =>
          (line.startsWith("+++ b/") || line === "+++ /dev/null") &&
          block[index - 1]?.startsWith("--- ")
      );
      if (header < 0) return [];
      const filename =
        block[header] === "+++ /dev/null"
          ? block[header - 1].slice("--- a/".length)
          : block[header].slice("+++ b/".length);
      const lines = readHunks(block.slice(header + 1));
      return filename && lines.length
        ? [{ filename: filename.trimEnd(), type: "Sandbox snapshot", lines }]
        : [];
    });
}

/** Reads recorded successful Git diff observations without treating them as the Gate 2 patch. */
export function getSnapshotDiffs(
  snapshots: readonly Pick<SnapshotView, "fullUserPrompt">[]
): DiffEvidenceProps[] {
  for (const snapshot of [...snapshots].reverse()) {
    if (!snapshot.fullUserPrompt.includes(successfulDiff.replaceAll("\n", "\\n"))) continue;
    const messages = conversation.safeParse(readJson(snapshot.fullUserPrompt));
    if (!messages.success) continue;
    for (let i = messages.data.length - 1; i > 0; i--) {
      const observation = messages.data[i];
      if (observation.role !== "user" || !observation.content.startsWith(successfulDiff)) continue;
      const request = messages.data[i - 1];
      if (request.role !== "assistant" || !command.safeParse(readJson(request.content)).success)
        continue;
      const output = observation.content.slice("Observation:\nexit=0\n".length);
      // The recorder caps stdout at 1,500 characters. Only show complete observations.
      if (output.length >= 1500 || !output.endsWith("\n")) continue;
      const diffs = parseDiff(output);
      if (diffs.length) return diffs;
    }
  }
  return [];
}
