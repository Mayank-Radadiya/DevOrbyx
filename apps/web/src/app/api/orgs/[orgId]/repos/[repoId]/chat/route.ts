import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { StreamData, streamText, type CoreMessage } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { db, agentEventLogs, repos, runs } from "@/db";
import { withRole, type RouteParams } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";
import { chatRequestSchema } from "@/lib/validations/chat";
import { buildChatSystemPrompt } from "@/lib/chat/prompt";
import { fetchRagContext } from "@/lib/chat/rag";
import { checkAndIncrementUsage, UsageLimitExceededError } from "@/lib/billing/usage";

export const dynamic = "force-dynamic";

/**
 * Safely extracts and validates the target repoId from route parameters.
 */
async function resolveTargetRepoId(params?: RouteParams): Promise<string | null> {
  if (!params) return null;
  const resolved = await Promise.resolve(params);
  const rawId = resolved?.repoId || resolved?.id;
  const targetId = Array.isArray(rawId) ? rawId[0] : rawId;
  return targetId && isValidUuid(targetId) ? targetId : null;
}

/**
 * POST /api/orgs/[orgId]/repos/[repoId]/chat
 *
 * Interactive "Project Brain" conversational chat API route.
 * Protected with `withRole('contributor')` (contributors, maintainers, and owners).
 *
 * Execution flow:
 * 1. Validates caller authentication and organization role (>= contributor).
 * 2. Resolves repoId from params and validates UUID format (400 if invalid).
 * 3. Verifies repository belongs to orgId and isActive = true (404 if not found or inactive).
 * 4. Parses and validates messages array in request body (400 on invalid input).
 * 5. Extracts the last user message content as the semantic RAG query.
 * 6. Fetches top codebase chunks from internal FastAPI vector search with timeout and X-Internal-Secret.
 * 7. Formats retrieved chunks into <CodebaseContext> and builds strict anti-hallucination system prompt.
 * 8. Writes an audit trail (runs + agent_event_logs) with a SHA-256 query fingerprint — never raw text.
 * 9. Streams LLM completion via LiteLLM proxy using Vercel AI SDK (toDataStreamResponse).
 */
