"""Gate A unit tests (Task 78) — boundary fixtures, pure function."""

import pytest

from app.services.gate_a import evaluate_gate_a, glob_matches


def _plan(files: list[list[str]] | None = None, files_n: int = 0, lines: int = 0):
    steps = [
        {"id": f"s{i}", "description": f"step {i}", "files": fs or []}
        for i, fs in enumerate(files or [])
    ]
    return {
        "summary": "test plan",
        "steps": steps,
        "testingStrategy": "run tests",
        "estimatedTotalFiles": files_n,
        "estimatedTotalLines": lines,
    }


class TestGlobMatching:
    def test_nested_double_star(self):
        assert glob_matches("src/**", "src/app/x.ts")

    def test_double_star_matches_root(self):
        assert glob_matches("src/**/x.ts", "src/x.ts")

    def test_single_star_within_segment(self):
        assert glob_matches("*.ts", "a.ts")
        assert not glob_matches("*.ts", "dir/a.ts")

    def test_exact_file(self):
        assert glob_matches("infra/migrations/0001.sql", "infra/migrations/0001.sql")

    def test_leading_dot_slash_normalized(self):
        assert glob_matches("src/**", "./src/app/y.py")

    def test_question_mark(self):
        assert glob_matches("file?.txt", "file1.txt")
        assert not glob_matches("file?.txt", "file10.txt")


class TestNoGoZones:
    def test_zone_hit(self):
        plan = _plan([["src/app/x.ts"]])
        res = evaluate_gate_a(plan, [{"filePattern": "src/**"}], None, None)
        assert not res.passed
        v = res.violations[0]
        assert v.code == "no_go_zone"
        assert v.pattern == "src/**"
        assert v.file_path == "src/app/x.ts"

    def test_zone_miss_passes(self):
        plan = _plan([["docs/readme.md"]])
        res = evaluate_gate_a(plan, [{"filePattern": "src/**"}], None, None)
        assert res.passed

    def test_zero_file_plan_never_hits_zones(self):
        res = evaluate_gate_a(_plan([]), [{"filePattern": "**"}], None, None)
        assert res.passed

    def test_snake_case_zone_keys_supported(self):
        plan = _plan([["a.py"]])
        res = evaluate_gate_a(plan, [{"file_pattern": "*.py"}], None, None)
        assert not res.passed


class TestBlastRadius:
    def test_at_limit_files_passes(self):
        res = evaluate_gate_a(_plan([["a.ts"], ["b.ts"]], files_n=2, lines=10), [], 2, 100)
        assert res.passed

    def test_over_limit_files_fails(self):
        res = evaluate_gate_a(_plan([], files_n=3), [], 2, None)
        assert not res.passed
        assert res.violations[0].code == "max_files_changed"
        assert res.violations[0].limit == 2
        assert res.violations[0].estimated == 3

    def test_over_limit_lines_fails(self):
        res = evaluate_gate_a(_plan([], files_n=1, lines=101), [], None, 100)
        assert not res.passed
        assert res.violations[0].code == "max_lines_changed"

    def test_at_limit_lines_passes(self):
        res = evaluate_gate_a(_plan([], files_n=1, lines=100), [], None, 100)
        assert res.passed


class TestOverlappingViolations:
    def test_all_violations_reported(self):
        plan = _plan([["infra/migrations/0001.sql"]], files_n=9, lines=9999)
        res = evaluate_gate_a(
            plan,
            [{"filePattern": "infra/migrations/**"}],
            max_files_changed=5,
            max_lines_changed=500,
        )
        assert not res.passed
        codes = {v.code for v in res.violations}
        assert codes == {"no_go_zone", "max_files_changed", "max_lines_changed"}

    def test_no_limits_no_zones_passes(self):
        assert evaluate_gate_a(_plan([["x.rs"]], files_n=50, lines=50_000), [], None, None).passed


@pytest.mark.parametrize(
    "pattern,path,expected",
    [
        ("{a,b}.py", "a.py", True),
        ("**/*.test.ts", "deep/nested/x.test.ts", True),
        ("*", "anything.txt", True),
    ],
)
def test_misc_patterns(pattern, path, expected):
    assert glob_matches(pattern, path) is expected


class TestStringZones:
    """get_gate_inputs_activity returns raw file_pattern strings from the DB."""

    def test_plain_string_zone_matches(self):
        plan = {
            "steps": [{"id": "1", "description": "d", "files": ["infra/migrations/0001_init.sql"]}]
        }
        result = evaluate_gate_a(plan, ["infra/migrations/**"], None, None)
        assert not result.passed
        assert result.violations[0].code == "no_go_zone"
        assert result.violations[0].pattern == "infra/migrations/**"

    def test_plain_string_zone_miss_passes(self):
        plan = {"steps": [{"id": "1", "description": "d", "files": ["src/app.ts"]}]}
        assert evaluate_gate_a(plan, ["infra/migrations/**"], None, None).passed

    def test_mixed_string_and_dict_zones(self):
        plan = {"steps": [{"id": "1", "description": "d", "files": ["secrets.txt", "src/a.ts"]}]}
        result = evaluate_gate_a(plan, ["secrets.txt", {"filePattern": "src/**"}], None, None)
        assert not result.passed
        assert len(result.violations) == 2
