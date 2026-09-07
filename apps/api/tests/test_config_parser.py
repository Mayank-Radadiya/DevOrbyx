"""Unit tests for .devorbit.yml configuration parser in apps/api."""

import os
from pathlib import Path

import pytest

from app.schemas.config import (
    BlastRadiusConfig,
    DevOrbitConfig,
    ModelConfig,
    TestingConfig,
)
from app.utils.config_parser import DevOrbitConfigError, parse_devorbit_config


def test_default_fallback_empty_directory(tmp_path: Path):
    """Asserts that an empty directory returns default DevOrbitConfig."""
    config = parse_devorbit_config(tmp_path)
    assert isinstance(config, DevOrbitConfig)
    assert config.no_go_zones == []
    assert config.blast_radius == BlastRadiusConfig(max_files=10, max_lines=500)
    assert config.testing == TestingConfig(test_command=None, lint_command=None)
    assert config.style_guide_paths == []
    assert config.model == ModelConfig(provider="anthropic", name="claude-3-5-sonnet")


def test_default_fallback_nonexistent_directory(tmp_path: Path):
    """Asserts that a nonexistent directory path falls back to default DevOrbitConfig."""
    nonexistent = tmp_path / "does_not_exist"
    config = parse_devorbit_config(nonexistent)
    assert isinstance(config, DevOrbitConfig)
    assert config.no_go_zones == []
    assert config.blast_radius.max_files == 10


def test_valid_full_config_yml(tmp_path: Path):
    """Asserts that a fully populated .devorbit.yml file parses correctly with all typed fields."""
    yaml_content = """
no_go_zones:
  - "packages/db/migrations/*"
  - ".env*"
  - "infra/vault/**"
  - "apps/api/app/core/security.py"

blast_radius:
  max_files: 25
  max_lines: 1200

testing:
  test_command: "bun test"
  lint_command: "bun run lint"

style_guide_paths:
  - "docs/styleguide.md"
  - "docs/conventions.md"

model:
  provider: "openai"
  name: "gpt-4o"
"""
    config_file = tmp_path / ".devorbit.yml"
    config_file.write_text(yaml_content, encoding="utf-8")

    config = parse_devorbit_config(tmp_path)
    assert config.no_go_zones == [
        "packages/db/migrations/*",
        ".env*",
        "infra/vault/**",
        "apps/api/app/core/security.py",
    ]
    assert config.blast_radius.max_files == 25
    assert config.blast_radius.max_lines == 1200
    assert config.testing.test_command == "bun test"
    assert config.testing.lint_command == "bun run lint"
    assert config.style_guide_paths == ["docs/styleguide.md", "docs/conventions.md"]
    assert config.model.provider == "openai"
    assert config.model.name == "gpt-4o"


def test_valid_full_config_yaml_extension(tmp_path: Path):
    """Asserts that .devorbit.yaml is detected when .devorbit.yml is not present."""
    yaml_content = """
no_go_zones:
  - "secrets.json"
blast_radius:
  max_files: 5
  max_lines: 200
"""
    config_file = tmp_path / ".devorbit.yaml"
    config_file.write_text(yaml_content, encoding="utf-8")

    config = parse_devorbit_config(tmp_path)
    assert config.no_go_zones == ["secrets.json"]
    assert config.blast_radius.max_files == 5
    assert config.blast_radius.max_lines == 200
    assert config.testing.test_command is None


def test_priority_yml_over_yaml(tmp_path: Path):
    """Asserts that .devorbit.yml takes precedence if both exist."""
    (tmp_path / ".devorbit.yml").write_text("no_go_zones: ['from_yml']\n", encoding="utf-8")
    (tmp_path / ".devorbit.yaml").write_text("no_go_zones: ['from_yaml']\n", encoding="utf-8")

    config = parse_devorbit_config(tmp_path)
    assert config.no_go_zones == ["from_yml"]


