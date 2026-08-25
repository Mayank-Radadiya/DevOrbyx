"""Temporal Activities for Vector Database Codebase Embedding (RAG) (Epic 25, Task 136).

Orchestrates full and incremental ingestion:
1. fetch_and_filter_activity: Clones repo, filters binaries, respects .gitignore, excludes secrets
2. chunk_codebase_activity: Language-aware splitting into semantic chunks with overlap
3. embed_and_upsert_activity: Batches OpenAI embedding API requests (text-embedding-3-small)
4. delete_code_embeddings_for_files_activity: Deletes vector chunks for modified/removed files
5. clear_repo_code_embeddings_activity: Clears existing embeddings for full re-index
6. fetch_and_filter_specific_files_activity: Sparse fetch for incremental push sync
7. cleanup_clone_directory_activity: Ephemeral directory cleanup
"""

import asyncio
import fnmatch
import logging
import os
import uuid as uuid_pkg
from pathlib import Path
from typing import Any

from temporalio import activity

from app.core.database import get_db_pool
from app.ingestion.embedder import (
    DEFAULT_EMBEDDING_MODEL,
    call_litellm_embeddings,
    normalize_uuid,
)
from app.security.secret_scanner import _REGEX_RULES
from app.services.github_auth import get_installation_access_token
from app.services.repo_cloner import (
    cleanup_clone,
    clone_repository,
    mask_git_credentials,
)

logger = logging.getLogger("devorbyx.activities.embedding_activities")

# -----------------------------------------------------------------------------
# Configuration & Filtering Constants
# -----------------------------------------------------------------------------

DEFAULT_BATCH_SIZE: int = 100
MAX_FILE_SIZE_BYTES: int = 1024 * 1024  # 1 MB
DEFAULT_CHUNK_CHARS: int = 2000  # ~500-700 tokens
DEFAULT_OVERLAP_CHARS: int = 200

IGNORED_DIRECTORIES = frozenset(
    {
        "node_modules",
        ".git",
        ".github",
        ".turbo",
        ".next",
        "dist",
        "build",
        "out",
        "target",
        "__pycache__",
        ".venv",
        "venv",
        "env",
        ".pytest_cache",
        ".ruff_cache",
        ".idea",
        ".vscode",
        "coverage",
        ".husky",
        "tmp",
        ".temp",
        ".cache",
        ".drizzle",
        ".nyc_output",
        "vendor",
    }
)

IGNORED_FILE_NAMES = frozenset(
    {
        "package-lock.json",
        "pnpm-lock.yaml",
        "yarn.lock",
        "bun.lockb",
        "poetry.lock",
        "Pipfile.lock",
        "Cargo.lock",
        "composer.lock",
        "uv.lock",
        "flake.lock",
        ".DS_Store",
        "Thumbs.db",
    }
)

# Strict Secret Blocklist (Critical Security Constraint)
SECRET_EXACT_NAMES = frozenset(
    {
        ".env",
        ".env.local",
        ".env.development",
        ".env.production",
        ".env.test",
        ".env.staging",
        "secrets.json",
        "secrets.yml",
        "secrets.yaml",
        "credentials.json",
        "gcloud-credentials.json",
        "service-account.json",
        "id_rsa",
        "id_dsa",
        "id_ecdsa",
        "id_ed25519",
        "id_rsa.pub",
        "id_dsa.pub",
        "id_ecdsa.pub",
        "id_ed25519.pub",
    }
)

SECRET_FILE_EXTENSIONS = frozenset(
    {
        ".pem",
        ".key",
        ".pkcs12",
        ".pfx",
        ".p12",
        ".cer",
        ".crt",
        ".der",
        ".kdbx",
        ".keystore",
    }
)

