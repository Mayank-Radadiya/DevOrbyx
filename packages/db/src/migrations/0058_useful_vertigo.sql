CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TABLE "code_embeddings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repo_id" uuid NOT NULL,
	"file_path" varchar(1024) NOT NULL,
	"chunk_index" integer NOT NULL,
	"content" text NOT NULL,
	"embedding" vector(1536) NOT NULL,
	"commit_sha" varchar(255) NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "code_embeddings" ADD CONSTRAINT "code_embeddings_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "code_embeddings_embedding_hnsw_idx" ON "code_embeddings" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "code_embeddings_repo_id_idx" ON "code_embeddings" USING btree ("repo_id");--> statement-breakpoint
CREATE INDEX "code_embeddings_repo_id_file_path_idx" ON "code_embeddings" USING btree ("repo_id","file_path");--> statement-breakpoint
CREATE INDEX "code_embeddings_repo_commit_sha_idx" ON "code_embeddings" USING btree ("repo_id","commit_sha");
