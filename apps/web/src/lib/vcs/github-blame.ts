import type { Octokit } from "@octokit/rest";
import { and, eq, or, sql } from "drizzle-orm";
import { customRules, db, embeddings } from "@/db";
import { findRelevantCode, type RelevantCodeChunk } from "@/lib/ai/vector-search";

export interface CommitAuthor {
  name: string;
  email: string;
  username?: string | null;
  avatarUrl?: string | null;
}

export interface AssociatedPullRequest {
  number: number;
  title: string;
  url: string;
  state: string;
  body?: string | null;
  mergedAt?: string | null;
  author?: {
    login?: string | null;
  } | null;
}

export interface AssociatedIssue {
  number: number;
  title: string;
  url: string;
  state: string;
}

export interface BlameCommit {
  sha: string;
  message: string;
  committedDate: string;
  author: CommitAuthor;
}

export interface FileBlameResult {
  commit: BlameCommit;
  pullRequest: AssociatedPullRequest | null;
  issue: AssociatedIssue | null;
  startingLine: number;
  endingLine: number;
}

export interface FetchBlameOptions {
  octokit: Octokit;
  owner: string;
  repo: string;
  path: string;
  line: number;
  ref?: string;
}

export interface TechnicalDesignContext {
  filePath?: string | null;
  title?: string | null;
  content: string;
}

export interface StandingRuleContext {
  name: string;
  description: string;
  severity?: string;
}

export interface BrainChunkContext {
  id?: string;
  chunkType: string;
  filePath?: string | null;
  chunkText: string;
  similarity?: number | null;
  metadata?: Record<string, unknown> | null;
}

export interface ProjectBrainContext {
  available: boolean;
  summary: string | null;
  message?: string;
  technicalDesign: TechnicalDesignContext[];
  standingRules: StandingRuleContext[];
  chunks: BrainChunkContext[];
}

export class BlameTargetNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BlameTargetNotFoundError";
  }
}

export class BlameFileNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BlameFileNotFoundError";
  }
}

export class BlameLineOutOfRangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BlameLineOutOfRangeError";
  }
}

/**
 * GitHub GraphQL query to efficiently fetch git blame ranges, commit details,
 * commit author, and associated pull requests & closing issues in a single round-trip.
 */
export const GITHUB_BLAME_GRAPHQL_QUERY = `
  query GetFileBlame($owner: String!, $name: String!, $ref: String!, $path: String!) {
    repository(owner: $owner, name: $name) {
      object(expression: $ref) {
        ... on Commit {
          oid
          blame(path: $path) {
            ranges {
              startingLine
              endingLine
              age
              commit {
                oid
                message
                committedDate
                author {
                  name
                  email
                  avatarUrl
                  user {
                    login
                    name
                    avatarUrl
                  }
                }
                associatedPullRequests(first: 5) {
                  nodes {
                    number
                    title
                    url
                    state
                    body
                    mergedAt
                    author {
                      login
                    }
                    closingIssuesReferences(first: 5) {
                      nodes {
                        number
                        title
                        url
                        state
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
`;

/**
 * Fetches git blame for a specific line of code in a file via GitHub GraphQL API.
 * Identifies the commit that last modified that line, the author, and associated PR/Issue.
 */
