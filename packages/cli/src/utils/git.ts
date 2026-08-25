import { execFileSync } from "node:child_process";
import { findSecrets } from "./secrets.js";

function sh(args: string[], cwd: string = process.cwd()): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

export function getBranch(cwd?: string): string {
  return sh(["rev-parse", "--abbrev-ref", "HEAD"], cwd).trim();
}

export function getDiff(cwd?: string): string {
  return sh(["diff", "HEAD", "--no-color"], cwd);
}

export interface DiffFile {
  path: string;
  patch: string;
}

export function parseDiff(diff: string): DiffFile[] {
  const files: DiffFile[] = [];
  for (const chunk of diff.split(/^diff --git /m).slice(1)) {
    const m = chunk.match(/^a\/(.+?) b\//);
    if (!m) continue;
    files.push({ path: m[1].trim(), patch: chunk });
  }
  return files;
}

const SKIP_EXT =
  /\.(png|jpe?g|gif|ico|webp|avif|svgz|woff2?|ttf|eot|otf|pdf|zip|gz|tgz|bz2|7z|mp4|mov|avi|webm|mp3|wav|dmg|exe|dll|so|dylib|node|wasm|min\.js|min\.css|map)$/i;
const SKIP_PATH =
  /(^|\/)(package-lock\.json|pkg-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb|bun\.lock|composer\.lock|Gemfile\.lock|poetry\.lock|Cargo\.lock|Pipfile\.lock|\.env|\.env\.[^/]+)$/;

export interface PreparedScan {
  files: DiffFile[];
  skippedFiles: { path: string; reason: string[] }[];
  truncated: boolean;
}

export function preparePayload(
  files: DiffFile[],
  opts: { maxFileChars?: number; maxTotalChars?: number; maxFiles?: number } = {}
): PreparedScan {
  const maxFileChars = opts.maxFileChars ?? 64_000;
  const maxTotalChars = opts.maxTotalChars ?? 1_000_000;
  const maxFiles = opts.maxFiles ?? 200;
  const out: PreparedScan = { files: [], skippedFiles: [], truncated: false };
  let total = 0;

  for (const f of files) {
    if (out.files.length >= maxFiles) {
      out.truncated = true;
      break;
    }
    if (SKIP_EXT.test(f.path) || SKIP_PATH.test(f.path)) {
      out.skippedFiles.push({ path: f.path, reason: ["ignored file type"] });
      continue;
    }
    if (/^Binary files /.test(f.patch)) {
      out.skippedFiles.push({ path: f.path, reason: ["binary"] });
      continue;
    }
    const addedLines = f.patch.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++"));
    const secretHits = [...new Set(addedLines.flatMap((l) => findSecrets(l)))];
    if (secretHits.length > 0) {
      out.skippedFiles.push({
        path: f.path,
        reason: [`possible secret: ${secretHits.join(", ")}`],
      });
      continue;
    }
    if (f.patch.length > maxFileChars) {
      out.skippedFiles.push({ path: f.path, reason: ["file too large"] });
      out.truncated = true;
      continue;
    }
    if (total + f.patch.length > maxTotalChars) {
      out.truncated = true;
      break;
    }
    total += f.patch.length;
    out.files.push(f);
  }
  return out;
}
