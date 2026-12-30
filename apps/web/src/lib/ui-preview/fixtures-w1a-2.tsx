import { ApiReferenceView } from "@/app/developers/api/api-reference-view";
import { ClaimIssueList, ExploreRepoView } from "@/app/explore/[repoId]/explore-repo-view";
import { ExploreIssuesSkeleton, ExploreResultsSkeleton } from "@/app/explore/explore-skeleton";
import { ExploreResultsView, ExploreView } from "@/app/explore/explore-view";
import { StatusDetails, StatusServices, StatusView } from "@/app/status/status-view";
import { ProfileDetails, ProfileView } from "@/app/users/[username]/profile-view";
import { SwaggerLoadingSkeleton, SwaggerViewer } from "@/components/developers/swagger-viewer";
import { PageHeader } from "@/components/redesign/page-header";
import { Alert } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { getServices } from "@/lib/service-status";
import type { ProfileActivityItem } from "@/lib/users/stats";

interface FixtureProps {
  state: string;
}

const fixtureDate = "2026-08-02T12:00:00.000Z";
const fixtureRepoId = "3d39544a-9891-42d7-9cc1-000000000001";
const longName = "repository-governance-policy-evaluation".replaceAll("-", "").repeat(6);
const previewRows = 200;

function FixtureError({ children }: { children: string }) {
  return <Alert variant="destructive" className="border-hairline bg-tint-danger">{children}</Alert>;
}

function resultsFor(state: string) {
  const stress = state === "stress";
  return Array.from({ length: state === "empty" ? 0 : stress ? previewRows : 4 }, (_, index) => ({
    id: `3d39544a-9891-42d7-9cc1-${String(index + 1).padStart(12, "0")}`,
    fullName: index === 0 && stress ? `orchard-lab/${longName}` : `orchard-lab/policy-tools-${index + 1}`,
    isSponsored: index % 3 === 0,
    openCount: index * 12,
    solvable: index * 6,
    breakdown: { high: index, medium: index * 2, low: index * 3, unscored: index * 6 },
  }));
}

/** Previews public search, the 200-repository layout and the next-page link. */
export function ExploreFixture({ state }: FixtureProps) {
  return (
    <ExploreView>
      {state === "loading" ? (
        <ExploreResultsSkeleton />
      ) : state === "error" ? (
        <FixtureError>Unable to load repositories. Try your search again.</FixtureError>
      ) : (
        <ExploreResultsView
          cards={resultsFor(state)}
          query={state === "empty" ? "no-matches" : "orchard"}
          difficulty="all"
          nextCursor={state === "empty" ? null : `2026-08-02T12:00:00.000000Z,${fixtureRepoId}`}
        />
      )}
    </ExploreView>
  );
}

/** Previews issue eligibility, unavailable issues and member-only navigation. */
export function ExploreRepoFixture({ state }: FixtureProps) {
  const stress = state === "stress";
  const issues = Array.from({ length: state === "empty" ? 0 : stress ? previewRows : 4 }, (_, index) => ({
    id: `fixture-issue-${index}`,
    githubIssueNumber: index + 42,
    title: index === 0 && stress ? longName : `Validate policy configuration for worker ${index + 1}`,
    assigneeGithubUsername: index % 3 === 1 ? "mina" : null,
    solvability: { score: (["high", "medium", "low"] as const)[index % 3] },
  }));

  return (
    <ExploreRepoView
      repo={{ id: fixtureRepoId, fullName: `orchard-lab/${stress ? longName : "policy-tools-1"}`, isSponsored: true }}
      orgSlug="orchard-lab"
    >
      {state === "loading" ? (
        <ExploreIssuesSkeleton />
      ) : state === "error" ? (
        <FixtureError>Unable to load issues for this repository. Refresh to try again.</FixtureError>
      ) : <ClaimIssueList issues={issues} />}
    </ExploreRepoView>
  );
}

function fixtureSpec(state: string) {
  const stress = state === "stress";
  return {
    openapi: "3.0.3",
    info: { title: stress ? longName : "Preview API", version: "1.0.0" },
    paths: Object.fromEntries(
      Array.from({ length: state === "empty" ? 0 : stress ? previewRows : 3 }, (_, index) => [
        `/api/orgs/{orgId}/${index === 0 && stress ? longName : "repos"}/${index + 1}`,
        {
          get: {
            tags: ["Repositories"],
            summary: `Inspect repository ${index + 1}`,
            parameters: [{ name: "orgId", in: "path", required: true, schema: { type: "string" } }],
            responses: {
              "200": { description: "Repository details" },
              "404": { description: "Repository not found" },
            },
          },
        },
      ])
    ),
  };
}

