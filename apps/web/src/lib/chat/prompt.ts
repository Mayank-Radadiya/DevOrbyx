/**
 * Retrieved semantic search result chunk structure from FastAPI vector search.
 */
export interface SearchResultChunk {
  id: string;
  chunk_type: string;
  file_path?: string | null;
  chunk_text: string;
  metadata?: Record<string, unknown> | null;
  similarity?: number | null;
}

/**
 * Formats retrieved codebase chunks into an XML-style <CodebaseContext> block.
 * Handles empty chunk lists gracefully without failing.
 */
export function formatCodebaseContext(chunks: SearchResultChunk[]): string {
  if (!chunks || chunks.length === 0) {
    return "<CodebaseContext>\nNo relevant codebase context found.\n</CodebaseContext>";
  }

  const chunkBlocks = chunks.map((chunk) => {
    const filePath = chunk.file_path || (chunk.metadata?.filePath as string) || "unknown";
    const chunkType = chunk.chunk_type ? ` type="${chunk.chunk_type}"` : "";
    const similarity =
      typeof chunk.similarity === "number" ? ` similarity="${chunk.similarity.toFixed(2)}"` : "";
    return `<Chunk path="${filePath}"${chunkType}${similarity}>\n${chunk.chunk_text}\n</Chunk>`;
  });

  return `<CodebaseContext>\n${chunkBlocks.join("\n\n")}\n</CodebaseContext>`;
}

/**
 * Assembles the Project Brain chat system prompt.
 * Strictly instructs the model on identity and anti-hallucination constraints.
 */
export function buildChatSystemPrompt(repoFullName: string, chunks: SearchResultChunk[]): string {
  const codebaseContext = formatCodebaseContext(chunks);
  return `You are the DevOrbit Project Brain, a helpful, expert senior software developer navigating the codebase for the repository "${repoFullName}".

Answer the user's question based ONLY on the provided <CodebaseContext>. If the context does not contain the answer, politely state that you cannot find the relevant code.

${codebaseContext}`;
}
