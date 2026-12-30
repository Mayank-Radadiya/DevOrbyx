import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { act, type ReactNode } from "react";
import * as navigation from "next/navigation";
import type { Root } from "react-dom/client";
import * as liveEvents from "@/lib/hooks/use-run-events";
import type { RunEvent } from "@/lib/hooks/use-run-events";
import type { RunDetail } from "@/components/repos/run-review-view";

GlobalRegistrator.register();
const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previous = environment.IS_REACT_ACT_ENVIRONMENT;
environment.IS_REACT_ACT_ENVIRONMENT = true;

const { createRoot } = await import("react-dom/client");
const { RunReviewView } = await import("@/components/repos/run-review-view");
const { RunReviewActivity } = await import("@/components/repos/run-review-activity");
const { RunReviewTesting } = await import("@/components/repos/run-review-testing");
const { RunReviewLoading } =
  await import("@/app/dashboard/[slug]/repos/[repoId]/runs/[runId]/run-review-loading");
const { default: RunReviewError } =
  await import("@/app/dashboard/[slug]/repos/[repoId]/runs/[runId]/error");

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

afterAll(async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = previous;
  await GlobalRegistrator.unregister();
});

async function mount(element: ReactNode) {
  await act(async () => root.render(element));
}

function get(selector: string) {
  const node = host.querySelector<HTMLElement>(selector);
  if (!node) throw new Error(`Missing ${selector}`);
  return node;
}

const event: RunEvent = {
  id: "event",
  run_id: "run",
  org_id: "org",
  repo_id: "repo",
  event_type: "agent_step",
  timestamp: "2026-12-29T12:00:00Z",
  summary_text: "Applying patch to src/auth/session.ts",
  actor_id: null,
  cost_delta: 0.001,
};

test("activity tabs use roving focus and label the visible panel", async () => {
  await mount(
    <RunReviewActivity
      events={[event]}
      connected
      loading={false}
      snapshots={[]}
      repoFullName="devorbyx/example"
    />
  );
  const selected = () => get("[role=tab][aria-selected=true]");
  const panel = () => get("[role=tabpanel]:not([hidden])");
  expect(get("[role=tablist]").getAttribute("aria-label")).toBe("Run detail views");
  expect(selected().textContent).toBe("Live Activity");
  expect(panel().textContent).toContain(event.summary_text);
  expect(get("[data-testid=live-activity-indicator]").classList.contains("bg-emerald-500")).toBe(
    true
  );

  await act(async () => selected().focus());
  for (const [key, label] of [
    ["ArrowRight", "Context Snapshots"],
    ["Home", "Live Activity"],
    ["End", "Context Snapshots"],
    ["ArrowLeft", "Live Activity"],
  ]) {
    await act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
      );
    });
    expect(selected().textContent).toBe(label);
    expect(document.activeElement).toBe(selected());
    expect(selected().tabIndex).toBe(0);
    expect(get("[role=tab][aria-selected=false]").tabIndex).toBe(-1);
    expect(selected().classList.contains("focus-visible:ring-ring")).toBe(true);
    expect(selected().getAttribute("aria-controls")).toBe(panel().id);
    expect(panel().getAttribute("aria-labelledby")).toBe(selected().id);
    expect(panel().textContent).toContain(
      label === "Live Activity" ? event.summary_text : "No snapshots recorded for this run."
    );
  }
});