/** Uses local OpenAPI data for the real Swagger renderer and its empty or busy states. */
export function DeveloperApiFixture({ state }: FixtureProps) {
  return (
    <ApiReferenceView>
      <SwaggerViewer previewSpec={state === "loading" || state === "error" ? undefined : fixtureSpec(state)}>
        {state === "loading" ? (
          <SwaggerLoadingSkeleton />
        ) : state === "error" ? (
          <div className="p-4 sm:p-6"><FixtureError>Unable to load the API specification. Check the OpenAPI spec link and try again.</FixtureError></div>
        ) : undefined}
      </SwaggerViewer>
    </ApiReferenceView>
  );
}

/** Previews the manual baseline, maintenance and an expanded synthetic service list. */
export function StatusFixture({ state }: FixtureProps) {
  if (state === "loading" || state === "error" || state === "empty") {
    return (
      <StatusView>
        <StatusServices services={[]}>
          {state === "loading" ? (
            <div role="status" className="space-y-3 rounded-xl border border-hairline bg-panel p-4 sm:p-6">
              <span className="sr-only">Loading services…</span>
              {[0, 1, 2].map((row) => <Skeleton key={row} aria-hidden="true" className="h-10 w-full motion-reduce:animate-none" />)}
            </div>
          ) : state === "error" ? (
            <FixtureError>Unable to load the current service status. Check back for the next update.</FixtureError>
          ) : undefined}
        </StatusServices>
      </StatusView>
    );
  }

  const maintenanceMode = state === "maintenance";
  const services = getServices(maintenanceMode);
  const configuredServices = state === "stress"
    ? Array.from({ length: previewRows }, (_, index) => ({
        ...services[index % services.length],
        name: `${index === 0 ? longName : services[index % services.length].name} ${index + 1}`,
      }))
    : services;

  return (
    <StatusView>
      <StatusDetails maintenanceMode={maintenanceMode} services={configuredServices} />
    </StatusView>
  );
}

function profileActivity(state: string): ProfileActivityItem[] {
  const stress = state === "stress";
  return Array.from({ length: state === "empty" ? 0 : stress ? previewRows : 4 }, (_, index) => ({
    id: `preview-run-${index}`,
    status: ["completed", "executing", "test_failed"][index % 3],
    createdAt: fixtureDate,
    repoFullName: index % 3 === 2 ? null : `orchard-lab/${stress && index === 0 ? longName : "policy-tools-1"}`,
    issueTitle: stress && index === 0 ? longName : `Review repository policy ${index + 1}`,
    prUrl: index % 3 === 0 ? `https://example.invalid/pull/${index + 1}` : null,
    prNumber: index % 3 === 0 ? index + 1 : null,
  }));
}

/** Previews a long contributor handle and 200 dated activity events. */
export function UserProfileFixture({ state }: FixtureProps) {
  const stress = state === "stress";
  const empty = state === "empty";
  return (
    <ProfileView>
      {state === "loading" ? (
        <>
          <PageHeader title="Contributor profile" />
          <div role="status" className="space-y-4">
            <span className="sr-only">Loading contributor profile…</span>
            <Skeleton aria-hidden="true" className="h-14 w-2/3 motion-reduce:animate-none" />
            <Skeleton aria-hidden="true" className="h-24 w-full motion-reduce:animate-none" />
            <Skeleton aria-hidden="true" className="h-44 w-full motion-reduce:animate-none" />
          </div>
        </>
      ) : state === "error" ? (
        <>
          <PageHeader title="Contributor profile" />
          <FixtureError>This public contributor profile could not be found.</FixtureError>
        </>
      ) : (
        <ProfileDetails
          user={{ githubUsername: stress ? longName : "mina", avatarUrl: null, createdAt: fixtureDate }}
          stats={{
            issuesSolved: empty ? 0 : stress ? 230947512 : 7,
            totalPrsMerged: empty ? 0 : stress ? 900514027 : 12,
            aiAssistedPrsMerged: empty ? 0 : stress ? 751504308 : 9,
            runsTriggered: empty ? 0 : stress ? 1013115690 : 20,
          }}
          recentActivity={profileActivity(state)}
        />
      )}
    </ProfileView>
  );
}
