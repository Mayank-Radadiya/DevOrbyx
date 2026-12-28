import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { VaultSecretsClient } from "@devorbyx/configs/secrets";

const originalToken = process.env.VAULT_TOKEN;
afterEach(() => {
  if (originalToken === undefined) delete process.env.VAULT_TOKEN;
  else process.env.VAULT_TOKEN = originalToken;
  mock.restore();
});

test("Vault reads require a configured token", async () => {
  delete process.env.VAULT_TOKEN;
  const fetch = spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 403 }));
  const vault = new VaultSecretsClient();

  expect(await vault.getSecretPath("unit/test")).toEqual({});
  expect(await vault.checkHealth()).toMatchObject({
    ok: false,
    error: "VAULT_TOKEN is not configured",
  });
  expect(fetch).not.toHaveBeenCalled();
});