def test_partial_config_merging(tmp_path: Path):
    """Asserts that partial configurations seamlessly adopt defaults for missing sections."""
    yaml_content = """
testing:
  lint_command: "ruff check ."
"""
    (tmp_path / ".devorbit.yml").write_text(yaml_content, encoding="utf-8")

    config = parse_devorbit_config(tmp_path)
    assert config.testing.lint_command == "ruff check ."
    assert config.testing.test_command is None
    assert config.no_go_zones == []
    assert config.blast_radius.max_files == 10
    assert config.blast_radius.max_lines == 500
    assert config.style_guide_paths == []
    assert config.model.provider == "anthropic"


def test_empty_and_whitespace_yaml_file(tmp_path: Path):
    """Asserts that completely empty or whitespace-only files evaluate cleanly to defaults."""
    # 1. 0-byte file
    (tmp_path / ".devorbit.yml").write_text("", encoding="utf-8")
    config = parse_devorbit_config(tmp_path)
    assert config.no_go_zones == []
    assert config.blast_radius.max_files == 10

    # 2. Whitespace and comments only
    (tmp_path / ".devorbit.yml").write_text("   \n# Just a comment\n   \n", encoding="utf-8")
    config = parse_devorbit_config(tmp_path)
    assert config.no_go_zones == []
    assert config.blast_radius.max_files == 10


def test_null_values_in_yaml(tmp_path: Path):
    """Asserts that explicit null / empty YAML keys fall back to defaults safely."""
    yaml_content = """
no_go_zones: null
blast_radius: null
testing: null
style_guide_paths: null
model: null
"""
    (tmp_path / ".devorbit.yml").write_text(yaml_content, encoding="utf-8")

    config = parse_devorbit_config(tmp_path)
    assert config.no_go_zones == []
    assert config.blast_radius.max_files == 10
    assert config.blast_radius.max_lines == 500
    assert config.testing.test_command is None
    assert config.style_guide_paths == []
    assert config.model.provider == "anthropic"


def test_malformed_yaml_syntax_raises_error(tmp_path: Path):
    """Asserts that invalid YAML syntax raises DevOrbitConfigError with a descriptive message."""
    malformed_yaml = """
no_go_zones: [unclosed list
blast_radius:
  max_files: 10
"""
    (tmp_path / ".devorbit.yml").write_text(malformed_yaml, encoding="utf-8")

    with pytest.raises(DevOrbitConfigError) as exc_info:
        parse_devorbit_config(tmp_path)

    assert "Malformed YAML syntax in '.devorbit.yml'" in str(exc_info.value)


def test_non_mapping_yaml_root_raises_error(tmp_path: Path):
    """Asserts that a top-level list or scalar in YAML raises DevOrbitConfigError."""
    (tmp_path / ".devorbit.yml").write_text("- item1\n- item2\n", encoding="utf-8")

    with pytest.raises(DevOrbitConfigError) as exc_info:
        parse_devorbit_config(tmp_path)

    assert "top-level configuration must be a mapping" in str(exc_info.value)


def test_unknown_top_level_key_raises_error(tmp_path: Path):
    """Asserts that unknown root keys are strictly rejected."""
    yaml_content = """
unknown_setting: "disallowed"
blast_radius:
  max_files: 10
"""
    (tmp_path / ".devorbit.yml").write_text(yaml_content, encoding="utf-8")

    with pytest.raises(DevOrbitConfigError) as exc_info:
        parse_devorbit_config(tmp_path)

    assert "Configuration validation error in '.devorbit.yml'" in str(exc_info.value)
    assert "unknown_setting" in str(exc_info.value)


def test_unknown_nested_key_raises_error(tmp_path: Path):
    """Asserts that unknown keys in nested objects are strictly rejected."""
    yaml_content = """
blast_radius:
  max_files: 10
  unauthorized_field: true
"""
    (tmp_path / ".devorbit.yml").write_text(yaml_content, encoding="utf-8")

    with pytest.raises(DevOrbitConfigError) as exc_info:
        parse_devorbit_config(tmp_path)

    assert "Configuration validation error in '.devorbit.yml'" in str(exc_info.value)
    assert "unauthorized_field" in str(exc_info.value)


