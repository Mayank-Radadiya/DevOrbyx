from pathlib import Path

import httpx
import pytest

from app.ingestion.chunker import (
    TreeSitterChunker,
    chunk_file,
    fallback_chunk_text,
    is_binary_or_minified,
    should_skip_dir,
    should_skip_file,
)
from app.main import app

# -----------------------------------------------------------------------------
# 1. The Parser Test (Definition of Done Requirement)
# -----------------------------------------------------------------------------


def test_the_parser_test_fixture(tmp_path):
    """The Parser Test (Definition of Done Requirement):

    Create a mock fixture directory containing:
      - app.ts (with 1 class and 1 standalone function)
      - logo.png (binary image file)
      - package-lock.json (lockfile)

    Assert:
      - Exactly 2 semantic chunks are returned.
      - logo.png is ignored.
      - package-lock.json is ignored.
      - Extracted chunk_text matches original source code lines.
    """
    repo_dir = tmp_path / "sample_repo"
    repo_dir.mkdir()

    # 1. Create app.ts with 1 class and 1 standalone function
    app_ts_content = (
        "export class Calculator {\n"
        "  private precision: number = 2;\n"
        "}\n"
        "\n"
        "export function formatResult(val: number): string {\n"
        "  return val.toFixed(2);\n"
        "}\n"
    )
    (repo_dir / "app.ts").write_text(app_ts_content, encoding="utf-8")

    # 2. Create logo.png (dummy binary)
    (repo_dir / "logo.png").write_bytes(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00")

    # 3. Create package-lock.json
    (repo_dir / "package-lock.json").write_text(
        '{"name": "test", "lockfileVersion": 3}', encoding="utf-8"
    )

    # Execute chunking
    chunks, metrics = TreeSitterChunker().chunk_directory(repo_dir)

    # Assert exactly 2 semantic chunks
    assert len(chunks) == 2, f"Expected 2 chunks, got {len(chunks)}"
    assert metrics["files_chunked"] == 1
    assert metrics["files_skipped"] == 2

    # Verify Class Chunk
    class_chunk = next((c for c in chunks if c.chunk_type == "class"), None)
    assert class_chunk is not None
    assert class_chunk.entity_name == "Calculator"
    assert class_chunk.file_path == "app.ts"
    assert class_chunk.start_line == 1
    assert class_chunk.end_line == 3
    assert "class Calculator" in class_chunk.chunk_text

    # Verify Function Chunk
    func_chunk = next((c for c in chunks if c.chunk_type == "function"), None)
    assert func_chunk is not None
    assert func_chunk.entity_name == "formatResult"
    assert func_chunk.file_path == "app.ts"
    assert func_chunk.start_line == 5
    assert func_chunk.end_line == 7
    assert "function formatResult" in func_chunk.chunk_text


# -----------------------------------------------------------------------------
# 2. File Filter & Skipping Heuristics Tests
# -----------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("dir_name", "should_skip"),
    [
        ("node_modules", True),
        (".git", True),
        (".next", True),
        ("dist", True),
        ("build", True),
        ("__pycache__", True),
        (".venv", True),
        ("src", False),
        ("app", False),
        ("components", False),
        ("utils", False),
    ],
)
def test_should_skip_dir(dir_name: str, should_skip: bool):
    """Verify directory pruning rules."""
    assert should_skip_dir(dir_name) == should_skip


@pytest.mark.parametrize(
    ("filename", "should_skip"),
    [
        ("package-lock.json", True),
        ("pnpm-lock.yaml", True),
        ("yarn.lock", True),
        ("bun.lockb", True),
        ("poetry.lock", True),
        ("uv.lock", True),
        ("Cargo.lock", True),
        ("logo.png", True),
        ("banner.jpg", True),
        ("icon.ico", True),
        ("vector.svg", True),
        ("archive.zip", True),
        ("bundle.min.js", True),
        ("styles.min.css", True),
        ("app.bundle.js", True),
        # Secret/credential files must never be indexed
        (".env", True),
        (".env.local", True),
        (".env.production", True),
        ("secrets.yml", True),
        ("secrets.yaml", True),
        ("credentials.json", True),
        ("id_rsa", True),
        ("id_ed25519", True),
        ("index.ts", False),
        ("main.py", False),
        ("utils.js", False),
        ("Header.tsx", False),
        ("README.md", False),
    ],
)
def test_should_skip_file(filename: str, should_skip: bool):
    """Verify file filtering rules."""
    assert should_skip_file(filename) == should_skip


