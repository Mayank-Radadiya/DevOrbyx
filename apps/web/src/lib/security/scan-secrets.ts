/**
 * Server-side secret detection for local scans. Mirrors the CLI's
 * packages/cli/src/utils/secrets.ts patterns so local and remote scans flag
 * the same secret classes with the same labels.
 */
export const SECRET_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: "private key", re: /-----BEGIN[ A-Z]*PRIVATE KEY-----/ },
  { label: "github token", re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { label: "openai key", re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/ },
  { label: "anthropic key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/ },
  { label: "stripe key", re: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{10,}\b/ },
  { label: "aws access key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: "slack webhook", re: /https:\/\/hooks\.slack\.com\/services\/\S+/ },
  { label: "jwt", re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
];

const SENSITIVE_ASSIGNMENT =
  /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret)\b\s*[:=]\s*["'][^"']{8,}["']/i;

export function findSecrets(text: string): string[] {
  const hits = SECRET_PATTERNS.filter((p) => p.re.test(text)).map((p) => p.label);
  if (SENSITIVE_ASSIGNMENT.test(text)) hits.push("hardcoded credential");
  return hits;
}
