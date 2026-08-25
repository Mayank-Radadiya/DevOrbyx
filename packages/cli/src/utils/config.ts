import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface CliConfig {
  token: string;
  orgId?: string;
  baseUrl: string;
}

export const DEFAULT_BASE_URL = "http://localhost:3000";

export function configDir(): string {
  return process.env.DEVORBIT_CONFIG_DIR ?? join(homedir(), ".devorbit");
}

function configFile(): string {
  return join(configDir(), "config.json");
}

export function loadConfig(): Partial<CliConfig> {
  try {
    return JSON.parse(readFileSync(configFile(), "utf8"));
  } catch {
    return {};
  }
}

export function saveConfig(cfg: CliConfig): void {
  mkdirSync(configDir(), { recursive: true });
  chmodSync(configDir(), 0o700);
  writeFileSync(configFile(), JSON.stringify(cfg, null, 2) + "\n", { mode: 0o600 });
  chmodSync(configFile(), 0o600);
}

export function resolveBaseUrl(flag?: string): string {
  return flag ?? process.env.DEVORBIT_BASE_URL ?? loadConfig().baseUrl ?? DEFAULT_BASE_URL;
}