IGNORED_EXTENSIONS = frozenset(
    {
        # Images & Media
        ".png",
        ".jpg",
        ".jpeg",
        ".gif",
        ".ico",
        ".svg",
        ".webp",
        ".bmp",
        ".tiff",
        ".mp3",
        ".mp4",
        ".wav",
        ".avi",
        ".mov",
        ".mkv",
        # Archives & Binaries
        ".zip",
        ".tar",
        ".gz",
        ".7z",
        ".rar",
        ".exe",
        ".dll",
        ".so",
        ".dylib",
        ".bin",
        ".iso",
        ".wasm",
        # Fonts & Binary Docs
        ".pdf",
        ".woff",
        ".woff2",
        ".ttf",
        ".eot",
        ".otf",
        ".doc",
        ".docx",
        # Database & Logs & Source Maps
        ".sqlite",
        ".db",
        ".log",
        ".map",
    }
)

INSERT_CODE_EMBEDDING_SQL = """
    INSERT INTO code_embeddings (
        id,
        repo_id,
        file_path,
        chunk_index,
        content,
        embedding,
        commit_sha,
        updated_at
    ) VALUES (
        $1,
        $2::uuid,
        $3,
        $4,
        $5,
        $6::vector,
        $7,
        NOW()
    )
"""

DELETE_CODE_EMBEDDINGS_SQL = """
    DELETE FROM code_embeddings
    WHERE repo_id = $1::uuid
      AND file_path = ANY($2)
"""

CLEAR_REPO_CODE_EMBEDDINGS_SQL = """
    DELETE FROM code_embeddings
    WHERE repo_id = $1::uuid
"""

UPDATE_REPO_STATUS_SQL = """
    UPDATE repos
    SET ingestion_status = $1::repo_ingestion_status,
        updated_at = NOW()
    WHERE id = $2::uuid
"""


# -----------------------------------------------------------------------------
# Helper Utilities
# -----------------------------------------------------------------------------


def _safe_heartbeat(message: str) -> None:
    """Emits Temporal activity heartbeat if running inside activity context."""
    try:
        activity.heartbeat(message)
    except Exception:
        pass


def _is_secret_file(file_path: Path | str) -> bool:
    """Checks whether the file name or extension matches secret blocklist."""
    path = Path(file_path)
    name = path.name.lower()
    suffix = path.suffix.lower()

    if name in SECRET_EXACT_NAMES or name.startswith(".env.") or name.endswith(".env"):
        return True
    if suffix in SECRET_FILE_EXTENSIONS:
        return True
    if name.startswith("client_secret") and suffix == ".json":
        return True
    return False


def _contains_leaked_secret(content: str) -> bool:
    """Scans text content for high-confidence leaked credentials."""
    for _, pattern in _REGEX_RULES:
        if pattern.search(content):
            return True
    return False


def _is_binary_file(file_path: Path) -> bool:
    """Returns True if the file contains null bytes or cannot be read as text."""
    try:
        if file_path.stat().st_size == 0 or file_path.stat().st_size > MAX_FILE_SIZE_BYTES:
            return True
        with open(file_path, "rb") as f:
            chunk = f.read(1024)
            if b"\x00" in chunk:
                return True
        return False
    except Exception:
        return True


def _load_gitignore_patterns(clone_path: Path) -> list[str]:
    """Reads .gitignore at repository root and returns ignore glob patterns."""
    gitignore_file = clone_path / ".gitignore"
    patterns: list[str] = []
    if gitignore_file.exists():
        try:
            with open(gitignore_file, encoding="utf-8", errors="ignore") as f:
                for line in f:
                    stripped = line.strip()
                    if stripped and not stripped.startswith("#"):
                        patterns.append(stripped)
        except Exception as exc:
            logger.debug("Failed to read .gitignore in %s: %s", clone_path, exc)
    return patterns


def _matches_gitignore(rel_path: str, patterns: list[str]) -> bool:
    """Checks if relative path matches any .gitignore pattern."""
    for pattern in patterns:
        clean_pat = pattern.rstrip("/")
        if fnmatch.fnmatch(rel_path, pattern) or fnmatch.fnmatch(rel_path, clean_pat):
            return True
        if fnmatch.fnmatch(Path(rel_path).name, clean_pat):
            return True
        parts = Path(rel_path).parts
        if "/" not in clean_pat and any(fnmatch.fnmatch(part, clean_pat) for part in parts):
            return True
    return False


