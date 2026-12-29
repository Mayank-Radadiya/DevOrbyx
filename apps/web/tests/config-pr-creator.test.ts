import { describe, expect, it, spyOn, mock, beforeEach, afterEach } from "bun:test";
import { createConfigPullRequest } from "../src/lib/github/config-pr";
import { db } from "../src/db";
import * as githubModule from "../src/lib/github";

const testRepoId = "c1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";

describe("GitHub Pull Request Generator for .devorbit.yml (Task 141)", () => {
  let selectSpy: ReturnType<typeof spyOn>;
  let octokitSpy: ReturnType<typeof spyOn>;

  const mockOctokit = {
    git: {
      getRef: mock(() => Promise.resolve({ data: { object: { sha: "base-sha-123" } } })),
      createRef: mock(() => Promise.resolve({ data: { ref: "refs/heads/branch-1" } })),
    },
    repos: {
      getContent: mock(() =>
        Promise.resolve({
          data: {
            content: Buffer.from("no_go_zones:\n  - old/path/**\n").toString("base64"),
            sha: "file-sha-456",
          },
        })
      ),
      createOrUpdateFileContents: mock(() =>
        Promise.resolve({ data: { commit: { sha: "commit-sha-789" } } })
      ),
    },
    pulls: {
      create: mock(() =>
        Promise.resolve({
          data: {
            html_url: "https://github.com/acme/my-repo/pull/99",
            number: 99,
          },
        })
      ),
    },
    issues: {
      addLabels: mock(() => Promise.resolve({ data: {} })),
      createLabel: mock(() => Promise.resolve({ data: {} })),
    },
  };

  beforeEach(() => {
    selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        innerJoin: () => ({
          where: () => ({
            limit: () =>
              Promise.resolve([
                {
                  id: testRepoId,
                  fullName: "acme/my-repo",
                  defaultBranch: "main",
                  githubRepoId: "123456",
                  orgId: testOrgId,
                  installationId: "998877",
                },
              ]),
          }),
        }),
      }),
    })) as any);

    octokitSpy = spyOn(githubModule, "getInstallationOctokit").mockReturnValue(mockOctokit as any);
  });

  afterEach(() => {
    selectSpy.mockRestore();
    octokitSpy.mockRestore();
  });

  it("creates a PR updating existing .devorbit.yml with correct SHA and branch", async () => {
    const result = await createConfigPullRequest({
      repoId: testRepoId,
      orgId: testOrgId,
      incomingConfig: {
        blast_radius: { max_files: 12 },
      },
      title: "chore: update blast radius",
    });

    expect(result.prUrl).toBe("https://github.com/acme/my-repo/pull/99");
    expect(result.prNumber).toBe(99);
    expect(result.branch).toStartWith("devorbit/update-config-");

    expect(mockOctokit.git.getRef).toHaveBeenCalledWith({
      owner: "acme",
      repo: "my-repo",
      ref: "heads/main",
    });

    expect(mockOctokit.repos.createOrUpdateFileContents).toHaveBeenCalled();
    const fileCall = (mockOctokit.repos.createOrUpdateFileContents as any).mock.calls[0][0];
    expect(fileCall.owner).toBe("acme");
    expect(fileCall.repo).toBe("my-repo");
    expect(fileCall.path).toBe(".devorbit.yml");
    expect(fileCall.sha).toBe("file-sha-456");

    expect(mockOctokit.pulls.create).toHaveBeenCalledWith({
      owner: "acme",
      repo: "my-repo",
      title: "chore: update blast radius",
      body: expect.stringContaining("DevOrbit Dashboard"),
      head: expect.stringContaining("devorbit/update-config-"),
      base: "main",
    });
  });

  it("handles 404 on existing .devorbit.yml gracefully and creates new file without SHA", async () => {
    (mockOctokit.repos.getContent as any).mockRejectedValueOnce({ status: 404 });
    (mockOctokit.repos.getContent as any).mockRejectedValueOnce({ status: 404 });

    const result = await createConfigPullRequest({
      repoId: testRepoId,
      orgId: testOrgId,
      incomingConfig: {
        no_go_zones: ["secret/**"],
      },
    });

    expect(result.prUrl).toBe("https://github.com/acme/my-repo/pull/99");
    const fileCall = (mockOctokit.repos.createOrUpdateFileContents as any).mock.calls[1][0];
    expect(fileCall.path).toBe(".devorbit.yml");
    expect(fileCall.sha).toBeUndefined();
  });
});
