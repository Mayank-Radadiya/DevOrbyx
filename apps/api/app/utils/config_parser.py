"""Utility for reading and parsing repository-level .devorbit.yml configurations."""

from __future__ import annotations

import logging
from pathlib import Path

import yaml
from pydantic import ValidationError

from app.schemas.config import DevOrbitConfig

logger = logging.getLogger("devorbyx.utils.config_parser")

CONFIG_FILENAMES = (".devorbit.yml", ".devorbit.yaml")


class DevOrbitConfigError(Exception):
    """Raised when .devorbit.yml configuration is malformed or invalid."""


def parse_devorbit_config(repo_path: Path | str) -> DevOrbitConfig:
    """Locates, parses, and validates the repository guardrail configuration file.

    Checks for `.devorbit.yml` (preferred) or `.devorbit.yaml` within the root
    of the specified repository path.

    Args:
        repo_path: Path to the local root directory of the cloned repository.

    Returns:
        DevOrbitConfig: A validated, strongly typed configuration model. If no
            configuration file exists, returns a default DevOrbitConfig instance.

    Raises:
        DevOrbitConfigError: If the file contains malformed YAML, invalid types,
            unknown fields, or security path violations.
    """
    repo_root = Path(repo_path).resolve()
    if not repo_root.exists() or not repo_root.is_dir():
        logger.warning(
            "Repository path '%s' does not exist or is not a directory; falling back to default",
            repo_path,
        )
        return DevOrbitConfig()

    config_file: Path | None = None
    for candidate_name in CONFIG_FILENAMES:
        candidate_path = repo_root / candidate_name
        if candidate_path.is_file():
            config_file = candidate_path
            break

    # If neither .devorbit.yml nor .devorbit.yaml exists, return safe system defaults
    if config_file is None:
        return DevOrbitConfig()

    # Security: Directory containment check to prevent symlink path traversal
    try:
        resolved_config = config_file.resolve()
        if not resolved_config.is_relative_to(repo_root):
            raise DevOrbitConfigError(
                f"Security violation: configuration file '{config_file}' "
                f"resolves outside repository root."
            )
    except DevOrbitConfigError:
        raise
    except Exception as exc:
        raise DevOrbitConfigError(
            f"Failed to resolve configuration file path '{config_file}': {exc}"
        ) from exc

    try:
        content = config_file.read_text(encoding="utf-8")
    except OSError as exc:
        raise DevOrbitConfigError(
            f"Failed to read configuration file '{config_file.name}': {exc}"
        ) from exc

    return parse_devorbit_config_yaml(content, filename=config_file.name)


def parse_devorbit_config_yaml(
    yaml_content: str,
    filename: str = ".devorbit.yml",
) -> DevOrbitConfig:
    """Parses and validates raw YAML string content into a DevOrbitConfig instance.

    Args:
        yaml_content: Raw YAML text content of the configuration file.
        filename: Optional filename label used for error reporting.

    Returns:
        DevOrbitConfig: Validated strongly typed configuration instance.

    Raises:
        DevOrbitConfigError: If the content is malformed YAML, contains invalid types,
            or violates the schema.
    """
    if not yaml_content or not yaml_content.strip():
        return DevOrbitConfig()

    try:
        raw_data = yaml.safe_load(yaml_content)
    except yaml.YAMLError as exc:
        raise DevOrbitConfigError(f"Malformed YAML syntax in '{filename}': {exc}") from exc

    if raw_data is None:
        return DevOrbitConfig()

    if not isinstance(raw_data, dict):
        raise DevOrbitConfigError(
            f"Invalid structure in '{filename}': top-level configuration "
            f"must be a mapping (dictionary), got {type(raw_data).__name__}."
        )

    try:
        return DevOrbitConfig.model_validate(raw_data)
    except ValidationError as exc:
        error_details: list[str] = []
        for error in exc.errors():
            loc = " -> ".join(str(elem) for elem in error.get("loc", []))
            msg = error.get("msg", "Invalid value")
            error_details.append(f"[{loc}]: {msg}" if loc else msg)
        formatted_errors = "; ".join(error_details)
        raise DevOrbitConfigError(
            f"Configuration validation error in '{filename}': {formatted_errors}"
        ) from exc