def _split_text_into_chunks(
    text: str,
    max_chunk_chars: int = DEFAULT_CHUNK_CHARS,
    overlap_chars: int = DEFAULT_OVERLAP_CHARS,
) -> list[str]:
    """Language-aware recursive character text splitter breaking code into overlapping chunks.

    Tries natural split boundaries in hierarchy:
    classes -> functions -> logical blocks -> lines -> words -> chars.
    """
    if not text or not text.strip():
        return []

    if len(text) <= max_chunk_chars:
        return [text]

    separators = [
        "\nclass ",
        "\ndef ",
        "\nasync def ",
        "\nfunction ",
        "\nexport function ",
        "\nexport default ",
        "\nexport const ",
        "\nexport class ",
        "\nexport interface ",
        "\nexport type ",
        "\n\n",
        "\n",
        "; ",
        " ",
        "",
    ]

    def _split(s: str, seps: list[str]) -> list[str]:
        if len(s) <= max_chunk_chars or not seps:
            return [s] if s else []

        sep = seps[0]
        sub_seps = seps[1:]

        if sep == "":
            # Hard split
            pieces: list[str] = []
            for i in range(0, len(s), max_chunk_chars - overlap_chars):
                piece = s[i : i + max_chunk_chars]
                if piece:
                    pieces.append(piece)
            return pieces

        if sep not in s:
            return _split(s, sub_seps)

        parts = s.split(sep)
        combined: list[str] = []
        current: list[str] = []
        current_len = 0

        for idx, part in enumerate(parts):
            segment = (sep + part) if idx > 0 and sep.startswith("\n") else part
            seg_len = len(segment)

            if current_len + seg_len > max_chunk_chars and current:
                joined = "".join(current)
                if len(joined) > max_chunk_chars:
                    combined.extend(_split(joined, sub_seps))
                else:
                    combined.append(joined)

                # Keep overlap from the end
                overlap_text = "".join(current)[-overlap_chars:] if overlap_chars > 0 else ""
                current = [overlap_text, segment] if overlap_text else [segment]
                current_len = len("".join(current))
            else:
                current.append(segment)
                current_len += seg_len

        if current:
            joined = "".join(current)
            if len(joined) > max_chunk_chars:
                combined.extend(_split(joined, sub_seps))
            else:
                combined.append(joined)

        return [c for c in combined if c.strip()]

    return _split(text, separators)


# -----------------------------------------------------------------------------
# Temporal Activities
# -----------------------------------------------------------------------------