export async function fetchFileBlame(options: FetchBlameOptions): Promise<FileBlameResult> {
  const { octokit, owner, repo, path, line, ref = "HEAD" } = options;

  let graphQLResponse: any;
  try {
    graphQLResponse = await octokit.graphql(GITHUB_BLAME_GRAPHQL_QUERY, {
      owner,
      name: repo,
      ref,
      path,
    });
  } catch (error: unknown) {
    const err = error as Error;
    // Catch common GraphQL not-found errors
    if (err.message?.includes("Could not resolve to a Repository")) {
      throw new BlameTargetNotFoundError(`GitHub repository '${owner}/${repo}' not found.`);
    }
    throw err;
  }

  const repositoryObj = graphQLResponse?.repository;
  const commitObj = repositoryObj?.object;

  if (!commitObj) {
    throw new BlameTargetNotFoundError(
      `Revision or branch '${ref}' not found in repository '${owner}/${repo}'.`
    );
  }

  const blameData = commitObj.blame;
  if (!blameData || !Array.isArray(blameData.ranges) || blameData.ranges.length === 0) {
    throw new BlameFileNotFoundError(
      `File '${path}' was not found at revision '${ref}' in '${owner}/${repo}'.`
    );
  }

  const matchedRange = blameData.ranges.find(
    (range: any) => line >= range.startingLine && line <= range.endingLine
  );

  if (!matchedRange) {
    throw new BlameLineOutOfRangeError(
      `Line ${line} is outside the blame range for '${path}' at revision '${ref}'.`
    );
  }

  const commitData = matchedRange.commit;
  const rawAuthor = commitData.author;
  const authorUser = rawAuthor?.user;

  const author: CommitAuthor = {
    name: authorUser?.name || rawAuthor?.name || "Unknown Author",
    email: rawAuthor?.email || "",
    username: authorUser?.login || null,
    avatarUrl: authorUser?.avatarUrl || rawAuthor?.avatarUrl || null,
  };

  const commit: BlameCommit = {
    sha: commitData.oid,
    message: commitData.message || "",
    committedDate: commitData.committedDate || new Date().toISOString(),
    author,
  };

  let pullRequest: AssociatedPullRequest | null = null;
  let issue: AssociatedIssue | null = null;

  // Extract PR from GraphQL associatedPullRequests
  const prNodes: any[] = commitData.associatedPullRequests?.nodes || [];
  if (prNodes.length > 0) {
    // Prefer merged PR if present, else first
    const selectedPr = prNodes.find((pr) => pr.state === "MERGED") || prNodes[0];
    pullRequest = {
      number: selectedPr.number,
      title: selectedPr.title,
      url: selectedPr.url,
      state: selectedPr.state,
      body: selectedPr.body || null,
      mergedAt: selectedPr.mergedAt || null,
      author: selectedPr.author ? { login: selectedPr.author.login || null } : null,
    };

    const closingIssueNodes: any[] = selectedPr.closingIssuesReferences?.nodes || [];
    if (closingIssueNodes.length > 0) {
      issue = {
        number: closingIssueNodes[0].number,
        title: closingIssueNodes[0].title,
        url: closingIssueNodes[0].url,
        state: closingIssueNodes[0].state,
      };
    }
  }

  // Fallback to Octokit REST if PR was not found via GraphQL
  if (
    !pullRequest &&
    typeof octokit.rest?.repos?.listPullRequestsAssociatedWithCommit === "function"
  ) {
    try {
      const restPrs = await octokit.rest.repos.listPullRequestsAssociatedWithCommit({
        owner,
        repo,
        commit_sha: commit.sha,
      });

      if (restPrs.data && restPrs.data.length > 0) {
        const firstRestPr = restPrs.data[0];
        pullRequest = {
          number: firstRestPr.number,
          title: firstRestPr.title,
          url: firstRestPr.html_url,
          state: firstRestPr.state,
          body: firstRestPr.body || null,
          mergedAt: firstRestPr.merged_at || null,
          author: firstRestPr.user ? { login: firstRestPr.user.login || null } : null,
        };
      }
    } catch {
      // Graceful fallback: continue without REST PR
    }
  }

  // If issue is still null, extract issue references from commit message or PR title/body
  if (!issue) {
    const textToSearch = `${commit.message} ${pullRequest?.title ?? ""} ${pullRequest?.body ?? ""}`;
    const issueMatch =
      textToSearch.match(/(?:close[sd]?|fixe?[sd]?|resolve[sd]?)\s*#?(\d+)/i) ||
      textToSearch.match(/#(\d+)/);

    if (issueMatch && issueMatch[1]) {
      const parsedNumber = parseInt(issueMatch[1], 10);
      if (!pullRequest || pullRequest.number !== parsedNumber) {
        issue = {
          number: parsedNumber,
          title: `Issue #${parsedNumber}`,
          url: `https://github.com/${owner}/${repo}/issues/${parsedNumber}`,
          state: "closed",
        };
      }
    }
  }

  return {
    commit,
    pullRequest,
    issue,
    startingLine: matchedRange.startingLine,
    endingLine: matchedRange.endingLine,
  };
}

export interface FetchProjectBrainContextOptions {
  repoId: string;
  orgId: string;
  commitSha: string;
  pullRequest?: AssociatedPullRequest | null;
  issue?: AssociatedIssue | null;
  filePath: string;
  commitMessage?: string;
  authorName?: string;
}

/**
 * Extracts and synthesizes relevant architectural context, design docs,
 * PR descriptions, and standing rules from the Project Brain (embeddings table).
 */
export async function fetchProjectBrainContext(
  options: FetchProjectBrainContextOptions
): Promise<ProjectBrainContext> {
  const {
    repoId,
    orgId,
    commitSha,
    pullRequest,
    issue,
    filePath,
    commitMessage = "",
    authorName = "Author",
  } = options;

  const collectedChunks: BrainChunkContext[] = [];
  const technicalDesign: TechnicalDesignContext[] = [];
  const standingRules: StandingRuleContext[] = [];

  // 1. Direct search in embeddings table by commit SHA
  try {
    const shortSha = commitSha.slice(0, 7);
    const commitRows = await db
      .select({
        id: embeddings.id,
        chunkType: embeddings.chunkType,
        filePath: embeddings.filePath,
        chunkText: embeddings.chunkText,
        metadata: embeddings.metadata,
        repoCommitSha: embeddings.repoCommitSha,
      })
      .from(embeddings)
      .where(
        and(
          eq(embeddings.repoId, repoId),
          or(
            eq(embeddings.repoCommitSha, commitSha),
            sql`${embeddings.chunkText} ILIKE ${`%${shortSha}%`}`
          )
        )
      )
      .limit(10);

    for (const row of commitRows) {
      collectedChunks.push({
        id: row.id,
        chunkType: row.chunkType,
        filePath: row.filePath,
        chunkText: row.chunkText,
        metadata: row.metadata as Record<string, unknown> | null,
      });
    }
  } catch (error) {
    console.warn(`[Provenance Brain] Commit embeddings lookup failed: ${(error as Error).message}`);
  }

  // 2. PR / Issue artifact search in embeddings table
  const searchTerms: string[] = [];
  if (pullRequest?.number) searchTerms.push(`#${pullRequest.number}`);
  if (issue?.number) searchTerms.push(`#${issue.number}`);

  if (searchTerms.length > 0) {
    try {
      const prConditions = searchTerms.map(
        (term) => sql`${embeddings.chunkText} ILIKE ${`%${term}%`}`
      );
      const prRows = await db
        .select({
          id: embeddings.id,
          chunkType: embeddings.chunkType,
          filePath: embeddings.filePath,
          chunkText: embeddings.chunkText,
          metadata: embeddings.metadata,
          repoCommitSha: embeddings.repoCommitSha,
        })
        .from(embeddings)
        .where(
          and(
            eq(embeddings.repoId, repoId),
            or(eq(embeddings.chunkType, "pr"), eq(embeddings.chunkType, "issue")),
            or(...prConditions)
          )
        )
        .limit(10);

      for (const row of prRows) {
        if (!collectedChunks.some((c) => c.id === row.id)) {
          collectedChunks.push({
            id: row.id,
            chunkType: row.chunkType,
            filePath: row.filePath,
            chunkText: row.chunkText,
            metadata: row.metadata as Record<string, unknown> | null,
          });
        }
      }
    } catch (error) {
      console.warn(
        `[Provenance Brain] PR/Issue embeddings lookup failed: ${(error as Error).message}`
      );
    }
  }

  // 3. Technical Design / Architecture Documentation search in embeddings
  try {
    const docRows = await db
      .select({
        id: embeddings.id,
        chunkType: embeddings.chunkType,
        filePath: embeddings.filePath,
        chunkText: embeddings.chunkText,
        metadata: embeddings.metadata,
        repoCommitSha: embeddings.repoCommitSha,
      })
      .from(embeddings)
      .where(and(eq(embeddings.repoId, repoId), eq(embeddings.chunkType, "doc")))
      .limit(5);

    for (const row of docRows) {
      if (!collectedChunks.some((c) => c.id === row.id)) {
        collectedChunks.push({
          id: row.id,
          chunkType: row.chunkType,
          filePath: row.filePath,
          chunkText: row.chunkText,
          metadata: row.metadata as Record<string, unknown> | null,
        });
      }
    }
  } catch (error) {
    console.warn(`[Provenance Brain] Doc embeddings lookup failed: ${(error as Error).message}`);
  }

  // 4. Semantic pgvector search fallback via findRelevantCode
  try {
    const query = `${filePath} ${commitMessage}`.trim();
    if (query) {
      const vectorResults: RelevantCodeChunk[] = await findRelevantCode(query, repoId, 5, orgId);
      for (const res of vectorResults) {
        if (!collectedChunks.some((c) => c.id === res.id)) {
          collectedChunks.push({
            id: res.id,
            chunkType: res.chunkType,
            filePath: res.filePath,
            chunkText: res.codeChunk,
            similarity: res.similarity,
            metadata: res.metadata,
          });
        }
      }
    }
  } catch {
    // Vector search fails gracefully if OpenAI/LiteLLM is offline or not configured
  }

  // 5. Standing Rules lookup from customRules table
  try {
    const activeRules = await db
      .select({
        name: customRules.name,
        description: customRules.description,
        severity: customRules.severity,
        fileGlob: customRules.fileGlob,
      })
      .from(customRules)
      .where(and(eq(customRules.orgId, orgId), eq(customRules.isActive, true)))
      .limit(10);

    for (const rule of activeRules) {
      standingRules.push({
        name: rule.name,
        description: rule.description,
        severity: rule.severity,
      });
    }
  } catch (error) {
    console.warn(`[Provenance Brain] Standing rules lookup failed: ${(error as Error).message}`);
  }

  // Partition technical design docs from collected chunks
  for (const chunk of collectedChunks) {
    const isDoc =
      chunk.chunkType === "doc" ||
      chunk.filePath?.includes("adr") ||
      chunk.filePath?.includes("docs/") ||
      chunk.filePath?.includes("architecture");

    if (isDoc) {
      technicalDesign.push({
        filePath: chunk.filePath,
        title: (chunk.metadata?.title as string) || chunk.filePath || "Technical Design Document",
        content: chunk.chunkText,
      });
    }
  }

  // EDGE CASE: If no chunks or design documents exist in Project Brain for this commit / repo
  if (collectedChunks.length === 0 && standingRules.length === 0) {
    return {
      available: false,
      summary: null,
      message:
        "Semantic AI context is currently unavailable (repository sync in progress or commit not yet indexed)",
      technicalDesign: [],
      standingRules: [],
      chunks: [],
    };
  }

  // Synthesize Project Brain context into an architectural explanation
  const shortSha = commitSha.slice(0, 7);
  const summaryParts: string[] = [];

  if (pullRequest) {
    summaryParts.push(
      `Introduced by ${authorName} in PR #${pullRequest.number} ("${pullRequest.title}").`
    );
  } else {
    summaryParts.push(`Introduced by ${authorName} in commit ${shortSha}.`);
  }

  if (issue) {
    summaryParts.push(`Addresses issue #${issue.number} ("${issue.title}").`);
  }

  if (commitMessage) {
    const firstLine = commitMessage.split("\n")[0].trim();
    if (!pullRequest || firstLine !== pullRequest.title) {
      summaryParts.push(`Commit message: "${firstLine}".`);
    }
  }

  if (technicalDesign.length > 0) {
    const docTitles = technicalDesign
      .map((d) => d.title || d.filePath)
      .filter(Boolean)
      .slice(0, 2)
      .join(", ");
    summaryParts.push(`Architectural design context found in: ${docTitles}.`);
  }

  if (standingRules.length > 0) {
    const ruleNames = standingRules
      .map((r) => `'${r.name}'`)
      .slice(0, 2)
      .join(", ");
    summaryParts.push(`Governed by standing rules: ${ruleNames}.`);
  }

  const summary = summaryParts.join(" ");

  return {
    available: true,
    summary,
    technicalDesign,
    standingRules,
    chunks: collectedChunks,
  };
}
