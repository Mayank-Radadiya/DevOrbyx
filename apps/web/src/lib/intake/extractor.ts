import { z } from "zod";

export interface ExtractedIntakeContext {
  title: string;
  description: string;
  likely_repo: string | null;
  referenced_files: string[];
  referenced_errors: string[];
}

export interface AvailableRepo {
  id: string;
  fullName: string;
}

export interface ExtractIntakeParams {
  rawText: string;
  subject?: string;
  orgId: string;
  userId?: string;
  availableRepos?: AvailableRepo[];
}

export interface ExtractIntakeResult {
  context: ExtractedIntakeContext;
  suggestedRepoId: string | null;
}

const ExtractedContextSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  likely_repo: z.string().nullable().optional(),
  referenced_files: z.array(z.string()).catch([]).default([]),
  referenced_errors: z.array(z.string()).catch([]).default([]),
});

/**
 * Checks whether a message has minimal substance or context (e.g. "please check this").
 */
function isLowContext(text: string): boolean {
  const cleaned = text.trim().toLowerCase();
  if (cleaned.length < 30) return true;
  const lowContextPhrases = [
    "please check this",
    "please check",
    "take a look",
    "can you look at this",
    "check this out",
    "see this",
    "broken",
    "help",
    "fyi",
    "look into this",
  ];
  return lowContextPhrases.some(
    (phrase) => cleaned === phrase || cleaned === `${phrase}.` || cleaned === `${phrase}!`
  );
}

/**
 * Fallback parser if LiteLLM is unavailable or unparseable.
 */
function buildFallbackContext(rawText: string, subject?: string): ExtractedIntakeContext {
  const trimmed = rawText.trim();
  const title = subject?.trim()
    ? subject.trim()
    : trimmed.length > 0
      ? trimmed.split("\n")[0].slice(0, 100)
      : "Inbound Intake Record";

  const isLow = isLowContext(rawText);
  const description = isLow
    ? `User reported an issue with limited context. Original message:\n\n> ${trimmed || "(Empty body)"}\n\n*Note: Flagged for user review due to low context.*`
    : trimmed || "No description provided.";

  // Best-effort regex extraction for files and errors in fallback mode
  const fileRegex = /(?:\/?[a-zA-Z0-9_.-]+)+\/[a-zA-Z0-9_.-]+\.[a-zA-Z0-9]+/g;
  const files = Array.from(new Set(rawText.match(fileRegex) || [])).slice(0, 20);

  const errorRegex =
    /(?:(?:Error|Exception|Fatal|Fail):\s*[^\n]+|Traceback[^\n]*[\s\S]*?(?=\n\n|$))/gi;
  const errors = Array.from(new Set(rawText.match(errorRegex) || [])).slice(0, 10);

  return {
    title: title.slice(0, 255),
    description,
    likely_repo: null,
    referenced_files: files,
    referenced_errors: errors,
  };
}

/**
 * Matches extracted likely_repo against the organization's verified repositories.
 * Enforces strict tenant isolation: repos not belonging to the org are ignored.
 * If ambiguous or not found, resolves to null.
 */
export function resolveSuggestedRepo(
  likelyRepo: string | null | undefined,
  availableRepos: AvailableRepo[] = []
): string | null {
  if (!likelyRepo || !Array.isArray(availableRepos) || availableRepos.length === 0) return null;

  const candidate = likelyRepo.trim().toLowerCase();

  // Exact match on fullName (e.g., "org/repo-name")
  const exactMatch = availableRepos.find(
    (r) => r?.fullName && r.fullName.toLowerCase() === candidate
  );
  if (exactMatch) return exactMatch.id;

  // Match by repo name part (e.g. "repo-name" matching "org/repo-name")
  const repoMatches = availableRepos.filter((r) => {
    if (!r?.fullName) return false;
    const parts = r.fullName.toLowerCase().split("/");
    const repoName = parts[parts.length - 1];
    return repoName === candidate || candidate.includes(repoName);
  });

  if (repoMatches.length === 1) {
    return repoMatches[0].id;
  }

  // Ambiguous or not found
  return null;
}

/**
 * Extracts structured issue context from raw inbound text using LiteLLM.
 * Calls LiteLLM proxy with tenant and user metadata to trigger mandatory
 * secret/PII redaction and budget check pre-hooks.
 */