@activity.defn(name="fetch_and_filter_activity")
async def fetch_and_filter_activity(
    repo_id: str,
    repo_full_name: str,
    branch: str = "main",
    installation_id: int | None = None,
) -> dict[str, Any]:
    """Activity 1: Fetch and Filter.

    Clones the repository tree and strictly filters out:
    - Binaries, images, media, archives, fonts
    - node_modules, dist, .turbo, .next, and other build directories
    - Patterns matching .gitignore
    - Secret and credential files (.env, *.pem, secrets.json, id_rsa, etc.)
    - Files containing high-entropy or leaked credentials (via secret scanner)
    """
    _safe_heartbeat(f"Initiating clone for {repo_full_name} ({branch})")

    installation_token = ""
    if installation_id:
        try:
            installation_token = await get_installation_access_token(installation_id)
        except Exception as exc:
            logger.warning(
                "Could not obtain installation token for ID %s: %s",
                installation_id,
                mask_git_credentials(str(exc)),
            )

    clone_path_str = await asyncio.to_thread(
        clone_repository,
        repo_id=repo_id,
        repo_full_name=repo_full_name,
        branch=branch,
        installation_token=installation_token,
    )
    clone_path = Path(clone_path_str)

    # Determine commit SHA
    commit_sha = "HEAD"
    try:
        import subprocess

        res = subprocess.run(
            ["git", "rev-parse", "HEAD"],
            cwd=str(clone_path),
            capture_output=True,
            text=True,
            check=True,
            timeout=10,
        )
        sha = res.stdout.strip()
        if sha and len(sha) >= 7:
            commit_sha = sha
    except Exception as exc:
        logger.debug("Could not resolve commit SHA via git rev-parse for %s: %s", clone_path, exc)

    _safe_heartbeat(f"Scanning and filtering files in {clone_path}")

    gitignore_patterns = _load_gitignore_patterns(clone_path)
    eligible_files: list[str] = []
    scanned_count = 0
    skipped_secrets = 0

    for root, dirs, files in os.walk(clone_path):
        # In-place modify dirs to skip ignored directories
        dirs[:] = [
            d
            for d in dirs
            if d not in IGNORED_DIRECTORIES
            and not d.startswith(".")
            and not _matches_gitignore(
                str((Path(root) / d).relative_to(clone_path)), gitignore_patterns
            )
        ]

        for file in files:
            scanned_count += 1
            file_path = Path(root) / file
            rel_path = str(file_path.relative_to(clone_path))

            if scanned_count % 50 == 0:
                _safe_heartbeat(f"Filtered {scanned_count} files ({len(eligible_files)} eligible)")

            # Check filename / extension filters
            if file in IGNORED_FILE_NAMES:
                continue
            if file_path.suffix.lower() in IGNORED_EXTENSIONS:
                continue
            if _matches_gitignore(rel_path, gitignore_patterns):
                continue

            # Check secret blocklist
            if _is_secret_file(file_path):
                skipped_secrets += 1
                logger.info("Skipping secret-blocklisted file: %s", rel_path)
                continue

            # Check binary content
            if _is_binary_file(file_path):
                continue

            # Scan file content for leaked secrets
            try:
                content = file_path.read_text(encoding="utf-8", errors="replace")
                if _contains_leaked_secret(content):
                    skipped_secrets += 1
                    logger.warning(
                        "Excluding file containing detected secret pattern: %s", rel_path
                    )
                    continue
            except Exception:
                continue

            eligible_files.append(rel_path)

    logger.info(
        "Fetch & filter completed for %s: %d eligible files from %d scanned (%d secrets excluded)",
        repo_full_name,
        len(eligible_files),
        scanned_count,
        skipped_secrets,
    )

    return {
        "clone_path": str(clone_path),
        "commit_sha": str(commit_sha),
        "eligible_files": eligible_files,
        "total_scanned": scanned_count,
        "total_eligible": len(eligible_files),
        "skipped_secrets": skipped_secrets,
    }


@activity.defn(name="chunk_codebase_activity")
async def chunk_codebase_activity(
    clone_path: str,
    eligible_files: list[str] | None = None,
) -> list[dict[str, Any]]:
    """Activity 2: Chunking.

    Splits large code files into language-aware chunks of 500-1000 tokens with slight overlap.
    """
    _safe_heartbeat(f"Starting chunking in {clone_path}")
    base_dir = Path(clone_path)

    files_to_chunk = eligible_files
    if files_to_chunk is None:
        files_to_chunk = []
        for root, dirs, files in os.walk(base_dir):
            dirs[:] = [d for d in dirs if d not in IGNORED_DIRECTORIES and not d.startswith(".")]
            for file in files:
                fp = Path(root) / file
                if (
                    not _is_secret_file(fp)
                    and fp.suffix.lower() not in IGNORED_EXTENSIONS
                    and not _is_binary_file(fp)
                ):
                    files_to_chunk.append(str(fp.relative_to(base_dir)))

    all_chunks: list[dict[str, Any]] = []

    for file_idx, rel_path in enumerate(files_to_chunk):
        file_path = base_dir / rel_path
        if not file_path.exists() or not file_path.is_file():
            continue

        if file_idx % 25 == 0:
            msg = f"Chunked {file_idx}/{len(files_to_chunk)} files ({len(all_chunks)} chunks)"
            _safe_heartbeat(msg)

        try:
            content = file_path.read_text(encoding="utf-8", errors="replace")
        except Exception as exc:
            logger.debug("Failed reading %s: %s", file_path, exc)
            continue

        raw_chunks = _split_text_into_chunks(content)
        for chunk_idx, chunk_text in enumerate(raw_chunks):
            if chunk_text.strip():
                all_chunks.append(
                    {
                        "file_path": rel_path,
                        "chunk_index": chunk_idx,
                        "content": chunk_text,
                    }
                )

    logger.info(
        "Chunking completed for %s: %d total chunks across %d files",
        clone_path,
        len(all_chunks),
        len(files_to_chunk),
    )
    _safe_heartbeat(f"Extracted {len(all_chunks)} total chunks")

    return all_chunks


