"""Integration tests: per-issue budget cap scoping (epic-8 Task 1.4).

Runs against a real Postgres when DATABASE_URL (or the dev default) is
reachable; skips otherwise. Verifies that per_issue caps match ONLY the
issue named in the request metadata — never repo/org-wide.
"""

import os
import uuid as uuid_pkg

import pytest

pytest.importorskip("asyncpg")
pytest_asyncio = pytest.importorskip("pytest_asyncio")

DSN = os.environ.get(
    "DATABASE_URL", "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx"
).replace("postgresql+asyncpg://", "postgresql://")

pytestmark = [
    pytest.mark.asyncio,
    pytest.mark.skipif(os.environ.get("SKIP_DB_TESTS") == "1", reason="SKIP_DB_TESTS set"),
]


@pytest_asyncio.fixture
async def db():
    import asyncpg

    conn = await asyncpg.connect(DSN)
    yield conn
    await conn.close()


@pytest.fixture
def scoped_ids(db):
    ids = {
        "org": str(uuid_pkg.uuid4()),
        "repo": str(uuid_pkg.uuid4()),
        "issue_a": str(uuid_pkg.uuid4()),
        "issue_b": str(uuid_pkg.uuid4()),
        "cap": str(uuid_pkg.uuid4()),
        "user": str(uuid_pkg.uuid4()),
    }
    yield ids


async def _cleanup(conn, org_id):
    # budget_caps/issues/repos cascade from orgs
    await conn.execute("DELETE FROM orgs WHERE id = $1", uuid_pkg.UUID(org_id))


@pytest.fixture
def hooks_env(monkeypatch, db):
    """Point litellm_hooks' pool at our live test connection."""
    import sys
    from pathlib import Path

    infra_dir = Path(__file__).resolve().parents[3] / "infra"
    if str(infra_dir) not in sys.path:
        sys.path.insert(0, str(infra_dir))

    class DirectConn:
        async def fetch(self, query, *args):
            return await db.fetch(query, *args)

        async def execute(self, query, *args):
            return await db.execute(query, *args)

    class Pool:
        def acquire(self):
            class Ctx:
                async def __aenter__(self):
                    return DirectConn()

                async def __aexit__(self, *a):
                    return False

            return Ctx()

    async def get_pool():
        return Pool()

    monkeypatch.setattr("litellm_hooks.get_db_pool", get_pool)
    return get_pool


async def test_per_issue_cap_blocks_only_matching_issue(db, scoped_ids, hooks_env):
    from litellm_hooks import check_budget_cap

    org = uuid_pkg.UUID(scoped_ids["org"])
    repo = uuid_pkg.UUID(scoped_ids["repo"])
    issue_a = uuid_pkg.UUID(scoped_ids["issue_a"])
    issue_b = uuid_pkg.UUID(scoped_ids["issue_b"])

    try:
        await db.execute(
            "INSERT INTO orgs (id, name, slug) VALUES ($1, 'captest', $2)",
            org,
            f"captest-{org.hex[:10]}",
        )
        # budget_caps.created_by_user_id is NOT NULL + FK → users.
        await db.execute(
            "INSERT INTO users (id, github_id, github_username) VALUES ($1, $2, 'captest-user')",
            uuid_pkg.UUID(scoped_ids["user"]),
            f"captest-{scoped_ids['user'][:10]}",
        )
        await db.execute(
            "INSERT INTO repos (id, org_id, github_repo_id, full_name, default_branch) "
            "VALUES ($1, $2, $3, 'cap/test', 'main')",
            repo,
            org,
            f"captest-{repo.hex[:10]}",
        )
        for iid, num in ((issue_a, 1), (issue_b, 2)):
            await db.execute(
                "INSERT INTO issues (id, repo_id, github_issue_id, "
                "github_issue_number, title, author_github_username) "
                "VALUES ($1, $2, $3, $4, 'cap issue', 'tester')",
                iid,
                repo,
                f"cap-{iid.hex[:10]}",
                num,
            )
        # Per-issue cap on issue A, already exhausted
        await db.execute(
            "INSERT INTO budget_caps (id, org_id, repo_id, issue_id, cap_type, "
            "cap_amount, current_spend, created_by_user_id) "
            "VALUES ($1, $2, $3, $4, 'per_issue', 1.00, 1.01, $5)",
            uuid_pkg.UUID(scoped_ids["cap"]),
            org,
            repo,
            issue_a,
            uuid_pkg.UUID(scoped_ids["user"]),
        )

        metadata = {"org_id": str(org), "repo_id": str(repo)}

        # Matching issue → blocked
        assert await check_budget_cap({**metadata, "issue_id": str(issue_a)}) is False
        # Other issue on same repo → passes (no repo-wide fallback)
        assert await check_budget_cap({**metadata, "issue_id": str(issue_b)}) is True
        # Same exhausted cap without any issue context must NOT block via per_issue row
        assert await check_budget_cap(dict(metadata)) is True
    finally:
        await _cleanup(db, scoped_ids["org"])


