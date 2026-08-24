/**
 * Static catalog mirroring infra/litellm_config.yaml model_list (Task 116).
 * Keep in sync when proxy config changes.
 */
export type CatalogModel = {
  provider: "anthropic" | "openai";
  name: string;
  label: string;
  embedding?: boolean;
};

export const MODEL_CATALOG: CatalogModel[] = [
  { provider: "anthropic", name: "claude-3-5-sonnet-20240620", label: "Claude 3.5 Sonnet" },
  { provider: "openai", name: "gpt-4o", label: "GPT-4o" },
  {
    provider: "openai",
    name: "text-embedding-3-small",
    label: "Text Embedding 3 Small",
    embedding: true,
  },
];

export function isAllowedModel(name: string): boolean {
  return MODEL_CATALOG.some((m) => m.name === name);
}

export const DEFAULT_CHAT_MODEL = "gpt-4o";
