"""Static checks for worker health probes and the production image entry point."""

import json
from pathlib import Path

import pytest
import yaml

_ROOT = Path(__file__).resolve().parents[3]


@pytest.mark.parametrize(
    "manifest", ["k8s/worker-deployment.yaml", "k8s/deployments/worker-deployment.yaml"]
)
def test_worker_http_probes_target_the_sidecar(manifest: str) -> None:
    deployment = yaml.safe_load((_ROOT / manifest).read_text())
    worker = deployment["spec"]["template"]["spec"]["containers"][0]
    health_port = next((port for port in worker.get("ports", []) if port["name"] == "health"), None)
    assert health_port and health_port["containerPort"] == 8080
    assert {"name": "WORKER_HEALTH_PORT", "value": "8080"} in worker["env"]

    for probe_name, path in (
        ("startupProbe", "/health/live"),
        ("livenessProbe", "/health/live"),
        ("readinessProbe", "/health/ready"),
    ):
        probe = worker[probe_name]
        assert "exec" not in probe
        assert probe["httpGet"] == {"path": path, "port": "health"}


def test_production_image_contains_the_temporal_wrapper() -> None:
    workflow = yaml.safe_load((_ROOT / ".github/workflows/deploy.yml").read_text())
    build = next(
        step["with"]
        for step in workflow["jobs"]["deploy_worker"]["steps"]
        if step.get("uses", "").startswith("docker/build-push-action@")
    )
    assert build["context"] == "."
    assert build["file"] == "apps/api/Dockerfile.worker"
    context = _ROOT / build["context"]
    instructions = (context / build["file"]).read_text().splitlines()
    for source in (
        "apps/api/pyproject.toml",
        "apps/api/uv.lock",
        "apps/api/app",
        "apps/workers/temporal",
    ):
        assert (context / source).exists()
        assert any(
            source in line.split()[1:-1] for line in instructions if line.startswith("COPY ")
        )
    assert (context / "apps/workers/temporal/main.py").is_file()
    assert (context / "apps/workers/temporal/config.py").is_file()
    assert "STOPSIGNAL SIGTERM" in instructions
    command = next(line.removeprefix("CMD ") for line in instructions if line.startswith("CMD "))
    assert json.loads(command) == ["python", "-m", "apps.workers.temporal.main"]

    deploy_probe = workflow["jobs"]["verify_deploy"]["steps"][0]["run"]
    assert 'probe "worker" "$PROD_WORKER_URL/health"' in deploy_probe