test.each([
  [true, "auto"],
  [false, "smooth"],
] as const)(
  "pinned activity follows new events with reduced motion %s",
  async (reduced, behavior) => {
    const matchMedia = window.matchMedia.bind(window);
    const preference = spyOn(window, "matchMedia").mockImplementation((query) => {
      const result = matchMedia(query);
      if (query === "(prefers-reduced-motion: reduce)") {
        Object.defineProperty(result, "matches", { value: reduced });
      }
      return result;
    });
    const scrollIntoView = spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    const windowScrollTo = spyOn(window, "scrollTo");
    const documentScrollTo = spyOn(document.documentElement, "scrollTo");
    const initialWindowY = window.scrollY;
    const initialDocumentTop = document.documentElement.scrollTop;
    const initialBodyTop = document.body.scrollTop;
    const props = {
      connected: true,
      loading: false,
      snapshots: [],
      repoFullName: "devorbyx/example",
    };
    try {
      await mount(<RunReviewActivity {...props} events={[event]} />);
      const feed = get('[role="tabpanel"]:not([hidden]) .overflow-y-auto');
      let scrollHeight = 600;
      Object.defineProperties(feed, {
        clientHeight: { value: 200 },
        scrollHeight: { get: () => scrollHeight },
      });
      const feedScrollTo = spyOn(feed, "scrollTo").mockImplementation(() => {});
      const scrollFeedTo = (top: number) => {
        feed.scrollTop = top;
        feed.dispatchEvent(new Event("scroll"));
      };

      scrollFeedTo(400);
      scrollHeight = 700;
      const nextEvents = [event, { ...event, id: "next" }];
      await mount(<RunReviewActivity {...props} events={nextEvents} />);
      expect(feedScrollTo).toHaveBeenNthCalledWith(1, { top: 700, behavior });

      // An in-progress smooth scroll can still be more than 40px from the bottom.
      scrollFeedTo(reduced ? 500 : 450);
      scrollHeight = 800;
      const moreEvents = [...nextEvents, { ...event, id: "more" }];
      await mount(<RunReviewActivity {...props} events={moreEvents} />);
      expect(feedScrollTo).toHaveBeenNthCalledWith(2, { top: 800, behavior });

      scrollFeedTo(100);
      scrollHeight = 900;
      await mount(
        <RunReviewActivity {...props} events={[...moreEvents, { ...event, id: "latest" }]} />
      );
      expect(feedScrollTo).toHaveBeenCalledTimes(2);
      expect(feed.scrollTop).toBe(100);
      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(windowScrollTo).not.toHaveBeenCalled();
      expect(documentScrollTo).not.toHaveBeenCalled();
      expect(window.scrollY).toBe(initialWindowY);
      expect(document.documentElement.scrollTop).toBe(initialDocumentTop);
      expect(document.body.scrollTop).toBe(initialBodyTop);
    } finally {
      documentScrollTo.mockRestore();
      windowScrollTo.mockRestore();
      scrollIntoView.mockRestore();
      preference.mockRestore();
    }
  }
);

test("renders live activity loading and empty states as the backfill completes", async () => {
  const props = { events: [], connected: false, snapshots: [], repoFullName: "devorbyx/example" };
  await mount(<RunReviewActivity {...props} loading />);
  expect(get("[aria-label='Loading activity']").getAttribute("aria-busy")).toBe("true");
  expect(host.textContent).not.toContain("No events yet.");

  await mount(<RunReviewActivity {...props} loading={false} />);
  expect(host.textContent).toContain("No events yet.");
});

test("renders the route skeleton and safe retry alert under the inherited main", async () => {
  await mount(<RunReviewLoading />);
  expect(get("[role=status]").textContent).toBe("Loading run details");
  const skeleton = get("[data-slot=skeleton]");
  expect(
    skeleton
      .closest('[aria-hidden="true"]')
      ?.classList.contains("[&_[data-slot=skeleton]]:animate-none")
  ).toBe(true);
  expect(host.querySelectorAll("[data-slot=skeleton].rounded-full")).toHaveLength(7);
  expect(host.querySelector("main")).toBeNull();

  const retry = mock(() => {});
  await mount(<RunReviewError retry={retry} />);
  expect(Array.from(host.querySelectorAll("h1"), (heading) => heading.textContent)).toEqual([
    "Run review",
  ]);
  expect(get("[role=alert]").textContent).toContain("The run details could not be loaded.");
  expect(host.querySelector("main")).toBeNull();
  const button = get("button");
  expect(button.textContent).toBe("Try again");
  await act(async () => button.click());
  expect(retry).toHaveBeenCalledTimes(1);
});

