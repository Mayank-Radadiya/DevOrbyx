"""Configuration for Temporal's numeric, five-field UTC cron overrides."""

import os
import re

_FIELD_BOUNDS = ((0, 59), (0, 23), (1, 31), (1, 12), (0, 6))
_FIELD_ITEM = re.compile(r"(\*|[0-9]{1,2})(?:-([0-9]{1,2}))?(?:/([0-9]{1,2}))?")


def _valid_item(item: str, minimum: int, maximum: int) -> bool:
    match = _FIELD_ITEM.fullmatch(item)
    if not match:
        return False
    start, end, step = match.groups()
    if step is not None and not 1 <= int(step) <= maximum - minimum + 1:
        return False
    if start == "*":
        return end is None
    start_value = int(start)
    end_value = int(end) if end is not None else start_value
    return minimum <= start_value <= end_value <= maximum


def schedule_cron(env_key: str, default: str) -> str:
    """Read a UTC cron override before sending a schedule to Temporal."""
    fields = os.environ.get(env_key, default).split()
    if len(fields) != len(_FIELD_BOUNDS) or not all(
        _valid_item(item, minimum, maximum)
        for field, (minimum, maximum) in zip(fields, _FIELD_BOUNDS, strict=True)
        for item in field.split(",")
    ):
        raise ValueError(f"{env_key} must be a valid five-field numeric UTC cron expression")
    return " ".join(fields)
