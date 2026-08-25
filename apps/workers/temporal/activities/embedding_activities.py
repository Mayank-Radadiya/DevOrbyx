"""Compatibility shim re-exporting app.activities.embedding_activities."""

from app.activities.embedding_activities import (
    chunk_codebase_activity,
    cleanup_clone_directory_activity,
    clear_repo_code_embeddings_activity,
    delete_code_embeddings_for_files_activity,
    embed_and_upsert_activity,
    fetch_and_filter_activity,
    fetch_and_filter_specific_files_activity,
)

__all__ = [
    "chunk_codebase_activity",
    "cleanup_clone_directory_activity",
    "clear_repo_code_embeddings_activity",
    "delete_code_embeddings_for_files_activity",
    "embed_and_upsert_activity",
    "fetch_and_filter_activity",
    "fetch_and_filter_specific_files_activity",
]