def test_invalid_field_types_raise_error(tmp_path: Path):
    """Asserts that type mismatches raise DevOrbitConfigError."""
    # 1. String for max_files
    (tmp_path / ".devorbit.yml").write_text("blast_radius:\n  max_files: 'ten'\n", encoding="utf-8")
    with pytest.raises(DevOrbitConfigError) as exc_info:
        parse_devorbit_config(tmp_path)
    assert "max_files" in str(exc_info.value)

    # 2. Integer < 1 for max_lines
    (tmp_path / ".devorbit.yml").write_text("blast_radius:\n  max_lines: 0\n", encoding="utf-8")
    with pytest.raises(DevOrbitConfigError) as exc_info:
        parse_devorbit_config(tmp_path)
    assert "max_lines" in str(exc_info.value)

    # 3. Non-array for no_go_zones
    (tmp_path / ".devorbit.yml").write_text("no_go_zones: 'not-a-list'\n", encoding="utf-8")
    with pytest.raises(DevOrbitConfigError) as exc_info:
        parse_devorbit_config(tmp_path)
    assert "no_go_zones" in str(exc_info.value)


def test_empty_model_strings_raise_error(tmp_path: Path):
    """Asserts that blank provider or model names raise validation errors."""
    yaml_content = """
model:
  provider: ""
  name: "claude-3-5-sonnet"
"""
    (tmp_path / ".devorbit.yml").write_text(yaml_content, encoding="utf-8")

    with pytest.raises(DevOrbitConfigError) as exc_info:
        parse_devorbit_config(tmp_path)

    assert "provider" in str(exc_info.value)


def test_symlink_path_traversal_prevention(tmp_path: Path):
    """Asserts that symlinks pointing outside repository root are rejected."""
    outside_dir = tmp_path / "outside"
    outside_dir.mkdir()
    secret_file = outside_dir / "secret_config.yml"
    secret_file.write_text("no_go_zones: ['/etc/passwd']\n", encoding="utf-8")

    repo_dir = tmp_path / "repo"
    repo_dir.mkdir()
    symlink_config = repo_dir / ".devorbit.yml"
    os.symlink(secret_file, symlink_config)

    with pytest.raises(DevOrbitConfigError) as exc_info:
        parse_devorbit_config(repo_dir)

    assert "Security violation" in str(exc_info.value)


def test_auto_request_clarification_opt_in(tmp_path: Path):
    """Task 199: Asserts auto_request_clarification parses boolean and defaults to False."""
    # 1. Default when omitted
    (tmp_path / ".devorbit.yml").write_text("blast_radius:\n  max_files: 5\n", encoding="utf-8")
    cfg = parse_devorbit_config(tmp_path)
    assert cfg.auto_request_clarification is False

    # 2. Explicit opt-in true
    (tmp_path / ".devorbit.yml").write_text("auto_request_clarification: true\n", encoding="utf-8")
    cfg = parse_devorbit_config(tmp_path)
    assert cfg.auto_request_clarification is True

    # 3. Explicit opt-out false
    (tmp_path / ".devorbit.yml").write_text("auto_request_clarification: false\n", encoding="utf-8")
    cfg = parse_devorbit_config(tmp_path)
    assert cfg.auto_request_clarification is False

    # 4. Explicit null falls back to False
    (tmp_path / ".devorbit.yml").write_text("auto_request_clarification: null\n", encoding="utf-8")
    cfg = parse_devorbit_config(tmp_path)
    assert cfg.auto_request_clarification is False

    # 5. Invalid type (string) raises error
    (tmp_path / ".devorbit.yml").write_text("auto_request_clarification: 'yes'\n", encoding="utf-8")
    with pytest.raises(DevOrbitConfigError) as exc_info:
        parse_devorbit_config(tmp_path)
    assert "auto_request_clarification" in str(exc_info.value)