def test_is_binary_detection(tmp_path):
    """Verify binary detection via null-byte sniffing."""
    bin_file = tmp_path / "test.bin"
    bin_file.write_bytes(b"some text before \x00 null byte inside")
    assert is_binary_or_minified(bin_file) is True

    text_file = tmp_path / "valid.py"
    text_file.write_text("def valid():\n    return True\n", encoding="utf-8")
    assert is_binary_or_minified(text_file) is False


def test_minified_extremely_long_line_skipped(tmp_path):
    """Edge Case: Ensure minified files with 50,000-character lines are skipped."""
    min_file = tmp_path / "bundle.js"
    # Single 50,000 character line
    huge_line = "var a=" + "x+" * 25000 + "1;"
    min_file.write_text(huge_line, encoding="utf-8")

    assert is_binary_or_minified(min_file) is True

    chunks = chunk_file(min_file, tmp_path)
    assert len(chunks) == 0, "Minified file with huge line was not skipped"


# -----------------------------------------------------------------------------
# 3. Python Tree-sitter Semantic Chunking Tests
# -----------------------------------------------------------------------------


def test_python_semantic_chunking(tmp_path):
    """Test Python class, function, async function, and decorated definitions."""
    py_code = (
        "from dataclasses import dataclass\n"
        "\n"
        "@dataclass\n"
        "class UserModel:\n"
        "    id: int\n"
        "    username: str\n"
        "\n"
        "    @property\n"
        "    def is_active(self) -> bool:\n"
        "        return True\n"
        "\n"
        "@app.get('/users')\n"
        "async def list_users():\n"
        "    return []\n"
        "\n"
        "def helper_math(a, b):\n"
        "    return a + b\n"
    )

    py_file = tmp_path / "users.py"
    py_file.write_text(py_code, encoding="utf-8")

    chunks = chunk_file(py_file, tmp_path)

    # We expect:
    # 1. UserModel (class)
    # 2. is_active (method)
    # 3. list_users (function)
    # 4. helper_math (function)
    assert len(chunks) == 4

    # Check UserModel (includes @dataclass decorator)
    class_chunk = next(c for c in chunks if c.entity_name == "UserModel")
    assert class_chunk.chunk_type == "class"
    assert class_chunk.start_line == 3
    assert "@dataclass" in class_chunk.chunk_text

    # Check is_active (includes @property decorator)
    prop_chunk = next(c for c in chunks if c.entity_name == "is_active")
    assert prop_chunk.chunk_type == "function"
    assert prop_chunk.start_line == 8
    assert "@property" in prop_chunk.chunk_text

    # Check async list_users (includes @app.get decorator)
    route_chunk = next(c for c in chunks if c.entity_name == "list_users")
    assert route_chunk.chunk_type == "function"
    assert route_chunk.start_line == 12
    assert "@app.get" in route_chunk.chunk_text

    # Check helper_math
    math_chunk = next(c for c in chunks if c.entity_name == "helper_math")
    assert math_chunk.chunk_type == "function"
    assert math_chunk.start_line == 16


# -----------------------------------------------------------------------------
# 4. TypeScript / TSX / JavaScript Semantic Chunking Tests
# -----------------------------------------------------------------------------


def test_typescript_and_tsx_chunking(tmp_path):
    """Test TSX components, arrow functions, methods, and classes."""
    tsx_code = (
        "import React from 'react';\n"
        "\n"
        "export class AuthService {\n"
        "  async login(token: string): Promise<boolean> {\n"
        "    return true;\n"
        "  }\n"
        "}\n"
        "\n"
        "export const UserCard: React.FC<{ name: string }> = ({ name }) => {\n"
        "  return <div className='card'>{name}</div>;\n"
        "};\n"
        "\n"
        "export default function defaultHelper(val: number) {\n"
        "  return val * 2;\n"
        "}\n"
    )

    tsx_file = tmp_path / "UserCard.tsx"
    tsx_file.write_text(tsx_code, encoding="utf-8")

    chunks = chunk_file(tsx_file, tmp_path)

    # We expect:
    # 1. AuthService (class)
    # 2. login (method)
    # 3. UserCard (arrow function component)
    # 4. defaultHelper (function)
    assert len(chunks) == 4

    names = {c.entity_name for c in chunks}
    assert "AuthService" in names
    assert "login" in names
    assert "UserCard" in names
    assert "defaultHelper" in names

    # Verify TSX arrow component preserves export
    card_chunk = next(c for c in chunks if c.entity_name == "UserCard")
    assert "export const UserCard" in card_chunk.chunk_text
    assert card_chunk.start_line == 9
    assert card_chunk.end_line == 11


# -----------------------------------------------------------------------------
# 5. Fallback Chunking & Large Entity Slicing Tests
# -----------------------------------------------------------------------------


