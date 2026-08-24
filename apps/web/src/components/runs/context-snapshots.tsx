"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Paperclip } from "lucide-react";
import type { ModelParametersPayload, RagChunkPayload } from "@devorbyx/shared-types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export interface SnapshotView {
  stepNumber: number;
  repoCommitSha: string;
  fullSystemPrompt: string;
  fullUserPrompt: string;
  retrievedRagChunks: RagChunkPayload[];
  modelName: string;
  modelParameters: ModelParametersPayload;
  rawLlmResponse: string;
}

const RAW_PREVIEW_CHARS = 800;

function ChunkList({ chunks, repoFullName }: { chunks: RagChunkPayload[]; repoFullName: string }) {
  if (!chunks.length) {
    return <p className="text-muted-foreground text-xs">No RAG chunks retrieved.</p>;
  }
  return (
    <ul className="space-y-1.5">
      {chunks.map((chunk, i) => {
        const query = chunk.query as string | undefined;
        const excerpt = chunk.excerpt as string | undefined;
        return (
          <li key={i} className="flex items-start gap-1.5 text-xs">
            <Paperclip className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
            <span>
              {chunk.filePath ? (
                <a
                  href={`https://github.com/${repoFullName}/blob/HEAD/${chunk.filePath}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono underline-offset-2 hover:underline"
                >
                  {chunk.filePath}
                  {chunk.startLine ? `:${chunk.startLine}` : ""}
                </a>
              ) : (
                <span className="font-mono">{query ?? "excerpt"}</span>
              )}
              {typeof chunk.similarity === "number" && (
                <span className="ml-1.5 text-muted-foreground">
                  sim {chunk.similarity.toFixed(3)}
                </span>
              )}
              {(chunk.content || excerpt) && (
                <span className="block truncate text-muted-foreground">
                  {(chunk.content || excerpt || "").slice(0, 200)}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function ContextSnapshots({
  snapshots,
  repoFullName,
}: {
  snapshots: SnapshotView[];
  repoFullName: string;
}) {
  const [openSteps, setOpenSteps] = useState<Set<number>>(new Set());

  const toggle = (step: number) => {
    setOpenSteps((prev) => {
      const next = new Set(prev);
      if (next.has(step)) next.delete(step);
      else next.add(step);
      return next;
    });
  };

  const sorted = useMemo<SnapshotView[]>(
    () => [...snapshots].sort((a, b) => a.stepNumber - b.stepNumber),
    [snapshots]
  );

  return (
    <section aria-label="Context snapshots" className="space-y-2">
      <h2 className="font-semibold text-foreground">Context Snapshots</h2>
      {!sorted.length ? (
        <p className="text-muted-foreground text-sm">No snapshots recorded for this run.</p>
      ) : (
        <div className="space-y-2">
          {sorted.map((s) => {
            const open = openSteps.has(s.stepNumber);
            return (
              <div key={s.stepNumber} className="rounded-lg border border-border/60">
                <Button
                  variant="ghost"
                  size="sm"
                  className="flex w-full items-center justify-between font-mono text-xs"
                  onClick={() => toggle(s.stepNumber)}
                  aria-expanded={open}
                >
                  <span>
                    Step {s.stepNumber} · {s.modelName} · {s.repoCommitSha.slice(0, 7)}
                  </span>
                  <ChevronDown
                    className={`size-4 transition-transform ${open ? "rotate-180" : ""}`}
                  />
                </Button>
                {open && (
                  <div className="space-y-3 border-t border-border/60 p-3 text-sm">
                    <div>
                      <Badge variant="outline" className="mb-1">
                        system prompt
                      </Badge>
                      <pre className="max-h-48 overflow-auto rounded bg-muted/50 p-2 text-xs whitespace-pre-wrap">
                        {s.fullSystemPrompt}
                      </pre>
                    </div>
                    <div>
                      <Badge variant="outline" className="mb-1">
                        user messages
                      </Badge>
                      <pre className="max-h-48 overflow-auto rounded bg-muted/50 p-2 text-xs whitespace-pre-wrap">
                        {s.fullUserPrompt}
                      </pre>
                    </div>
                    <div>
                      <Badge variant="outline" className="mb-1">
                        RAG chunks ({s.retrievedRagChunks.length})
                      </Badge>
                      <ChunkList chunks={s.retrievedRagChunks} repoFullName={repoFullName} />
                    </div>
                    <div>
                      <Badge variant="outline" className="mb-1">
                        raw LLM response
                      </Badge>
                      <pre className="overflow-auto rounded bg-muted/50 p-2 text-xs whitespace-pre-wrap">
                        {s.rawLlmResponse.length > RAW_PREVIEW_CHARS &&
                        !openSteps.has(-s.stepNumber - 1)
                          ? `${s.rawLlmResponse.slice(0, RAW_PREVIEW_CHARS)}…`
                          : s.rawLlmResponse}
                      </pre>
                      {s.rawLlmResponse.length > RAW_PREVIEW_CHARS && (
                        <Button
                          variant="link"
                          size="sm"
                          className="h-auto px-0 text-xs"
                          onClick={() => toggle(-s.stepNumber - 1)}
                        >
                          {openSteps.has(-s.stepNumber - 1) ? "Show less" : "Show full response"}
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
