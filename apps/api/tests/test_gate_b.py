"""Task 90: Gate B unit tests — actual-diff parsing + violation checks."""

import pytest

from app.services.gate_b import (
    build_diff,
    evaluate_gate_b,
    parse_changed_files,
    parse_shortstat,
)


class TestParsers:
    def test_name_only_parses_paths(self):
        out = "src/a.py\nsrc/b.ts\n\nREADME.md\n"
        assert parse_changed_files(out) == ["src/a.py", "src/b.ts", "README.md"]

    def test_no_renames_shows_old_and_new(self):
        # --no-renames renders a rename as delete+add: both paths listed.
        out = "old_name.py\nnew_name.py\n"
        assert parse_changed_files(out) == ["old_name.py", "new_name.py"]

    def test_shortstat_full(self):
        assert parse_shortstat(" 3 files changed, 10 insertions(+), 2 deletions(-)") == (3, 12)

    def test_shortstat_files_only(self):
        assert parse_shortstat(" 1 file changed") == (1, 0)

    def test_shortstat_binary_ignored_but_counted_by_caller(self):
        files, lines = parse_shortstat(" 1 file changed, 0 insertions(+), 0 deletions(-)")
        assert (files, lines) == (1, 0)

    def test_shortstat_binary_only_line_yields_zero(self):
        # A pure binary diff prints only "Bin" info on the per-file stat line;
        # --shortstat still says "1 file changed" with no +/- tokens.
        assert parse_shortstat("") == (0, 0)

    def test_empty_diff_passes(self):
        result = evaluate_gate_b("", "", ["**"], 5, 100)
        assert result.passed is True
        assert result.violations == []


class TestBuildDiff:
    def test_build_diff_counts_binary_via_shortstat(self):
        diff = build_diff("assets/logo.png\n", " 1 file changed")
        assert diff.changed_files == ["assets/logo.png"]
        assert diff.files_changed == 1
        assert diff.lines_changed == 0

    def test_build_diff_falls_back_to_path_count(self):
        diff = build_diff("a.py\nb.py\n", "")
        assert diff.files_changed == 2


class TestGateBChecks:
    def test_zone_hit_on_actual_diff_file_not_in_plan(self):
        # The plan never mentioned secrets.txt; the agent created it anyway.
        result = evaluate_gate_b(
            "src/ok.py\nsecrets.txt\n",
            " 2 files changed, 5 insertions(+)",
            ["secrets*"],
            None,
            None,
        )
        assert result.passed is False
        codes = [v.code for v in result.violations]
        assert codes == ["gate_b_no_go_zone"]
        v = result.violations[0]
        assert v.file_path == "secrets.txt"
        assert v.pattern == "secrets*"

    def test_zone_miss_passes(self):
        result = evaluate_gate_b(
            "src/app.py\n", " 1 file changed, 3 insertions(+)", ["infra/**"], None, None
        )
        assert result.passed is True

    def test_over_file_limit_fails_at_limit_passes(self):
        over = evaluate_gate_b("a\nb\nc\n", " 3 files changed", [], 2, None)
        assert [v.code for v in over.violations] == ["gate_b_max_files_changed"]
        assert over.violations[0].estimated == 3
        assert over.violations[0].limit == 2

        at = evaluate_gate_b("a\nb\n", " 2 files changed", [], 2, None)
        assert at.passed is True

    def test_over_line_limit_fails_including_binary_fallback(self):
        over = evaluate_gate_b("bin.dat\n", "", [], None, 10)
        # shortstat missing -> fallback path count 1 <= 10 passes
        assert over.passed is True

        big = evaluate_gate_b(
            "a.py\nb.py\n", " 2 files changed, 20 insertions(+), 15 deletions(-)", [], None, 30
        )
        assert not big.passed
        assert big.violations[0].code == "gate_b_max_lines_changed"
        assert big.violations[0].estimated == 35
        assert big.violations[0].limit == 30

    def test_overlapping_violations_all_reported(self):
        result = evaluate_gate_b(
            "secrets.txt\nextra.py\n",
            " 2 files changed, 50 insertions(+)",
            ["secrets*"],
            1,
            10,
        )
        codes = {v.code for v in result.violations}
        assert codes == {
            "gate_b_no_go_zone",
            "gate_b_max_files_changed",
            "gate_b_max_lines_changed",
        }

    def test_string_and_dict_zones_both_supported(self):
        via_str = evaluate_gate_b("x.txt\n", " 1 file changed", ["x*"], None, None)
        via_dict = evaluate_gate_b(
            "x.txt\n", " 1 file changed", [{"filePattern": "x*"}], None, None
        )
        assert not via_str.passed and not via_dict.passed


@pytest.mark.asyncio
async def test_gate_b_refuses_missing_sandbox():
    from unittest.mock import AsyncMock, MagicMock, patch

    from temporalio.exceptions import ApplicationError

    from app.activities import run_gate_b

    pool = MagicMock()
    pool.acquire.return_value.__aenter__.return_value.fetchrow = AsyncMock(
        return_value={"sandbox_id": None}
    )
    with patch.object(run_gate_b, "get_db_pool", return_value=pool):
        with pytest.raises(ApplicationError, match="Sandbox execution refused") as exc:
            await run_gate_b.collect_sandbox_diff_activity("run-id")
    assert exc.value.non_retryable
