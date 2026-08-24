import logging
import os
from collections.abc import Callable
from pathlib import Path

import tree_sitter_javascript
import tree_sitter_python
import tree_sitter_typescript
from tree_sitter import Language, Parser, Query

from app.schemas.chunk import CodeChunk

logger = logging.getLogger("devorbyx.ingestion.chunker")

# -----------------------------------------------------------------------------
# File Filtering Constants
# -----------------------------------------------------------------------------

IGNORED_DIRECTORIES = {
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
}

IGNORED_FILE_NAMES = {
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

# Secret/credential files must never be embedded into the shared vector store.
SECRET_FILE_NAMES = {
    ".env",
    "secrets.yml",
    "secrets.yaml",
    "credentials.json",
    "gcloud-credentials.json",
    "id_rsa",
    "id_dsa",
    "id_ecdsa",
    "id_ed25519",
}

SECRET_NAME_PREFIXES = (".env.",)

IGNORED_EXTENSIONS = {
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
    # Fonts & Documents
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

SUPPORTED_TREE_SITTER_EXTENSIONS = {
    ".py": "python",
    ".pyi": "python",
    ".js": "javascript",
    ".jsx": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".ts": "typescript",
    ".mts": "typescript",
    ".cts": "typescript",
    ".tsx": "tsx",
}

MAX_FILE_SIZE_BYTES = 1024 * 1024  # 1 MB
MAX_SINGLE_LINE_CHARS = 10000  # Minified bundle line threshold
MAX_AVG_LINE_CHARS = 500  # Average line threshold for minified files
MAX_CHUNK_CHARS = 4000  # Maximum character budget per semantic chunk
DEFAULT_FALLBACK_CHUNK_LINES = 60
DEFAULT_FALLBACK_OVERLAP_LINES = 10


# -----------------------------------------------------------------------------
# File Filter Utilities
# -----------------------------------------------------------------------------


def should_skip_dir(dir_name: str) -> bool:
    """Determine if a directory should be skipped during repository traversal."""
    if dir_name in IGNORED_DIRECTORIES:
        return True
    if dir_name.startswith(".") and dir_name not in {".", "./"}:
        return True
    return False


def should_skip_file(file_path: Path | str) -> bool:
    """Determine if a file should be skipped based on name, extension, or minification."""
    path = Path(file_path)
    name = path.name

    if name in IGNORED_FILE_NAMES:
        return True

    name_lower = name.lower()

    # Governance: never index secret/credential files into the vector store
    if name_lower in SECRET_FILE_NAMES or name_lower.startswith(SECRET_NAME_PREFIXES):
        return True

    # Check for minified bundles and sourcemaps
    if (
        name_lower.endswith(".min.js")
        or name_lower.endswith(".min.css")
        or name_lower.endswith(".bundle.js")
        or name_lower.endswith(".bundle.css")
    ):
        return True

    if path.suffix.lower() in IGNORED_EXTENSIONS:
        return True

    return False


def is_binary_or_minified(file_path: Path) -> bool:
    """Check if a file contains binary content or extremely long minified lines."""
    try:
        stat = file_path.stat()
        if stat.st_size == 0 or stat.st_size > MAX_FILE_SIZE_BYTES:
            return True

        with open(file_path, "rb") as f:
            sample = f.read(1024)
            if b"\x00" in sample:
                return True

        # Check line length characteristics
        with open(file_path, encoding="utf-8", errors="replace") as f:
            total_chars = 0
            line_count = 0
            for line in f:
                line_count += 1
                line_len = len(line)
                total_chars += line_len
                if line_len > MAX_SINGLE_LINE_CHARS:
                    return True
                if line_count > 1000:
                    break

            if line_count > 0:
                avg_len = total_chars / line_count
                if total_chars > 2000 and line_count < 30 and avg_len > MAX_AVG_LINE_CHARS:
                    return True

        return False
    except Exception as exc:
        logger.debug("Failed binary/minified check on %s: %s", file_path, exc)
        return True


# -----------------------------------------------------------------------------
# Fallback Chunking Utility
# -----------------------------------------------------------------------------


def fallback_chunk_text(
    text: str,
    file_path: str,
    language: str | None = None,
    max_lines: int = DEFAULT_FALLBACK_CHUNK_LINES,
    overlap_lines: int = DEFAULT_FALLBACK_OVERLAP_LINES,
    base_start_line: int = 1,
    entity_name: str | None = None,
    chunk_type: str = "fallback",
) -> list[CodeChunk]:
    """Perform sliding-window line-based chunking for unstructured or large text files."""
    lines = text.splitlines(keepends=True)
    total_lines = len(lines)

    if total_lines == 0 or not text.strip():
        return []

    chunks: list[CodeChunk] = []
    step = max(1, max_lines - overlap_lines)

    for i in range(0, total_lines, step):
        window_lines = lines[i : i + max_lines]
        if not window_lines:
            break

        chunk_str = "".join(window_lines)
        if not chunk_str.strip():
            continue

        start_line = base_start_line + i
        end_line = base_start_line + min(i + len(window_lines), total_lines) - 1

        chunks.append(
            CodeChunk(
                file_path=file_path,
                chunk_text=chunk_str,
                entity_name=entity_name,
                start_line=start_line,
                end_line=end_line,
                chunk_type=chunk_type,
                language=language,
            )
        )

        if i + max_lines >= total_lines:
            break

    return chunks


# -----------------------------------------------------------------------------
# Tree-sitter Code Chunker Engine
# -----------------------------------------------------------------------------


class TreeSitterChunker:
    """Parses source code files using Tree-sitter into semantic, structural code chunks."""

    def __init__(self) -> None:
        # 1. Initialize Grammars
        self.languages: dict[str, Language] = {
            "python": Language(tree_sitter_python.language()),
            "javascript": Language(tree_sitter_javascript.language()),
            "typescript": Language(tree_sitter_typescript.language_typescript()),
            "tsx": Language(tree_sitter_typescript.language_tsx()),
        }

        # 2. Initialize Parsers
        self.parsers: dict[str, Parser] = {
            lang_key: Parser(lang) for lang_key, lang in self.languages.items()
        }

        # 3. Compile Queries
        py_scm = """
        (class_definition
          name: (identifier) @name) @def

        (function_definition
          name: (identifier) @name) @def
        """

        ts_js_scm = """
        (class_declaration
          name: (_) @name) @def

        (function_declaration
          name: (identifier) @name) @def

        (method_definition
          name: (property_identifier) @name) @def

        (lexical_declaration
          (variable_declarator
            name: (identifier) @name
            value: [(arrow_function) (function_expression)])) @def

        (export_statement
          [(arrow_function) (function_expression)] @val) @def
        """

        self.queries: dict[str, Query] = {
            "python": Query(self.languages["python"], py_scm),
            "javascript": Query(self.languages["javascript"], ts_js_scm),
            "typescript": Query(self.languages["typescript"], ts_js_scm),
            "tsx": Query(self.languages["tsx"], ts_js_scm),
        }

    def _determine_chunk_type(self, node_type: str) -> str:
        if "class" in node_type:
            return "class"
        if "method" in node_type:
            return "method"
        if "function" in node_type or "arrow" in node_type or "lexical" in node_type:
            return "function"
        return "code"

    def chunk_source_code(
        self,
        source_code: str,
        file_path: str,
        language_key: str,
    ) -> list[CodeChunk]:
        """Parse source text with Tree-sitter and return structured semantic code chunks."""
        parser = self.parsers.get(language_key)
        query = self.queries.get(language_key)

        if not parser or not query or not source_code.strip():
            return fallback_chunk_text(source_code, file_path, language=language_key)

        source_bytes = source_code.encode("utf-8")
        try:
            tree = parser.parse(source_bytes)
            matches = query.matches(tree.root_node)
        except Exception as exc:
            logger.warning("Tree-sitter parse error for %s (%s): %s", file_path, language_key, exc)
            return fallback_chunk_text(source_code, file_path, language=language_key)

        raw_chunks: list[CodeChunk] = []
        seen_spans: set[tuple[int, int, str | None]] = set()

        for _, capture_dict in matches:
            def_nodes = capture_dict.get("def", [])
            name_nodes = capture_dict.get("name", [])

            for def_node in def_nodes:
                chunk_node = def_node
                if def_node.parent and def_node.parent.type in (
                    "decorated_definition",
                    "export_statement",
                ):
                    chunk_node = def_node.parent

                entity_name = None
                if name_nodes:
                    name_node = name_nodes[0]
                    entity_name = source_bytes[name_node.start_byte : name_node.end_byte].decode(
                        "utf-8", errors="replace"
                    )

                start_byte = chunk_node.start_byte
                end_byte = chunk_node.end_byte
                span_key = (start_byte, end_byte, entity_name)
                if span_key in seen_spans:
                    continue
                seen_spans.add(span_key)

                chunk_text = source_bytes[start_byte:end_byte].decode("utf-8", errors="replace")
                if not chunk_text.strip():
                    continue

                start_line = chunk_node.start_point.row + 1
                end_line = chunk_node.end_point.row + 1
                chunk_type = self._determine_chunk_type(def_node.type)

                if len(chunk_text) > MAX_CHUNK_CHARS:
                    sub_chunks = fallback_chunk_text(
                        chunk_text,
                        file_path=file_path,
                        language=language_key,
                        base_start_line=start_line,
                        entity_name=entity_name,
                        chunk_type=chunk_type,
                    )
                    raw_chunks.extend(sub_chunks)
                else:
                    raw_chunks.append(
                        CodeChunk(
                            file_path=file_path,
                            chunk_text=chunk_text,
                            entity_name=entity_name,
                            start_line=start_line,
                            end_line=end_line,
                            chunk_type=chunk_type,
                            language=language_key,
                        )
                    )

        if not raw_chunks:
            return fallback_chunk_text(source_code, file_path, language=language_key)

        raw_chunks.sort(key=lambda c: (c.start_line, c.end_line))
        return raw_chunks

    def chunk_file(self, file_path: Path, repo_root: Path) -> list[CodeChunk]:
        """Safely read and chunk a single file from disk in read-only mode."""
        if should_skip_file(file_path) or is_binary_or_minified(file_path):
            return []

        rel_path = file_path.relative_to(repo_root).as_posix()

        try:
            with open(file_path, encoding="utf-8", errors="replace") as f:
                content = f.read()
        except Exception as exc:
            logger.warning("Could not read file %s for chunking: %s", file_path, exc)
            return []

        ext = file_path.suffix.lower()
        lang_key = SUPPORTED_TREE_SITTER_EXTENSIONS.get(ext)

        if lang_key:
            return self.chunk_source_code(content, file_path=rel_path, language_key=lang_key)
        else:
            return fallback_chunk_text(content, file_path=rel_path, language=None)

    def chunk_directory(
        self,
        directory_path: Path | str,
        progress_callback: Callable[[int, int, int], None] | None = None,
    ) -> tuple[list[CodeChunk], dict[str, int]]:
        """Recursively traverse a directory, filter non-code files, and extract all chunks.

        Returns:
            Tuple of (list of CodeChunk, metrics dict with scan counts).
        """
        root_path = Path(directory_path).resolve()
        if not root_path.exists() or not root_path.is_dir():
            raise FileNotFoundError(f"Directory '{directory_path}' does not exist.")

        all_chunks: list[CodeChunk] = []
        files_scanned = 0
        files_skipped = 0
        files_chunked = 0

        for current_dir, dirs, files in os.walk(root_path):
            # In-place directory pruning
            dirs[:] = [d for d in dirs if not should_skip_dir(d)]

            for file_name in files:
                files_scanned += 1
                file_path = Path(current_dir) / file_name

                if should_skip_file(file_path) or is_binary_or_minified(file_path):
                    files_skipped += 1
                    continue

                file_chunks = self.chunk_file(file_path=file_path, repo_root=root_path)
                if file_chunks:
                    all_chunks.extend(file_chunks)
                    files_chunked += 1
                else:
                    files_skipped += 1

                if progress_callback is not None and files_scanned % 10 == 0:
                    try:
                        progress_callback(files_scanned, files_chunked, len(all_chunks))
                    except Exception:
                        pass

        if progress_callback is not None:
            try:
                progress_callback(files_scanned, files_chunked, len(all_chunks))
            except Exception:
                pass

        metrics = {
            "total_chunks": len(all_chunks),
            "files_scanned": files_scanned,
            "files_skipped": files_skipped,
            "files_chunked": files_chunked,
        }

        return all_chunks, metrics


# Default singleton instance
chunker_instance = TreeSitterChunker()


def chunk_directory(
    directory_path: Path | str,
    progress_callback: Callable[[int, int, int], None] | None = None,
) -> list[CodeChunk]:
    """Convenience module function to chunk an entire directory."""
    chunks, _ = chunker_instance.chunk_directory(
        directory_path, progress_callback=progress_callback
    )
    return chunks


def chunk_file(file_path: Path | str, repo_root: Path | str | None = None) -> list[CodeChunk]:
    """Convenience module function to chunk a single file."""
    p = Path(file_path).resolve()
    root = Path(repo_root).resolve() if repo_root else p.parent
    return chunker_instance.chunk_file(p, root)
