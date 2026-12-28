import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { StreamData, streamText, type CoreMessage } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { chatMessages, chatSessions, db, agentEventLogs, repos, runs } from "@/db";
import { withRole, type RouteParams } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";
import { chatRequestSchema } from "@/lib/validations/chat";
import { buildChatSystemPrompt, type CodebaseChunk } from "@/lib/chat/prompt";
import { fetchRagContext } from "@/lib/chat/rag";
import { findRelevantCode } from "@/lib/ai/vector-search";
import { getByokKey } from "@/lib/byok-client";
import { DEFAULT_CHAT_MODEL, isAllowedModel } from "@/lib/model-catalog";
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
 * Protected with `withRole('contributor')` per Task 60 spec (Contributor+ only).
 *
 * Execution flow:
 * 1. Validates caller authentication and organization role (>= contributor).
 * 2. Resolves repoId from params and validates UUID format (400 if invalid).
 * 3. Verifies repository belongs to orgId and isActive = true (404 if not found or inactive).
 * 4. Parses and validates messages array in request body (400 on invalid input).
 * 5. Extracts the latest user message content as the semantic RAG query.
 * 6. Fetches top codebase chunks using pgvector similarity search (findRelevantCode), strictly scoped to repoId.
 * 7. Formats retrieved chunks into <CodebaseContext> and builds strict anti-hallucination system prompt.
 * 8. Writes an audit trail (runs + agent_event_logs) with a SHA-256 query fingerprint — never raw text.
 * 9. Persists the last user message to the owned chat session (404 if the session
 *    is missing, foreign, or belongs to another user).
 * 10. Streams LLM completion via LiteLLM proxy / OpenAI using Vercel AI SDK (toDataStreamResponse);
 *     onFinish persists the assistant reply with cited file paths and auto-titles new sessions.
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
      ingestionStatus: repos.ingestionStatus,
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

  const { messages, model: requestedModel, sessionId } = parseResult.data;

  // 3. Verify the session belongs to this repo AND the caller — cross-user or
  // foreign-repo sessions are indistinguishable from missing (404).
  const [ownedSession] = await db
    .select({ id: chatSessions.id, title: chatSessions.title })
    .from(chatSessions)
    .where(
      and(
        eq(chatSessions.id, sessionId),
        eq(chatSessions.repoId, targetRepoId),
        eq(chatSessions.userId, user.id)
      )
    )
    .limit(1);

  if (!ownedSession) {
    return NextResponse.json({ error: "Chat session not found" }, { status: 404 });
  }

  // 3b. Enforce monthly chat queries quota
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

  // 5. Retrieve RAG chunks: try direct pgvector similarity search, fallback to FastAPI if needed
  let ragChunks: CodebaseChunk[] = [];
  try {
    ragChunks = await findRelevantCode(searchQuery, targetRepoId, 5, orgId);
  } catch (error) {
    console.warn(`[Project Brain Chat] findRelevantCode error: ${(error as Error).message}`);
  }

  if (ragChunks.length === 0) {
    try {
      const fastApiChunks = await fetchRagContext(targetRepoId, searchQuery);
      if (fastApiChunks.length > 0) {
        ragChunks = fastApiChunks;
      }
    } catch {
      // Non-fatal
    }
  }

  const isUnindexed =
    existingRepo.ingestionStatus === "pending" || existingRepo.ingestionStatus === "error";

  // 6. Assemble system prompt with strict <CodebaseContext> instructions and injection protection
  const systemPrompt = buildChatSystemPrompt(existingRepo.fullName, ragChunks, { isUnindexed });

  // 7. Configure LiteLLM proxy via AI SDK
  const litellmProxyUrl = process.env.LITELLM_PROXY_URL || "http://localhost:4000";
  const baseURL = litellmProxyUrl.endsWith("/v1")
    ? litellmProxyUrl
    : `${litellmProxyUrl.replace(/\/+$/, "")}/v1`;

  const litellmApiKey =
    process.env.LITELLM_MASTER_KEY || process.env.OPENAI_API_KEY || "devorbyx_litellm_proxy_key";

  // Task 117: client-supplied model is validated against the catalog —
  // unvalidated bypass removed; unknown names fall back to config default.
  const selectedModel = isAllowedModel(requestedModel ?? "")
    ? (requestedModel as string)
    : process.env.AI_CHAT_MODEL || process.env.AI_CONTEXT_MODEL || DEFAULT_CHAT_MODEL;

  // BYOK (Task 114): tenant key travels in the request BODY as `api_key`
  // (LiteLLM clientside credentials); Bearer stays the platform key.
  const chatProvider = selectedModel.startsWith("anthropic/") ? "anthropic" : "openai";
  const byokKey = await getByokKey(orgId, chatProvider);

  const withByokFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (!byokKey || !init?.body || typeof init.body !== "string") {
      return fetch(input, init);
    }
    const parsedBody = JSON.parse(init.body);
    return fetch(input, {
      ...init,
      body: JSON.stringify({ ...parsedBody, api_key: byokKey }),
    });
  };

  const openai = createOpenAI({
    baseURL,
    apiKey: litellmApiKey,
    fetch: withByokFetch as typeof fetch,
  });

  const coreMessages: CoreMessage[] = messages.map((m) => ({
    role: m.role as "user" | "assistant" | "system",
    content: m.content,
  }));

  // 8. Write audit trail (runs + agent_event_logs). Never logs raw query text —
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

  // 8b. Persist ONLY the last user message — the client sends the full
  // history (incl. hydrated messages); re-inserting all of them would
  // duplicate every turn.
  if (lastUserMessage) {
    await db.insert(chatMessages).values({
      sessionId,
      role: "user",
      content: lastUserMessage.content,
    });
  }

  try {
    // Surface RAG source file paths and structured citations with line numbers.
    const sources = ragChunks
      .map((c) => {
        const filePath =
          c.filePath ||
          ("file_path" in c ? c.file_path : null) ||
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
        const chunkText =
          ("codeChunk" in c && typeof c.codeChunk === "string" ? c.codeChunk : undefined) ??
          ("chunk_text" in c && typeof c.chunk_text === "string" ? c.chunk_text : undefined) ??
          "";
        const snippet = chunkText ? chunkText.slice(0, 300) : null;
        const citationLabel = startLine
          ? `${filePath}:${startLine}${endLine && endLine !== startLine ? `-${endLine}` : ""}`
          : filePath;

        return {
          filePath,
          startLine,
          endLine,
          chunkType: (c.chunkType ||
            ("chunk_type" in c ? c.chunk_type : undefined) ||
            "code") as string,
          similarity:
            typeof c.similarity === "number" ? Math.round(c.similarity * 100) / 100 : null,
          citationLabel,
          snippet,
        };
      })
      .filter((s): s is NonNullable<typeof s> => Boolean(s));

    const citedFiles = Array.from(new Set(sources.map((s) => s.citationLabel)));

    const stream = streamText({
      model: openai(selectedModel),
      system: systemPrompt,
      messages: coreMessages,
      onFinish: async ({ text }) => {
        // Persistence is best-effort: a DB failure here must never break the
        // already-streaming response.
        try {
          await db.insert(chatMessages).values({
            sessionId,
            role: "assistant",
            content: text,
            contextUsed: citedFiles,
          });

          const updateSet: { updatedAt: Date; title?: string } = { updatedAt: new Date() };
          if (ownedSession.title === "New Conversation" && lastUserMessage?.content) {
            const firstLine = lastUserMessage.content.trim().split("\n")[0].trim();
            updateSet.title = firstLine.length > 60 ? `${firstLine.slice(0, 57)}...` : firstLine;
          }
          await db.update(chatSessions).set(updateSet).where(eq(chatSessions.id, sessionId));
        } catch (persistError: unknown) {
          console.error(
            `[Project Brain Chat] Message persistence failed: ${(persistError as Error).message}`
          );
        }
      },
    });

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
