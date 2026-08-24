"""Tests for auto-remediation activities (Epic 17, Task 114)."""

import json
from unittest.mock import AsyncMock, MagicMock, patch
from urllib.parse import quote

import pytest
from temporalio.exceptions import ApplicationError

from app.activities.github_git_activities import (
    MAX_FIX_FILE_TOKENS,
    _extract_fixed_code,
    commit_fix_activity,
    create_fix_pr_activity,
    fetch_violation_context_activity,
    generate_fix_activity,
    strip_code_fences,
)

LOG_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
TASK_ID = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"


class FakeResponse:
    def __init__(self, status_code=200, payload=None, text=""):
        self.status_code = status_code
        self._payload = payload if payload is not None else {}
        self.text = text or str(self._payload)

    def json(self):
        return self._payload


class FakeHttpClient:
    """Records every HTTP call; routes to canned responses by (method, url fragment)."""

    def __init__(self, routes):
        self.routes = routes  # list of (method, url_fragment, FakeResponse)
        self.recorded = []  # list of (method, url, json_body)

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    def _lookup(self, method, url):
        for m, fragment, response in self.routes:
            if m == method and fragment in url:
                return response
        raise AssertionError(f"No canned route for {method} {url}")

    async def request(self, method, url, headers=None, json=None):
        self.recorded.append((method, url, json))
        return self._lookup(method, url)

    async def get(self, url, headers=None, params=None):
        self.recorded.append(("GET", url, params))
        return self._lookup("GET", url)

    async def post(self, url, headers=None, json=None):
        self.recorded.append(("POST", url, json))
        return self._lookup("POST", url)


def _client_cls(fake):
    return lambda *args, **kwargs: fake


def _mock_pool(row):
    conn = MagicMock()
    conn.fetchrow = AsyncMock(return_value=row)
    conn.execute = AsyncMock(return_value="UPDATE 1")
    pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__.return_value = conn
    ctx.__aexit__.return_value = False
    pool.acquire.return_value = ctx
    return pool, conn


def _violation_row():
    return {
        "task_id": TASK_ID,
        "org_id": "11111111-1111-1111-1111-111111111111",
        "repo_id": "22222222-2222-2222-2222-222222222222",
        "guardrail_log_id": LOG_ID,
        "file_path": "src/auth.py",
        "violation_message": "Hardcoded secret detected",
        "severity": "critical",
        "full_name": "acme/widgets",
        "default_branch": "main",
        "github_installation_id": 42,
        "rule_name": "no-hardcoded-secrets",
    }


# ---------------------------------------------------------------------------
# Safe LLM output parsing (governance constraint)
# ---------------------------------------------------------------------------


def test_strip_code_fences_removes_language_fence():
    raw = "```python\nprint('hello')\n```"
    assert strip_code_fences(raw) == "print('hello')"


def test_strip_code_fences_strips_leading_prose_with_embedded_fence():
    raw = "Here is the fixed code:\n```ts\nconst a = 1;\n```"
    assert strip_code_fences(raw) == "const a = 1;"


def test_strip_code_fences_leaves_plain_code_untouched():
    code = "def f():\n    return 1\n"
    assert strip_code_fences(code) == code


def test_extract_fixed_code_from_json_payload():
    raw = '{"fixed_code": "print(1)"}'
    assert _extract_fixed_code(raw) == "print(1)"


def test_extract_fixed_code_strips_fences_inside_json_string():
    raw = '{"fixed_code": "```python\\nprint(1)\\n```"}'
    assert _extract_fixed_code(raw) == "print(1)"


def test_extract_fixed_code_falls_back_to_raw_fenced_output():
    raw = "```js\nconsole.log(1);\n```"
    assert _extract_fixed_code(raw) == "console.log(1);"


# ---------------------------------------------------------------------------
# Activity 1: context retrieval + token budget edge case
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_fetch_context_success_sets_generating():
    row = _violation_row()
    pool, conn = _mock_pool(row)

    routes = [
        (
            "GET",
            "/repos/acme/widgets/contents/src/auth.py",
            FakeResponse(200, {}, text="SECRET = 'hunter2'\n"),
        ),
    ]
    fake = FakeHttpClient(routes)

    with (
        patch("app.activities.github_git_activities.get_db_pool", new=AsyncMock(return_value=pool)),
        patch(
            "app.activities.github_git_activities.get_installation_access_token",
            new=AsyncMock(return_value="tok"),
        ),
        patch("app.activities.github_git_activities.httpx.AsyncClient", _client_cls(fake)),
    ):
        res = await fetch_violation_context_activity(TASK_ID)

    assert res["file_content"] == "SECRET = 'hunter2'\n"
    assert res["repo_full_name"] == "acme/widgets"
    assert res["base_branch"] == "main"
    assert res["installation_id"] == 42
    # Status advanced pending -> generating
    update_sql = conn.execute.await_args_list[0].args[0]
    assert "SET status = 'generating'" in update_sql


