import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, expect, it, mock, spyOn } from "bun:test";
import { act } from "react";

GlobalRegistrator.register();
const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previous = environment.IS_REACT_ACT_ENVIRONMENT;
environment.IS_REACT_ACT_ENVIRONMENT = true;

const push = mock();
mock.module("next/navigation", () => ({ useRouter: () => ({ push }) }));

const { createRoot } = await import("react-dom/client");
const { ClaimButton } = await import("@/components/explore/claim-button");

afterAll(async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = previous;
  await GlobalRegistrator.unregister();
});

it("disables claiming while pending and announces a failed claim with the danger token", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const { promise, resolve } = Promise.withResolvers<Response>();
  const fetchClaim = spyOn(globalThis, "fetch").mockReturnValueOnce(promise);

  try {
    await act(async () => root.render(<ClaimButton issueId="issue-42" claimed={false} />));
    const button = host.querySelector<HTMLButtonElement>('[data-testid="claim-button"]')!;
    expect(button.disabled).toBe(false);
    expect(button.classList.contains("focus-visible:ring-ring")).toBe(true);
    await act(async () => button.click());
    expect(fetchClaim).toHaveBeenCalledWith("/api/claim/issue-42", { method: "POST" });
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.textContent).toBe("Claiming…");

    await act(async () =>
      resolve(Response.json({ error: "Issue already claimed" }, { status: 409 }))
    );
    const error = host.querySelector('[data-testid="claim-error"]');
    expect(error?.getAttribute("role")).toBe("alert");
    expect(error?.classList.contains("text-danger")).toBe(true);
    expect(error?.textContent).toBe("Issue already claimed");
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe("Claim");
    expect(push).not.toHaveBeenCalled();
  } finally {
    fetchClaim.mockRestore();
    await act(async () => root.unmount());
    host.remove();
  }
});