async def test_record_cost_accrues_only_to_matching_issue(db, scoped_ids, hooks_env):
    from litellm_hooks import record_cost_db

    org = uuid_pkg.UUID(scoped_ids["org"])
    repo = uuid_pkg.UUID(scoped_ids["repo"])
    issue_a = uuid_pkg.UUID(scoped_ids["issue_a"])
    issue_b = uuid_pkg.UUID(scoped_ids["issue_b"])

    try:
        await db.execute(
            "INSERT INTO orgs (id, name, slug) VALUES ($1, 'capcost', $2)",
            org,
            f"capcost-{org.hex[:10]}",
        )
        await db.execute(
            "INSERT INTO users (id, github_id, github_username) VALUES ($1, $2, 'capcost-user')",
            uuid_pkg.UUID(scoped_ids["user"]),
            f"capcost-{scoped_ids['user'][:10]}",
        )
        await db.execute(
            "INSERT INTO repos (id, org_id, github_repo_id, full_name, default_branch) "
            "VALUES ($1, $2, $3, 'cap/cost', 'main')",
            repo,
            org,
            f"capcost-{repo.hex[:10]}",
        )
        for iid, num in ((issue_a, 1), (issue_b, 2)):
            await db.execute(
                "INSERT INTO issues (id, repo_id, github_issue_id, "
                "github_issue_number, title, author_github_username) "
                "VALUES ($1, $2, $3, $4, 'cap cost issue', 'tester')",
                iid,
                repo,
                f"capcost-{iid.hex[:10]}",
                num,
            )
        await db.execute(
            "INSERT INTO budget_caps (id, org_id, repo_id, issue_id, cap_type, cap_amount, "
            "created_by_user_id) VALUES ($1, $2, $3, $4, 'per_issue', 5.00, $5)",
            uuid_pkg.UUID(scoped_ids["cap"]),
            org,
            repo,
            issue_a,
            uuid_pkg.UUID(scoped_ids["user"]),
        )

        metadata = {"org_id": str(org), "repo_id": str(repo), "issue_id": str(issue_b)}
        assert await record_cost_db(metadata, 0.25) is True

        spend = await db.fetchval(
            "SELECT current_spend FROM budget_caps WHERE id = $1",
            uuid_pkg.UUID(scoped_ids["cap"]),
        )
        assert spend == 0, "spend on issue B must not accrue to issue A's cap"

        metadata["issue_id"] = str(issue_a)
        assert await record_cost_db(metadata, 0.25) is True
        spend = await db.fetchval(
            "SELECT current_spend FROM budget_caps WHERE id = $1",
            uuid_pkg.UUID(scoped_ids["cap"]),
        )
        assert str(spend) == "0.250000"
    finally:
        await _cleanup(db, scoped_ids["org"])