def test_fallback_chunking_on_plain_script(tmp_path):
    """Test fallback chunking on script files with top-level assignments and no functions."""
    config_code = "\n".join(f"ENV_VAR_{i} = 'value_{i}'" for i in range(100))
    conf_file = tmp_path / "config.py"
    conf_file.write_text(config_code, encoding="utf-8")

    chunks = chunk_file(conf_file, tmp_path)
    assert len(chunks) > 0
    assert all(c.chunk_type == "fallback" for c in chunks)
    assert all(c.entity_name is None for c in chunks)


def test_fallback_chunk_text_empty_and_short():
    """Verify fallback_chunk_text edge cases."""
    assert fallback_chunk_text("", "empty.txt") == []
    assert fallback_chunk_text("   \n\n  ", "spaces.txt") == []

    short = "line1\nline2\nline3"
    chunks = fallback_chunk_text(short, "short.txt", max_lines=10)
    assert len(chunks) == 1
    assert chunks[0].start_line == 1
    assert chunks[0].end_line == 3
    assert chunks[0].chunk_text == short


def test_large_semantic_entity_splitting(tmp_path):
    """Test that massive functions/classes exceeding character budget are sub-chunked."""
    long_body = "\n".join(f"    x_{i} = {i} * 2" for i in range(300))
    massive_func = f"def massive_function():\n{long_body}\n    return True\n"

    py_file = tmp_path / "huge.py"
    py_file.write_text(massive_func, encoding="utf-8")

    chunks = chunk_file(py_file, tmp_path)
    assert len(chunks) > 1
    assert all(c.entity_name == "massive_function" for c in chunks)


# -----------------------------------------------------------------------------
# 6. Resilience & Non-Crashing Boundary Tests
# -----------------------------------------------------------------------------


def test_syntax_error_resilience(tmp_path):
    """Verify files with broken syntax are handled gracefully without crashing."""
    broken_code = "def broken_syntax(x, y: unclosed parenthesis\n   return x +"
    broken_file = tmp_path / "broken.py"
    broken_file.write_text(broken_code, encoding="utf-8")

    chunks = chunk_file(broken_file, tmp_path)
    # Tree-sitter produces error node and falls back to text chunk
    assert len(chunks) >= 1
    assert "broken_syntax" in chunks[0].chunk_text


# -----------------------------------------------------------------------------
# 7. Internal API Endpoint Tests (POST /api/internal/chunk)
# -----------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_chunk_endpoint_auth_missing_header():
    """Verify POST /api/internal/chunk returns 401 when X-Internal-Secret is missing."""
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        res = await client.post(
            "/api/internal/chunk",
            json={"directory_path": "/tmp"},
        )
        assert res.status_code == 401


@pytest.mark.asyncio
async def test_chunk_endpoint_auth_invalid_header():
    """Verify POST /api/internal/chunk returns 403 when X-Internal-Secret is invalid."""
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        res = await client.post(
            "/api/internal/chunk",
            headers={"X-Internal-Secret": "invalid_token"},
            json={"directory_path": "/tmp"},
        )
        assert res.status_code == 403


@pytest.mark.asyncio
async def test_chunk_endpoint_success(tmp_path: Path, internal_auth_header: dict[str, str]) -> None:
    """Verify POST /api/internal/chunk returns structured chunks and scan metrics."""
    test_dir = tmp_path / "sample_codebase"
    test_dir.mkdir()
    (test_dir / "service.py").write_text("def ping():\n    return 'pong'\n", encoding="utf-8")
    (test_dir / "node_modules").mkdir()
    (test_dir / "node_modules" / "lib.js").write_text("function ignored() {}", encoding="utf-8")

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        res = await client.post(
            "/api/internal/chunk",
            headers=internal_auth_header,
            json={"directory_path": str(test_dir.resolve())},
        )

    assert res.status_code == 200
    data = res.json()
    assert "chunks" in data
    assert data["total_chunks"] == 1
    assert data["files_chunked"] == 1
    assert data["chunks"][0]["entity_name"] == "ping"
    assert data["chunks"][0]["file_path"] == "service.py"


@pytest.mark.asyncio
async def test_chunk_endpoint_nonexistent_directory(internal_auth_header: dict[str, str]) -> None:
    """Verify POST /api/internal/chunk returns 404 when directory does not exist."""
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        res = await client.post(
            "/api/internal/chunk",
            headers=internal_auth_header,
            json={"directory_path": "/tmp/nonexistent_dir_99999_xyz"},
        )
        assert res.status_code == 404
        assert "not found" in res.json()["detail"]
