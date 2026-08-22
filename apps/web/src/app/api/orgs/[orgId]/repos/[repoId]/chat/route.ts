import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { StreamData, streamText, type CoreMessage } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { db, repos } from "@/db";
import { withRole, type RouteParams } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";
import { chatRequestSchema } from "@/lib/validations/chat";
import { buildChatSystemPrompt } from "@/lib/chat/prompt";
import { fetchRagContext } from "@/lib/chat/rag";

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
 * 8. Streams LLM completion via LiteLLM proxy using Vercel AI SDK (toDataStreamResponse).
 */
export const POST = withRole("contributor", async (req: NextRequest, { orgId, params }) => {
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

  // 3. Extract last user message query for RAG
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

  try {
    const stream = streamText({
      model: openai(selectedModel),
      system: systemPrompt,
      messages: coreMessages,
    });

    // Surface RAG source file paths to the client for citation display.
    // Only file paths are sent — chunk text stays server-side.
    const citedFiles = Array.from(
      new Set(
        ragChunks
          .map((c) => c.file_path || (c.metadata?.filePath as string | undefined))
          .filter((p): p is string => Boolean(p))
      )
    );
    const streamData = new StreamData();
    if (citedFiles.length > 0) {
      streamData.append({ citations: citedFiles });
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
