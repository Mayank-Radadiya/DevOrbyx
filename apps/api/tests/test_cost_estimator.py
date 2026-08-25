"""Unit tests for the heuristic run cost estimator."""

from app.services.cost_estimator import (
    DEFAULT_PRICING,
    PRICING_TABLE,
    RAG_TOKENS_PER_CHUNK,
    TOKENS_PER_LINE,
    estimate_run_cost,
)


def test_unknown_model_uses_default_pricing():
    plan = {"estimatedTotalLines": 1000, "steps": [{"id": "s1", "files": ["a"]}]}
    result = estimate_run_cost(plan, "totally-made-up-model")
    tokens = 1000 * TOKENS_PER_LINE
    expected_mid = round(
        (tokens * 0.7 / 1000) * DEFAULT_PRICING["input_per_1k_usd"]
        + (tokens * 0.3 / 1000) * DEFAULT_PRICING["output_per_1k_usd"],
        4,
    )
    assert result["totalMinUsd"] == round(expected_mid * 0.6, 2)
    assert result["totalMaxUsd"] == round(expected_mid * 1.6, 2)


def test_known_model_pricing_math():
    plan = {"estimatedTotalLines": 2000, "steps": []}
    price = PRICING_TABLE["gpt-4o"]
    result = estimate_run_cost(plan, "gpt-4o")
    tokens = 2000 * TOKENS_PER_LINE
    mid = (tokens * 0.7 / 1000) * price["input_per_1k_usd"]
    mid += (tokens * 0.3 / 1000) * price["output_per_1k_usd"]
    assert result["model"] == "gpt-4o"
    assert result["totalMinUsd"] == round(mid * 0.6, 2)
    assert result["totalMaxUsd"] == round(mid * 1.6, 2)


def test_per_step_split_by_file_share():
    plan = {
        "estimatedTotalLines": None,
        "steps": [
            {"id": "step-1", "files": ["a", "b", "c"]},
            {"id": "step-2", "files": ["d"]},
        ],
    }
    result = estimate_run_cost(plan, "gpt-4o-mini")
    s1, s2 = result["steps"]
    # no estimatedTotalLines -> files*80 per step -> 240 vs 80 lines
    assert s1["maxUsd"] > s2["maxUsd"]
    assert s1["id"] == "step-1"


def test_empty_or_missing_plan_is_free():
    assert estimate_run_cost(None, "gpt-4o")["totalMaxUsd"] == 0.0
    assert estimate_run_cost({}, "gpt-4o")["totalMaxUsd"] == 0.0


def test_high_complexity_costs_more_than_low():
    plan_lines = {"estimatedTotalLines": 1000, "steps": []}
    low = estimate_run_cost({**plan_lines, "riskAssessment": {"blastRadius": "low"}}, "gpt-4o")
    high = estimate_run_cost({**plan_lines, "riskAssessment": {"blastRadius": "high"}}, "gpt-4o")
    assert high["totalMaxUsd"] > low["totalMaxUsd"]
    assert high["totalMinUsd"] > low["totalMinUsd"]


def test_missing_blast_radius_defaults_to_medium():
    base = {"estimatedTotalLines": 1000, "steps": []}
    default = estimate_run_cost(dict(base), "gpt-4o")
    medium = estimate_run_cost({**base, "riskAssessment": {"blastRadius": "medium"}}, "gpt-4o")
    snake_case = estimate_run_cost(
        {**base, "risk_assessment": {"blast_radius": "high", "modified_files_count": 3}},
        "gpt-4o",
    )
    assert default == medium
    assert snake_case["totalMaxUsd"] > medium["totalMaxUsd"]
    assert (
        snake_case["totalMaxUsd"] == round(round(medium["totalMinUsd"] / 0.6, 2) * 1.6, 2)
        or snake_case["totalMaxUsd"] > default["totalMaxUsd"]
    )


def test_rag_chunks_add_prompt_tokens():
    plan = {"estimatedTotalLines": 1000, "steps": []}
    without = estimate_run_cost(plan, "gpt-4o")
    with_chunks = estimate_run_cost(plan, "gpt-4o", rag_chunks=10)
    chunk_tokens = 10 * RAG_TOKENS_PER_CHUNK
    price = PRICING_TABLE["gpt-4o"]

    def mid_for(tokens):
        return (tokens * 0.7 / 1000) * price["input_per_1k_usd"] + (tokens * 0.3 / 1000) * price[
            "output_per_1k_usd"
        ]

    expected_without = round(mid_for(1000 * TOKENS_PER_LINE), 4)
    expected_with = round(mid_for(1000 * TOKENS_PER_LINE + chunk_tokens), 4)
    assert with_chunks["totalMinUsd"] == round(expected_with * 0.6, 2)
    assert without["totalMinUsd"] == round(expected_without * 0.6, 2)
    assert with_chunks["totalMaxUsd"] > without["totalMaxUsd"]
    # zero chunks is identical to no argument
    assert estimate_run_cost(plan, "gpt-4o", rag_chunks=0) == without
