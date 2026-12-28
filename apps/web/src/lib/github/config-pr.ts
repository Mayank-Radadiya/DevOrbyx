import crypto from "node:crypto";
import { dump, load } from "js-yaml";
import { and, eq } from "drizzle-orm";
import { db, orgs, repos } from "@/db";
import { getInstallationOctokit } from "@/lib/github";

export interface PartialDevOrbitConfig {
  no_go_zones?: string[];
  blast_radius?: {
    max_files?: number | null;
    max_lines?: number | null;
  };
  testing?: {
    test_command?: string | null;
    lint_command?: string | null;
  };
  model?: {
    provider?: string;
    name?: string;
  };
  style_guide_paths?: string[];
}

/**
 * Strips undefined, null, and empty string fields recursively to maintain
 * clean, human-readable YAML without spurious `null` or `undefined` keys.
 */
function cleanObject(obj: unknown): unknown {
  if (obj === null || obj === undefined) {
    return undefined;
  }
  if (Array.isArray(obj)) {
    return obj.map(cleanObject).filter((item) => item !== undefined);
  }
  if (typeof obj === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      const cleaned = cleanObject(value);
      if (cleaned !== undefined) {
        result[key] = cleaned;
      }
    }
    return Object.keys(result).length > 0 ? result : undefined;
  }
  return obj;
}

/**
 * Merges an existing .devorbit.yml YAML content with incoming changes from the UI.
 *
 * Preserves unedited configuration sections (e.g. no_go_zones, style_guide_paths,
 * model overrides) while applying modifications to specific subsections.
 *
 * @param existingYaml - The raw YAML string from GitHub (or null/empty if none exists)
 * @param incoming - Partial configuration changes submitted from dashboard forms
 * @returns Clean, formatted YAML string
 */
export function mergeDevOrbitConfigs(
  existingYaml: string | null | undefined,
  incoming: PartialDevOrbitConfig
): string {
  let existingObj: Record<string, unknown> = {};

  if (existingYaml && existingYaml.trim()) {
    try {
      const loaded = load(existingYaml);
      if (loaded && typeof loaded === "object" && !Array.isArray(loaded)) {
        existingObj = loaded as Record<string, unknown>;
      }
    } catch (err) {
      console.warn(
        "Failed to parse existing .devorbit.yml; initializing fresh configuration:",
        err
      );
      existingObj = {};
    }
  }

  const merged: Record<string, unknown> = { ...existingObj };

  // 1. Merge no_go_zones
  if (incoming.no_go_zones !== undefined) {
    merged.no_go_zones = incoming.no_go_zones;
  }

  // 2. Merge blast_radius
  if (incoming.blast_radius !== undefined) {
    const existingBlast =
      typeof merged.blast_radius === "object" && merged.blast_radius !== null
        ? (merged.blast_radius as Record<string, unknown>)
        : {};
    merged.blast_radius = {
      ...existingBlast,
      ...incoming.blast_radius,
    };
  }

  // 3. Merge testing
  if (incoming.testing !== undefined) {
    const existingTesting =
      typeof merged.testing === "object" && merged.testing !== null
        ? (merged.testing as Record<string, unknown>)
        : {};
    merged.testing = {
      ...existingTesting,
      ...incoming.testing,
    };
  }

  // 4. Merge model
  if (incoming.model !== undefined) {
    const existingModel =
      typeof merged.model === "object" && merged.model !== null
        ? (merged.model as Record<string, unknown>)
        : {};
    merged.model = {
      ...existingModel,
      ...incoming.model,
    };
  }

  // 5. Merge style_guide_paths
  if (incoming.style_guide_paths !== undefined) {
    merged.style_guide_paths = incoming.style_guide_paths;
  }

  // Sanitize object for clean YAML serialization
  const cleaned = (cleanObject(merged) as Record<string, unknown>) || {};

  return dump(cleaned, {
    indent: 2,
    lineWidth: -1,
    noRefs: true,
    skipInvalid: true,
  });
}

export interface CreateConfigPrOptions {
  repoId: string;
  orgId: string;
  incomingConfig: PartialDevOrbitConfig;
  title?: string;
  body?: string;
  userId?: string;
}

export interface ConfigPrResult {
  prUrl: string;
  prNumber: number;
  branch: string;
}

/**
 * Creates a Pull Request on the target GitHub repository updating .devorbit.yml.
 *
 * Flow:
 * 1. Fetches repo and organization installation credentials.
 * 2. Fetches existing .devorbit.yml on the default branch (gracefully handles 404).
 * 3. Merges incoming updates with existing configuration.
 * 4. Generates a unique, collision-proof branch name (e.g. devorbit/update-config-{timestamp}-{hash}).
 * 5. Commits the updated .devorbit.yml to the new branch.
 * 6. Opens a Pull Request against the default branch.
 */