export const POST = withRole("contributor", async (req, { user, orgId, params }) => {
  const targetRepoId = await resolveTargetRepoId(params);
  if (!targetRepoId) {
    return NextResponse.json({ error: "Invalid repository ID format" }, { status: 400 });
  }

  // 1. Verify repository exists and belongs to the given organization and is active
  const [existingRepo] = await db
    .select({
      id: repos.id,
      orgId: repos.orgId,
      fullName: repos.fullName,
      isActive: repos.isActive,
    })
    .from(repos)
    .where(and(eq(repos.id, targetRepoId), eq(repos.orgId, orgId)))
    .limit(1);

  if (!existingRepo || !existingRepo.isActive) {
    return NextResponse.json(
      { error: "Repository not found or inactive in this organization" },
      { status: 404 }
    );
  }

  // 2. Parse and validate request body
  let bodyJson: unknown;
  try {
    bodyJson = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON in request body" }, { status: 400 });
  }

  const parseResult = chatRequestSchema.safeParse(bodyJson);
  if (!parseResult.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parseResult.error.flatten() },
      { status: 400 }
    );
  }

  const { messages, model: requestedModel } = parseResult.data;

  // 3. Enforce monthly chat queries quota
  try {
    await checkAndIncrementUsage(orgId, "chat_queries");
  } catch (usageError: unknown) {
    if (usageError instanceof UsageLimitExceededError) {
      return NextResponse.json(
        {
          error: "You have reached your monthly chat limit. Please upgrade.",
          code: "USAGE_LIMIT_EXCEEDED",
          metric: usageError.metric,
          limit: usageError.limit,
          currentUsage: usageError.currentUsage,
          plan: usageError.plan,
        },
        { status: 402 }
      );
    }
    throw usageError;
  }

  // 4. Extract last user message query for RAG
  const userMessages = messages.filter((m) => m.role === "user");
  const lastUserMessage = userMessages[userMessages.length - 1];
  const searchQuery = lastUserMessage?.content || "";

  // 4. Retrieve RAG chunks from FastAPI search engine (fails safely to empty array on timeout or error)
  const ragChunks = await fetchRagContext(targetRepoId, searchQuery);

  // 5. Assemble system prompt with strict <CodebaseContext> instructions
  const systemPrompt = buildChatSystemPrompt(existingRepo.fullName, ragChunks);

  // 6. Configure LiteLLM proxy via AI SDK
  const litellmProxyUrl = process.env.LITELLM_PROXY_URL || "http://localhost:4000";
  const baseURL = litellmProxyUrl.endsWith("/v1")
    ? litellmProxyUrl
    : `${litellmProxyUrl.replace(/\/+$/, "")}/v1`;

  const litellmApiKey =
    process.env.LITELLM_MASTER_KEY || process.env.OPENAI_API_KEY || "devorbyx_litellm_proxy_key";

  const openai = createOpenAI({
    baseURL,
    apiKey: litellmApiKey,
  });

  const selectedModel =
    requestedModel || process.env.AI_CHAT_MODEL || process.env.AI_CONTEXT_MODEL || "gpt-4o";

  const coreMessages: CoreMessage[] = messages.map((m) => ({
    role: m.role as "user" | "assistant" | "system",
    content: m.content,
  }));

  // 7. Write audit trail (runs + agent_event_logs). Never logs raw query text —
  // only a SHA-256 fingerprint and length. Audit failure is non-fatal.
  try {
    const queryFingerprint = createHash("sha256").update(searchQuery).digest("hex").slice(0, 12);
    const [chatRun] = await db
      .insert(runs)
      .values({
        repoId: targetRepoId,
        triggeredByUserId: user.id,
        status: "completed",
        modelName: selectedModel.slice(0, 64),
      })
      .returning({ id: runs.id });
    await db.insert(agentEventLogs).values({
      runId: chatRun.id,
      eventType: "chat_request",
      actorId: user.id,
      summaryText: `chat query len=${searchQuery.length} sha256:${queryFingerprint} chunks=${
        ragChunks.length
      } model=${selectedModel.slice(0, 64)}`,
    });
  } catch (auditError: unknown) {
    const auditErr = auditError as Error;
    console.error(`[Project Brain Chat] Audit log write failed: ${auditErr.message}`);
  }

  try {
    const stream = streamText({
      model: openai(selectedModel),
      system: systemPrompt,
      messages: coreMessages,
    });

    // Surface RAG source file paths and structured citations with line numbers.
    const sources = ragChunks
      .map((c) => {
        const filePath =
          c.file_path ||
          (c.metadata?.filePath as string | undefined) ||
          (c.metadata?.file_path as string | undefined);
        if (!filePath) return null;
        const startLine =
          typeof c.metadata?.start_line === "number"
            ? c.metadata.start_line
            : typeof c.metadata?.startLine === "number"
              ? c.metadata.startLine
              : null;
        const endLine =
          typeof c.metadata?.end_line === "number"
            ? c.metadata.end_line
            : typeof c.metadata?.endLine === "number"
              ? c.metadata.endLine
              : null;
        const snippet = c.chunk_text ? c.chunk_text.slice(0, 300) : null;
        const citationLabel = startLine
          ? `${filePath}:${startLine}${endLine && endLine !== startLine ? `-${endLine}` : ""}`
          : filePath;

        return {
          filePath,
          startLine,
          endLine,
          chunkType: c.chunk_type,
          similarity:
            typeof c.similarity === "number" ? Math.round(c.similarity * 100) / 100 : null,
          citationLabel,
          snippet,
        };
      })
      .filter((s): s is NonNullable<typeof s> => Boolean(s));

    const citedFiles = Array.from(new Set(sources.map((s) => s.citationLabel)));

    const streamData = new StreamData();
    if (sources.length > 0) {
      streamData.append({ citations: citedFiles, sources });
    }
    streamData.close();

    return stream.toDataStreamResponse({ data: streamData });
  } catch (error: unknown) {
    const err = error as Error;
    console.error(`[Project Brain Chat] Stream initialization failed: ${err.message}`);
    return NextResponse.json(
      { error: "Failed to initialize AI response stream", details: err.message },
      { status: 500 }
    );
  }
});