export async function extractIntakeContext(
  params: ExtractIntakeParams
): Promise<ExtractIntakeResult> {
  const { rawText, subject, orgId, userId, availableRepos = [] } = params;
  const reposList = Array.isArray(availableRepos) ? availableRepos : [];

  const repoListStr =
    reposList.length > 0 ? reposList.map((r) => r.fullName).join(", ") : "None available";

  const systemPrompt = `You are DevOrbit's Zero-Click Issue Intake Agent. Your job is to extract structured issue metadata from inbound communications (emails, bug reports, or Slack messages).

You MUST respond ONLY with a raw JSON object (strictly no markdown fences, no \`\`\`json, no preamble, no trailing text) with this exact schema:
{
  "title": "<concise, actionable issue title>",
  "description": "<structured problem statement with reproduction context>",
  "likely_repo": "<name of target repository if identifiable from available repositories, or null>",
  "referenced_files": ["<file path 1>", "<file path 2>"],
  "referenced_errors": ["<error message or stack trace 1>"]
}

Guidelines:
1. Low-Context Messages: If the message is short, vague, or lacks sufficient substance (e.g., "please check this", "it crashed", "help"), set title to "User Reported Issue: Limited Context Provided" and write a structured description noting limited reproduction context, quoting the original message, and flagging it for human review.
2. Available Repositories: [${repoListStr}]. If a repository is mentioned or clearly identifiable, return its name. If ambiguous or unmentioned, set likely_repo to null.
3. Referenced Files: Extract all file paths or code locations mentioned in text or stack traces.
4. Referenced Errors: Extract all stack traces, exception messages, and error codes.`;

  const userPrompt = subject ? `Subject: ${subject}\n\nBody:\n${rawText}` : rawText;

  const proxyUrl = process.env.LITELLM_PROXY_URL || "http://localhost:4000";
  const baseURL = proxyUrl.endsWith("/v1") ? proxyUrl : `${proxyUrl.replace(/\/+$/, "")}/v1`;

  const masterKey =
    process.env.LITELLM_MASTER_KEY || process.env.OPENAI_API_KEY || "devorbyx_litellm_proxy_key";
  const model = process.env.LITELLM_MODEL || "gpt-4o-mini";

  try {
    const res = await fetch(`${baseURL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${masterKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        metadata: {
          org_id: orgId,
          ...(userId ? { user_id: userId } : {}),
        },
        litellm_metadata: {
          org_id: orgId,
          ...(userId ? { user_id: userId } : {}),
        },
      }),
    });

    if (!res.ok) {
      console.warn(
        `[Intake Extractor] LiteLLM call failed with status ${res.status}, using fallback.`
      );
      const fallback = buildFallbackContext(rawText, subject);
      return {
        context: fallback,
        suggestedRepoId: resolveSuggestedRepo(fallback.likely_repo, availableRepos),
      };
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };

    const rawContent = data.choices?.[0]?.message?.content ?? "";
    const cleanJson = rawContent
      .replace(/^```(?:json)?\s*/im, "")
      .replace(/\s*```\s*$/m, "")
      .trim();

    if (!cleanJson) {
      const fallback = buildFallbackContext(rawText, subject);
      return {
        context: fallback,
        suggestedRepoId: resolveSuggestedRepo(fallback.likely_repo, availableRepos),
      };
    }

    const parsedJson = JSON.parse(cleanJson);
    const validated = ExtractedContextSchema.parse(parsedJson);

    const context: ExtractedIntakeContext = {
      title: validated.title.slice(0, 255),
      description: validated.description,
      likely_repo: validated.likely_repo || null,
      referenced_files: Array.isArray(validated.referenced_files) ? validated.referenced_files : [],
      referenced_errors: Array.isArray(validated.referenced_errors)
        ? validated.referenced_errors
        : [],
    };

    // If message was low-context, ensure description is flagged for user review
    if (isLowContext(rawText)) {
      if (!context.description.toLowerCase().includes("flagged for user review")) {
        context.description += "\n\n*Note: Flagged for user review due to low context.*";
      }
    }

    const suggestedRepoId = resolveSuggestedRepo(context.likely_repo, availableRepos);

    return {
      context,
      suggestedRepoId,
    };
  } catch (err) {
    console.error("[Intake Extractor] Error executing extraction LLM prompt:", err);
    const fallback = buildFallbackContext(rawText, subject);
    return {
      context: fallback,
      suggestedRepoId: resolveSuggestedRepo(fallback.likely_repo, availableRepos),
    };
  }
}