test("test output has distinct tokenized results and a focusable scrolling region", async () => {
  const output = `Output from a long file path: ${"a".repeat(400)}`;
  await mount(
    <RunReviewTesting
      status="test_failed"
      testResults={{ lint: { passed: true, output: "" }, test: { passed: false, output } }}
    />
  );
  expect(get("[data-testid=testing-section]").textContent).toContain("lint pass");
  expect(get("[data-slot=badge].text-success").classList.contains("bg-tint-success")).toBe(true);
  expect(get("[data-slot=badge].text-danger").classList.contains("bg-tint-danger")).toBe(true);
  const log = get("pre[aria-label='test output']");
  expect(log.textContent).toBe(output);
  expect(log.classList.contains("overflow-auto")).toBe(true);
  expect(log.classList.contains("focus-visible:outline-ring")).toBe(true);
  expect(log.tabIndex).toBe(0);
});

test.each([
  ["Approve plan", "approve"],
  ["Reject", "reject"],
] as const)("%s posts only the %s decision", async (label, action) => {
  const router = spyOn(navigation, "useRouter").mockReturnValue({
    refresh: () => {},
  } as ReturnType<typeof navigation.useRouter>);
  const decisions: Array<{ url: string; method?: string; body: unknown }> = [];
  const respond = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/approve") || url.endsWith("/reject")) {
      decisions.push({ url, method: init?.method, body: JSON.parse(String(init?.body)) });
    }
    return Response.json({}, { status: 400 });
  };
  const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(respond, { preconnect: () => undefined })
  );
  try {
    await mount(
      <RunReviewView
        orgId="org"
        repoId="repo"
        runId="run"
        userRole="maintainer"
        initialRun={{
          id: "run",
          status: "awaiting_approval",
          issueId: "issue",
          plan: null,
          planEditHistory: [],
          rejectionReason: null,
          modelName: null,
          totalCost: null,
          branchName: null,
        }}
      />
    );
    const form = get("[data-testid=run-decision-form]");
    const submitter = Array.from(form.querySelectorAll("button")).find(
      (button) => button.textContent === label
    );
    if (!submitter) throw new Error(`Missing ${label} button`);
    await act(async () => {
      form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter }));
    });

    expect(decisions).toEqual([
      { url: `/api/orgs/org/repos/repo/runs/run/${action}`, method: "POST", body: {} },
    ]);
  } finally {
    fetchSpy.mockRestore();
    router.mockRestore();
  }
});

const initialRun: RunDetail = {
  id: "run",
  status: "awaiting_approval",
  issueId: "issue",
  plan: { summary: "Original work plan" },
  planEditHistory: [],
  rejectionReason: null,
  modelName: null,
  totalCost: null,
  branchName: null,
  updatedAt: "2026-12-29T11:59:00Z",
};

function statusEvent(status: string, second: string): RunEvent {
  return {
    ...event,
    id: `${status}-${second}`,
    timestamp: `2026-12-29T12:00:${second}Z`,
    event_type: "status_changed",
    summary_text: status,
  };
}

function mockLiveReview() {
  let events: RunEvent[] = [];
  const live = spyOn(liveEvents, "useRunEvents").mockImplementation(() => ({
    events,
    connected: true,
    loading: false,
    totalCost: 0,
  }));
  const refresh = mock(() => {});
  const router = spyOn(navigation, "useRouter").mockReturnValue({
    refresh: () => refresh(),
  } as ReturnType<typeof navigation.useRouter>);
  const requests: ReturnType<typeof Promise.withResolvers<Response>>[] = [];
  const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      () => {
        const request = Promise.withResolvers<Response>();
        requests.push(request);
        return request.promise;
      },
      { preconnect: () => undefined }
    )
  );
  return {
    requests,
    fetchSpy,
    refresh,
    async render(nextEvents: RunEvent[] = []) {
      events = nextEvents;
      await mount(
        <RunReviewView
          orgId="org"
          repoId="repo"
          runId="run"
          userRole="maintainer"
          initialRun={initialRun}
        />
      );
    },
    restore() {
      fetchSpy.mockRestore();
      router.mockRestore();
      live.mockRestore();
    },
  };
}

