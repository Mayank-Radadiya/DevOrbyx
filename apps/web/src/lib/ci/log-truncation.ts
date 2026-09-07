/**
 * Log truncation utility for CI logs (Task 186).
 *
 * CI logs can be massive (10,000+ lines), which would easily overflow the LLM's
 * context window. This utility extracts the relevant failure context:
 * - Identifies lines matching failure/error keywords (e.g. error, failed, fatal, exception, panic, traceback)
 * - Captures context windows around those error boundaries
 * - Captures the tail lines (which usually contain exit codes and error summaries)
 * - Slices down to at most maxLines (default 500)
 * - Falls back to the last maxLines if no explicit keywords are found
 */

export interface TruncateLogsOptions {
  maxLines?: number;
  contextLines?: number;
  tailLines?: number;
}

const ERROR_LINE_REGEX = /\b(error|failed|failure|fatal|exception|panic|traceback)\b/i;
const DEFAULT_MAX_LINES = 500;
const DEFAULT_CONTEXT_LINES = 20;
const DEFAULT_TAIL_LINES = 100;

export function truncateCiLogs(rawLogs: string, options: TruncateLogsOptions = {}): string {
  if (!rawLogs) return "";

  const maxLines = options.maxLines ?? DEFAULT_MAX_LINES;
  const contextLines = options.contextLines ?? DEFAULT_CONTEXT_LINES;
  const tailLines = Math.min(options.tailLines ?? DEFAULT_TAIL_LINES, maxLines);

  const lines = rawLogs.split(/\r?\n/);
  if (lines.length <= maxLines) {
    return rawLogs.trim();
  }

  // 1. Identify error matching indices
  const errorIndices: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (ERROR_LINE_REGEX.test(lines[i])) {
      errorIndices.push(i);
    }
  }

  // If no error keywords matched at all, return the tail of the log
  if (errorIndices.length === 0) {
    const sliced = lines.slice(-maxLines);
    return [
      `... [ DevOrbit: omitted ${lines.length - maxLines} lines; showing last ${maxLines} lines ] ...`,
      ...sliced,
    ]
      .join("\n")
      .trim();
  }

  // 2. Build ranges around error lines [start, end]
  const ranges: Array<[number, number]> = [];
  for (const idx of errorIndices) {
    const start = Math.max(0, idx - contextLines);
    const end = Math.min(lines.length - 1, idx + contextLines);
    ranges.push([start, end]);
  }

  // Always include the tail (last tailLines lines)
  const tailStart = Math.max(0, lines.length - tailLines);
  ranges.push([tailStart, lines.length - 1]);

  // 3. Merge overlapping ranges
  ranges.sort((a, b) => a[0] - b[0]);
  const mergedRanges: Array<[number, number]> = [];
  let current = ranges[0];

  for (let i = 1; i < ranges.length; i++) {
    const next = ranges[i];
    if (next[0] <= current[1] + 1) {
      current[1] = Math.max(current[1], next[1]);
    } else {
      mergedRanges.push(current);
      current = next;
    }
  }
  mergedRanges.push(current);

  // 4. Calculate total lines in merged ranges
  let totalLines = mergedRanges.reduce((acc, [s, e]) => acc + (e - s + 1), 0);

  // If merged ranges exceed maxLines, prune from earlier ranges, keeping the later error regions & tail
  while (totalLines > maxLines && mergedRanges.length > 1) {
    const first = mergedRanges[0];
    const excess = totalLines - maxLines;
    const len = first[1] - first[0] + 1;
    if (len <= excess) {
      totalLines -= len;
      mergedRanges.shift();
    } else {
      first[0] += excess;
      totalLines -= excess;
      break;
    }
  }

  // If a single range is still > maxLines, slice it to the tail of that range
  if (mergedRanges.length === 1 && totalLines > maxLines) {
    mergedRanges[0][0] = mergedRanges[0][1] - maxLines + 1;
  }

  // 5. Build output text with omission markers
  const output: string[] = [];
  let lastEnd = -1;

  for (let i = 0; i < mergedRanges.length; i++) {
    const [start, end] = mergedRanges[i];
    if (start > 0 && lastEnd === -1) {
      output.push(`... [ DevOrbit: omitted lines 1–${start} ] ...`);
    } else if (lastEnd !== -1 && start > lastEnd + 1) {
      output.push(`... [ DevOrbit: omitted lines ${lastEnd + 2}–${start} ] ...`);
    }
    output.push(...lines.slice(start, end + 1));
    lastEnd = end;
  }

  if (lastEnd < lines.length - 1) {
    output.push(`... [ DevOrbit: omitted trailing ${lines.length - 1 - lastEnd} lines ] ...`);
  }

  return output.join("\n").trim();
}
