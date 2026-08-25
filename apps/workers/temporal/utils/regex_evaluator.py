"""Compatibility shim re-exporting app.utils.regex_evaluator."""

from app.utils.regex_evaluator import (
    DEFAULT_EVALUATION_TIMEOUT,
    evaluate_file_against_custom_rules,
    evaluate_regex_with_timeout,
    matches_glob,
)

__all__ = [
    "DEFAULT_EVALUATION_TIMEOUT",
    "evaluate_file_against_custom_rules",
    "evaluate_regex_with_timeout",
    "matches_glob",
]