@pytest.mark.asyncio
async def test_fetch_context_fails_fast_on_oversized_file():
    pool, conn = _mock_pool(_violation_row())

    oversized = "x" * ((MAX_FIX_FILE_TOKENS + 1) * 4)
    routes = [
        ("GET", "/contents/src/auth.py", FakeResponse(200, {}, text=oversized)),
    ]
    fake = FakeHttpClient(routes)

    with (
        patch("app.activities.github_git_activities.get_db_pool", new=AsyncMock(return_value=pool)),
        patch(
            "app.activities.github_git_activities.get_installation_access_token",
            new=AsyncMock(return_value="tok"),
        ),
        patch("app.activities.github_git_activities.httpx.AsyncClient", _client_cls(fake)),
    ):
        with pytest.raises(ApplicationError, match="File too large for auto-remediation"):
            await fetch_violation_context_activity(TASK_ID)

    # Must fail before any status transition so the workflow marks it failed explicitly.
    conn.execute.assert_not_awaited()


@pytest.mark.asyncio
async def test_fetch_context_missing_task_is_non_retryable():
    pool, _conn = _mock_pool(None)
    with patch(
        "app.activities.github_git_activities.get_db_pool", new=AsyncMock(return_value=pool)
    ):
        with pytest.raises(ApplicationError, match="not found"):
            await fetch_violation_context_activity(TASK_ID)


# ---------------------------------------------------------------------------
# Activity 2: LLM generation
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_generate_fix_parses_structured_output_and_requests_json():
    original = "TOKEN = 'hunter2'\n"
    fixed = 'TOKEN = os.environ["TOKEN"]\n'
    content = json.dumps({"fixed_code": fixed})
    litellm_body = {"choices": [{"message": {"content": content}}]}
    fake = FakeHttpClient([("POST", "/chat/completions", FakeResponse(200, litellm_body))])

    with patch("app.activities.github_git_activities.httpx.AsyncClient", _client_cls(fake)):
        res = await generate_fix_activity("src/auth.py", original, "Hardcoded secret")

    assert res["fixed_code"] == fixed
    method, url, body = fake.recorded[0]
    assert method == "POST" and "/chat/completions" in url
    assert body["response_format"] == {"type": "json_object"}


@pytest.mark.asyncio
async def test_generate_fix_rejects_noop_fix():
    original = "x = 1\n"
    body = {"choices": [{"message": {"content": json.dumps({"fixed_code": original})}}]}
    fake = FakeHttpClient([("POST", "/chat/completions", FakeResponse(200, body))])

    with patch("app.activities.github_git_activities.httpx.AsyncClient", _client_cls(fake)):
        with pytest.raises(ApplicationError, match="no changes"):
            await generate_fix_activity("src/a.py", original, "msg")


@pytest.mark.asyncio
async def test_generate_fix_survives_markdown_wrapped_response():
    original = "x = 1\n"
    wrapped = 'Here is the fix:\n```python\n{"fixed_code": "y = 2"}\n```'
    body = {"choices": [{"message": {"content": wrapped}}]}
    fake = FakeHttpClient([("POST", "/chat/completions", FakeResponse(200, body))])

    with patch("app.activities.github_git_activities.httpx.AsyncClient", _client_cls(fake)):
        res = await generate_fix_activity("src/a.py", original, "msg")

    assert res["fixed_code"] == "y = 2"


# ---------------------------------------------------------------------------
# Activity 3: pure Git Database API commit flow (the 6-call contract)
# ---------------------------------------------------------------------------


def _git_routes():
    return [
        (
            "GET",
            "/repos/acme/widgets/commits/",
            FakeResponse(200, {"sha": "basesha", "commit": {"tree": {"sha": "basetree"}}}),
        ),
        ("POST", "/git/refs", FakeResponse(201, {"ref": "refs/heads/devorbit/fix-x"})),
        ("POST", "/git/blobs", FakeResponse(201, {"sha": "blobsha"})),
        ("POST", "/git/trees", FakeResponse(201, {"sha": "treesha"})),
        ("POST", "/git/commits", FakeResponse(201, {"sha": "newcommit"})),
        ("PATCH", "/git/refs/heads/", FakeResponse(200, {})),
    ]


