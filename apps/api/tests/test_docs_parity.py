"""Doc-schema parity test (Task 180): the reference.md example must validate."""

import re
from pathlib import Path

import yaml

from app.schemas.config import DevOrbitConfig
from app.utils.config_parser import parse_devorbit_config_yaml

REFERENCE_MD = Path(__file__).resolve().parents[3] / "docs" / "configuration" / "reference.md"


def _extract_parity_example() -> str:
    fences = re.findall(r"```yaml\n(.*?)```", REFERENCE_MD.read_text(encoding="utf-8"), re.DOTALL)
    for fence in fences:
        if "parity-example" in fence:
            return fence
    raise AssertionError("parity-example YAML fence not found in reference.md")


def test_reference_example_validates_against_backend_schema():
    """The copy-pasteable YAML in reference.md must pass backend validation unchanged."""
    example = _extract_parity_example()
    config = DevOrbitConfig.model_validate(yaml.safe_load(example))
    assert len(config.no_go_zones) > 0
    assert (config.blast_radius.max_files, config.blast_radius.max_lines) == (10, 500)
    assert config.testing.test_command == "bun test"
    assert config.testing.lint_command == "bun run lint"
    assert len(config.style_guide_paths) > 0
    assert (config.model.provider, config.model.name) == ("anthropic", "claude-3-5-sonnet")


def test_reference_example_parses_through_config_parser():
    """Same example must survive the real parser entry point used on push events."""
    config = parse_devorbit_config_yaml(_extract_parity_example())
    assert isinstance(config, DevOrbitConfig)
    assert config.testing.test_command == "bun test"