@activity.defn(name="embed_and_upsert_activity")
async def embed_and_upsert_activity(
    repo_id: str,
    commit_sha: str,
    chunks: list[dict[str, Any]],
    org_id: str | None = None,
) -> dict[str, Any]:
    """Activity 3: Embedding & Upsert.

    Batches requests to OpenAI Embeddings API (text-embedding-3-small) and upserts
    the vectors and metadata into the code_embeddings table with heartbeat tracking.
    """
    if not chunks:
        logger.info("embed_and_upsert_activity called with empty chunks list for repo %s", repo_id)
        return {
            "status": "success",
            "repo_id": str(repo_id),
            "commit_sha": commit_sha,
            "chunks_indexed": 0,
            "batches_processed": 0,
        }

    _safe_heartbeat(f"Starting embeddings for {len(chunks)} chunks")

    repo_uuid = normalize_uuid(repo_id)
    total_chunks = len(chunks)
    batch_size = DEFAULT_BATCH_SIZE
    total_batches = (total_chunks + batch_size - 1) // batch_size
    total_persisted = 0

    pool = await get_db_pool()

    for batch_idx in range(total_batches):
        start = batch_idx * batch_size
        end = min(start + batch_size, total_chunks)
        batch = chunks[start:end]

        texts = [c["content"] for c in batch]

        _safe_heartbeat(f"Embedding batch {batch_idx + 1}/{total_batches} ({len(batch)} chunks)")

        # Call OpenAI / LiteLLM embeddings API
        vectors = await call_litellm_embeddings(
            texts=texts,
            model=DEFAULT_EMBEDDING_MODEL,
            org_id=org_id,
        )

        records_to_insert: list[tuple[Any, ...]] = []
        for chunk_item, vector in zip(batch, vectors, strict=True):
            chunk_id = uuid_pkg.uuid4()
            records_to_insert.append(
                (
                    chunk_id,
                    repo_uuid,
                    chunk_item["file_path"],
                    int(chunk_item["chunk_index"]),
                    chunk_item["content"],
                    str(vector),
                    commit_sha,
                )
            )

        # Chunked database insertions to handle monorepos safely
        async with pool.acquire() as conn:
            async with conn.transaction():
                await conn.executemany(INSERT_CODE_EMBEDDING_SQL, records_to_insert)

        total_persisted += len(records_to_insert)
        msg = f"Persisted batch {batch_idx + 1}/{total_batches} ({total_persisted}/{total_chunks})"
        _safe_heartbeat(msg)

    logger.info(
        "Successfully embedded and persisted %d chunks for repo %s in %d batches",
        total_persisted,
        repo_id,
        total_batches,
    )

    return {
        "status": "success",
        "repo_id": str(repo_id),
        "commit_sha": commit_sha,
        "chunks_indexed": total_persisted,
        "batches_processed": total_batches,
    }


@activity.defn(name="delete_code_embeddings_for_files_activity")
async def delete_code_embeddings_for_files_activity(
    repo_id: str,
    file_paths: list[str],
) -> dict[str, Any]:
    """Deletes existing vector chunks from code_embeddings for modified or removed files."""
    clean_paths = sorted({p.strip() for p in file_paths if p and p.strip()})
    if not clean_paths:
        return {"repo_id": str(repo_id), "requested": 0, "deleted": 0}

    _safe_heartbeat(f"Deleting code embeddings for {len(clean_paths)} file(s)")

    repo_uuid = normalize_uuid(repo_id)
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        result = await conn.execute(DELETE_CODE_EMBEDDINGS_SQL, repo_uuid, clean_paths)

    deleted = int(result.split()[-1]) if result and result.split() else 0
    logger.info(
        "Deleted %d code_embeddings row(s) for repo %s across %d path(s)",
        deleted,
        repo_id,
        len(clean_paths),
    )

    return {
        "repo_id": str(repo_id),
        "requested": len(clean_paths),
        "deleted": deleted,
    }