@pytest.mark.asyncio
async def test_commit_fix_makes_exactly_six_sequential_git_api_calls():
    """Verifies the clone-free Git commit flow: GET commit, POST refs, POST blobs,
    POST trees, POST commits, PATCH refs — in exactly that order."""
    fake = FakeHttpClient(_git_routes())
    fixed_code = 'TOKEN = os.environ["TOKEN"]\n'

    with (
        patch(
            "app.activities.github_git_activities.get_installation_access_token",
            new=AsyncMock(return_value="tok"),
        ),
        patch("app.activities.github_git_activities.httpx.AsyncClient", _client_cls(fake)),
    ):
        res = await commit_fix_activity(
            repo_full_name="acme/widgets",
            base_branch="main",
            file_path="src/auth.py",
            fixed_code=fixed_code,
            guardrail_log_id=LOG_ID,
            violation_message="Hardcoded secret detected",
            installation_id=42,
        )

    assert res["fix_branch"] == f"devorbit/fix-{LOG_ID}"
    assert res["commit_sha"] == "newcommit"

    assert len(fake.recorded) == 6
    paths = [url.split("api.github.com", 1)[1] for _, url, _ in fake.recorded]
    methods = [method for method, _, _ in fake.recorded]

    # Order matters: read head -> branch -> blob -> tree -> commit -> ref update.
    assert (methods[0], paths[0]) == ("GET", "/repos/acme/widgets/commits/main")
    assert methods[1:] == ["POST"] * 4 + ["PATCH"]
    assert paths[1].endswith("/git/refs")
    assert paths[2].endswith("/git/blobs")
    assert paths[3].endswith("/git/trees")
    assert paths[4].endswith("/git/commits")
    assert paths[5].endswith(f"/git/refs/heads/{quote('devorbit/fix-' + LOG_ID, safe='')}")

    # Payload correctness per step.
    _, _, refs_body = fake.recorded[1]
    assert refs_body == {"ref": f"refs/heads/devorbit/fix-{LOG_ID}", "sha": "basesha"}

    _, _, blob_body = fake.recorded[2]
    assert blob_body == {"content": fixed_code, "encoding": "utf-8"}

    _, _, tree_body = fake.recorded[3]
    assert tree_body["base_tree"] == "basetree"
    assert tree_body["tree"] == [
        {"path": "src/auth.py", "mode": "100644", "type": "blob", "sha": "blobsha"}
    ]

    _, _, commit_body = fake.recorded[4]
    assert commit_body["tree"] == "treesha"
    assert commit_body["parents"] == ["basesha"]
    assert "auto-remediate violation in src/auth.py" in commit_body["message"]

    _, _, patch_body = fake.recorded[5]
    assert patch_body == {"sha": "newcommit", "force": False}


@pytest.mark.asyncio
async def test_commit_fix_tolerates_pre_existing_branch():
    """A retried workflow hits 422 (branch exists) and reuses the existing branch."""
    routes = _git_routes()
    # Replace happy-path ref creation with the conflict response.
    routes[1] = ("POST", "/git/refs", FakeResponse(422, {"message": "Reference already exists"}))
    routes.append(("GET", "/git/ref/heads/", FakeResponse(200, {"object": {"sha": "existingsha"}})))
    fake = FakeHttpClient(routes)

    with (
        patch(
            "app.activities.github_git_activities.get_installation_access_token",
            new=AsyncMock(return_value="tok"),
        ),
        patch("app.activities.github_git_activities.httpx.AsyncClient", _client_cls(fake)),
    ):
        await commit_fix_activity(
            repo_full_name="acme/widgets",
            base_branch="main",
            file_path="src/auth.py",
            fixed_code="code\n",
            guardrail_log_id=LOG_ID,
        )

    methods = [m for m, _, _ in fake.recorded]
    assert methods == ["GET", "POST", "GET", "POST", "POST", "POST", "PATCH"]
    # The commit must parent onto the existing branch head, not the stale base.
    _, _, commit_body = fake.recorded[5]
    assert commit_body["parents"] == ["existingsha"]


# ---------------------------------------------------------------------------
# Activity 4: PR creation + terminal DB state
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_create_fix_pr_marks_task_committed():
    pool, conn = _mock_pool(None)
    pr_payload = {"html_url": "https://github.com/acme/widgets/pull/7", "number": 7}
    fake = FakeHttpClient([("POST", "/repos/acme/widgets/pulls", FakeResponse(201, pr_payload))])

    with (
        patch("app.activities.github_git_activities.get_db_pool", new=AsyncMock(return_value=pool)),
        patch(
            "app.activities.github_git_activities.get_installation_access_token",
            new=AsyncMock(return_value="tok"),
        ),
        patch("app.activities.github_git_activities.httpx.AsyncClient", _client_cls(fake)),
    ):
        res = await create_fix_pr_activity(
            task_id=TASK_ID,
            repo_full_name="acme/widgets",
            fix_branch=f"devorbit/fix-{LOG_ID}",
            base_branch="main",
            file_path="src/auth.py",
            violation_message="Hardcoded secret detected",
            installation_id=42,
        )

    assert res["pr_url"].endswith("/pull/7")
    assert res["status"] == "committed"

    _, url, body = fake.recorded[0]
    assert body["head"] == f"devorbit/fix-{LOG_ID}"
    assert body["base"] == "main"

    update_sql = conn.execute.await_args_list[0].args[0]
    assert "SET status = 'committed'" in update_sql