export async function createConfigPullRequest({
  repoId,
  orgId,
  incomingConfig,
  title,
  body,
  userId,
}: CreateConfigPrOptions): Promise<ConfigPrResult> {
  const [repo] = await db
    .select({
      id: repos.id,
      fullName: repos.fullName,
      defaultBranch: repos.defaultBranch,
      githubRepoId: repos.githubRepoId,
      orgId: repos.orgId,
      installationId: orgs.githubInstallationId,
    })
    .from(repos)
    .innerJoin(orgs, eq(repos.orgId, orgs.id))
    .where(and(eq(repos.id, repoId), eq(repos.orgId, orgId)))
    .limit(1);

  if (!repo) {
    throw new Error(`Repository not found for id: ${repoId}`);
  }

  if (!repo.installationId) {
    throw new Error("Repository does not have an active GitHub App installation");
  }

  const [owner, name] = repo.fullName.split("/");
  if (!owner || !name) {
    throw new Error(`Invalid repository fullName: ${repo.fullName}`);
  }

  const octokit = getInstallationOctokit(repo.installationId);
  const defaultBranch = repo.defaultBranch || "main";

  // 1. Get default branch head commit SHA
  const baseRef = await octokit.git.getRef({
    owner,
    repo: name,
    ref: `heads/${defaultBranch}`,
  });
  const baseSha = baseRef.data.object.sha;

  // 2. Fetch existing .devorbit.yml from default branch (if present)
  let existingContent: string | null = null;
  let existingFileSha: string | null = null;
  let configFilePath = ".devorbit.yml";

  for (const filename of [".devorbit.yml", ".devorbit.yaml"]) {
    try {
      const fileRes = await octokit.repos.getContent({
        owner,
        repo: name,
        path: filename,
        ref: defaultBranch,
      });

      if ("content" in fileRes.data && fileRes.data.content) {
        existingContent = Buffer.from(fileRes.data.content, "base64").toString("utf-8");
        existingFileSha = fileRes.data.sha;
        configFilePath = filename;
        break;
      }
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status !== 404) {
        console.warn(`Unexpected status fetching ${filename} from ${repo.fullName}:`, err);
      }
    }
  }

  // 3. Merge configuration
  const mergedYaml = mergeDevOrbitConfigs(existingContent, incomingConfig);

  // 4. Generate unique collision-proof branch name
  const randomSuffix = crypto.randomBytes(3).toString("hex");
  const branchName = `devorbit/update-config-${Date.now()}-${randomSuffix}`;

  // 5. Create new branch from base commit
  await octokit.git.createRef({
    owner,
    repo: name,
    ref: `refs/heads/${branchName}`,
    sha: baseSha,
  });

  // 6. Commit merged .devorbit.yml to the new branch
  const commitMessage = title || "chore: update DevOrbit configuration";
  await octokit.repos.createOrUpdateFileContents({
    owner,
    repo: name,
    path: configFilePath,
    message: commitMessage,
    content: Buffer.from(mergedYaml, "utf-8").toString("base64"),
    branch: branchName,
    ...(existingFileSha ? { sha: existingFileSha } : {}),
  });

  // 7. Create Pull Request
  const prTitle = title || "chore: update DevOrbit configuration";
  const prBody =
    body ||
    [
      "### Proposed Configuration Changes",
      "",
      "This Pull Request was generated from the DevOrbit Dashboard to update repository guardrails and execution settings in `" +
        configFilePath +
        "`.",
      "",
      "- **Source:** DevOrbit Dashboard UI",
      "- **Target file:** `" + configFilePath + "`",
      ...(userId ? [`- **Proposed by user ID:** \`${userId}\``] : []),
    ].join("\n");

  const pr = await octokit.pulls.create({
    owner,
    repo: name,
    title: prTitle,
    body: prBody,
    head: branchName,
    base: defaultBranch,
  });

  // 8. Tag PR with devorbit label
  try {
    await octokit.issues.addLabels({
      owner,
      repo: name,
      issue_number: pr.data.number,
      labels: ["devorbit"],
    });
  } catch {
    try {
      await octokit.issues.createLabel({
        owner,
        repo: name,
        name: "devorbit",
        color: "5319e7",
        description: "Opened by DevOrbit",
      });
      await octokit.issues.addLabels({
        owner,
        repo: name,
        issue_number: pr.data.number,
        labels: ["devorbit"],
      });
    } catch {
      // Best-effort labeling
    }
  }

  return {
    prUrl: pr.data.html_url,
    prNumber: pr.data.number,
    branch: branchName,
  };
}
