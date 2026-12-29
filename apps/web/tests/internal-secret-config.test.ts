import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { deleteByokKey, getByokKey, putByokKey } from "@/lib/byok-client";
import { fetchRagContext } from "@/lib/chat/rag";
import { verifyInternalApiSecret } from "@/lib/internal-auth";
import { signRunEventsToken } from "@/lib/sse-token";

const originalEnv = { ...process.env };
const orgId = "test-org";

afterEach(() => {
  process.env = { ...originalEnv };
  mock.restore();
});

function setSecret(name: string, secret: string | undefined) {
  if (secret === undefined) delete process.env[name];
  else process.env[name] = secret;
}

test.each([undefined, "", "   "])(
  "BYOK never sends a request with missing secret %j",
  async (value) => {
    setSecret("INTERNAL_API_SECRET", value);
    const fetch = spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 401 }));

    expect(await getByokKey(orgId, "anthropic")).toBeNull();
    expect(await putByokKey(orgId, "anthropic", "test-provider-key")).toBe(false);
    expect(await deleteByokKey(orgId, "anthropic")).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  }
);

test.each([undefined, "", "   "])(
  "RAG never sends a request with missing secret %j",
  async (value) => {
    setSecret("INTERNAL_API_SECRET", value);
    const fetch = spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 401 }));

    expect(await fetchRagContext("test-repo", "find a function")).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  }
);

test("outbound requests use the same configured credential as inbound authentication", async () => {
  const secret = crypto.randomUUID();
  process.env.INTERNAL_API_SECRET = ` ${secret} `;
  const fetch = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ configured: true, api_key: "test-provider-key" }))
    .mockResolvedValueOnce(Response.json({ results: [] }));

  expect(await getByokKey("configured-org", "anthropic")).toBe("test-provider-key");
  expect(await fetchRagContext("test-repo", "find a function")).toEqual([]);
  expect(fetch).toHaveBeenCalledTimes(2);
  for (const [, init] of fetch.mock.calls) {
    expect(new Headers(init?.headers).get("x-internal-secret")).toBe(secret);
  }
  const request = (credential: string) =>
    new Request("https://unit.test", { headers: { "x-internal-secret": credential } });
  expect(verifyInternalApiSecret(request(secret))).toBe(true);
  expect(verifyInternalApiSecret(request(crypto.randomUUID()))).toBe(false);
  delete process.env.INTERNAL_API_SECRET;
  expect(verifyInternalApiSecret(request(secret))).toBe(false);
});

test.each([undefined, "", "   "])("SSE signer refuses missing config %j", async (value) => {
  setSecret("SSE_TOKEN_SECRET", value);
  await expect(signRunEventsToken({ orgId, runId: "test-run" })).rejects.toThrow(
    "SSE_TOKEN_SECRET"
  );
});
