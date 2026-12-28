import { useState } from "react";
import { toastManager } from "@/components/ui/toast";
import type { OrgApiKeyResponse } from "@/lib/validations/api-key";

/** Keeps the visible API key list synchronized with create and revoke actions. */
export function useApiKeys(orgId: string, initialKeys: OrgApiKeyResponse[]) {
  const [keys, setKeys] = useState<OrgApiKeyResponse[]>(initialKeys);
  const [keyToRevoke, setKeyToRevoke] = useState<OrgApiKeyResponse | null>(null);

  const handleKeyCreated = (newKey: OrgApiKeyResponse) => {
    setKeys((prev) => [newKey, ...prev]);
  };

  const handleRevoke = async () => {
    if (!keyToRevoke) return;

    try {
      const response = await fetch(`/api/orgs/${orgId}/settings/api-keys/${keyToRevoke.id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        const json = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error || "Failed to revoke API key");
      }

      setKeys((prev) => prev.filter((k) => k.id !== keyToRevoke.id));
      toastManager.add({
        title: "API Key Revoked",
        description: `API key "${keyToRevoke.name}" was revoked successfully.`,
        type: "success",
      });
    } catch (error) {
      toastManager.add({
        title: "Revocation Failed",
        description: error instanceof Error ? error.message : "An unexpected error occurred.",
        type: "error",
      });
    } finally {
      setKeyToRevoke(null);
    }
  };
  return { keys, keyToRevoke, setKeyToRevoke, handleKeyCreated, handleRevoke };
}
