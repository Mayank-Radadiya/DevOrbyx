"""Compatibility shim re-exporting app.activities.docs_activities."""

from app.activities.docs_activities import (
    DEFAULT_DOCS_MODEL,
    DOCS_SYNTHESIS_SYSTEM_PROMPT,
    TARGETED_QUERIES,
    create_fallback_docs,
    ensure_required_headers,
    format_chunks_for_prompt,
    retrieve_all_docs_context_activity,
    retrieve_api_surface_context_activity,
    retrieve_architecture_context_activity,
    retrieve_modules_context_activity,
    retrieve_patterns_context_activity,
    save_docs_activity,
    synthesize_docs_activity,
    targeted_rag_search,
)

__all__ = [
    "DEFAULT_DOCS_MODEL",
    "DOCS_SYNTHESIS_SYSTEM_PROMPT",
    "TARGETED_QUERIES",
    "create_fallback_docs",
    "ensure_required_headers",
    "format_chunks_for_prompt",
    "retrieve_all_docs_context_activity",
    "retrieve_api_surface_context_activity",
    "retrieve_architecture_context_activity",
    "retrieve_modules_context_activity",
    "retrieve_patterns_context_activity",
    "save_docs_activity",
    "synthesize_docs_activity",
    "targeted_rag_search",
]