const decisionForm = () => host.querySelector("[data-testid=run-decision-form]");

test("a live status transition removes approval controls before details refresh", async () => {
  const review = mockLiveReview();
  const executing = statusEvent("executing", "00");

  try {
    await review.render();
    expect(decisionForm()).toBeTruthy();
    expect(review.fetchSpy).not.toHaveBeenCalled();

    await review.render([executing]);
    expect(get("[data-testid=run-review-status]").textContent).toBe("Executing");
    expect(decisionForm()).toBeNull();
    expect(review.fetchSpy).toHaveBeenCalledTimes(1);
    expect(review.fetchSpy).toHaveBeenCalledWith(
      "/api/orgs/org/repos/repo/runs/run",
      expect.objectContaining({
        cache: "no-store",
      })
    );

    await act(async () => {
      review.requests[0].resolve(
        Response.json({
          run: {
            ...initialRun,
            status: "executing",
            updatedAt: executing.timestamp,
            prUrl: "https://github.com/devorbyx/example/pull/42",
          },
        })
      );
    });
    expect(get("[data-testid=run-pr-link]").getAttribute("href")).toBe(
      "https://github.com/devorbyx/example/pull/42"
    );
    expect(decisionForm()).toBeNull();
    expect(review.refresh).toHaveBeenCalledTimes(1);
    expect(review.fetchSpy).toHaveBeenCalledTimes(1);
  } finally {
    review.restore();
  }
});

test("batched regeneration requires the latest plan before approval can resume", async () => {
  const review = mockLiveReview();
  const previousAwaiting = statusEvent("awaiting_approval", "00");
  const regenerated = [
    statusEvent("plan_generating", "01"),
    statusEvent("gate_a_checking", "02"),
    statusEvent("awaiting_approval", "03"),
  ];

  try {
    await review.render();
    expect(decisionForm()).toBeTruthy();

    await review.render([previousAwaiting]);
    await review.render([previousAwaiting, ...regenerated]);
    expect(get("[data-testid=run-review-status]").textContent).toBe("Awaiting approval");
    expect(host.textContent).toContain("Original work plan");
    expect(decisionForm()).toBeNull();
    expect(review.fetchSpy).toHaveBeenCalledTimes(2);

    // This older request resolves despite being superseded by the batched events.
    await act(async () => {
      review.requests[0].resolve(
        Response.json({ run: { ...initialRun, plan: { summary: "Superseded work plan" } } })
      );
    });
    expect(host.textContent).not.toContain("Superseded work plan");
    expect(decisionForm()).toBeNull();

    await act(async () => review.requests[1].resolve(new Response(null, { status: 503 })));
    expect(get("[data-testid=run-plan-refresh-error]").textContent).toContain(
      "The latest plan could not be loaded"
    );
    expect(decisionForm()).toBeNull();

    await act(async () => get("[data-testid=run-plan-refresh-error] button").click());
    expect(decisionForm()).toBeNull();
    expect(review.fetchSpy).toHaveBeenCalledTimes(3);
    await act(async () => {
      review.requests[2].resolve(
        Response.json({
          run: {
            ...initialRun,
            updatedAt: "2026-12-29T12:00:02.999Z",
            plan: { summary: "Regenerated work plan" },
          },
        })
      );
    });
    expect(host.textContent).toContain("Regenerated work plan");
    expect(host.textContent).not.toContain("Original work plan");
    expect(host.querySelector("[data-testid=run-plan-refresh-error]")).toBeNull();
    expect(decisionForm()?.textContent).toContain("Approve plan");
    expect(decisionForm()?.textContent).toContain("Reject");
    expect(review.refresh).toHaveBeenCalledTimes(1);
  } finally {
    review.restore();
  }
});