@activity.defn(name="clear_repo_code_embeddings_activity")
async def clear_repo_code_embeddings_activity(repo_id: str) -> dict[str, Any]:
    """Clears all code_embeddings rows for a repository before full re-indexing."""
    _safe_heartbeat(f"Clearing code embeddings for repo {repo_id}")

    repo_uuid = normalize_uuid(repo_id)
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        result = await conn.execute(CLEAR_REPO_CODE_EMBEDDINGS_SQL, repo_uuid)

    deleted = int(result.split()[-1]) if result and result.split() else 0
    logger.info("Cleared %d existing code_embeddings for repo %s", deleted, repo_id)

    return {
        "repo_id": str(repo_id),
        "deleted": deleted,
    }


@activity.defn(name="fetch_and_filter_specific_files_activity")
async def fetch_and_filter_specific_files_activity(
    repo_id: str,
    repo_full_name: str,
    branch: str = "main",
    installation_id: int | None = None,
    file_paths: list[str] | None = None,
) -> dict[str, Any]:
    """Fetches specific added/modified files and runs secret & binary filtering."""
    if not file_paths:
        return {
            "clone_path": "",
            "commit_sha": "HEAD",
            "eligible_files": [],
            "total_eligible": 0,
        }

    _safe_heartbeat(f"Fetching {len(file_paths)} specific file(s) for {repo_full_name}")

    installation_token = ""
    if installation_id:
        try:
            installation_token = await get_installation_access_token(installation_id)
        except Exception:
            pass

    # For incremental sync, clone or sparse fetch
    clone_path_str = await asyncio.to_thread(
        clone_repository,
        repo_id=repo_id,
        repo_full_name=repo_full_name,
        branch=branch,
        installation_token=installation_token,
    )
    clone_path = Path(clone_path_str)

    commit_sha = "HEAD"
    try:
        import subprocess

        res = subprocess.run(
            ["git", "rev-parse", "HEAD"],
            cwd=str(clone_path),
            capture_output=True,
            text=True,
            check=True,
            timeout=10,
        )
        sha = res.stdout.strip()
        if sha and len(sha) >= 7:
            commit_sha = sha
    except Exception:
        pass

    gitignore_patterns = _load_gitignore_patterns(clone_path)
    eligible_files: list[str] = []

    for rel_path in file_paths:
        file_path = clone_path / rel_path
        if not file_path.exists() or not file_path.is_file():
            continue

        if _is_secret_file(file_path):
            logger.info("Skipping secret file in incremental sync: %s", rel_path)
            continue
        if file_path.suffix.lower() in IGNORED_EXTENSIONS or _is_binary_file(file_path):
            continue
        if _matches_gitignore(rel_path, gitignore_patterns):
            continue

        try:
            content = file_path.read_text(encoding="utf-8", errors="replace")
            if _contains_leaked_secret(content):
                logger.warning("Skipping file containing secret in incremental sync: %s", rel_path)
                continue
        except Exception:
            continue

        eligible_files.append(rel_path)

    return {
        "clone_path": str(clone_path),
        "commit_sha": commit_sha,
        "eligible_files": eligible_files,
        "total_eligible": len(eligible_files),
    }


@activity.defn(name="cleanup_clone_directory_activity")
async def cleanup_clone_directory_activity(clone_path: str) -> dict[str, Any]:
    """Cleans up the ephemeral clone directory."""
    if clone_path:
        await asyncio.to_thread(cleanup_clone, clone_path)
    return {"cleaned": True, "path": clone_path}
