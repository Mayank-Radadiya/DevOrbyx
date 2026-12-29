"""Offline checks for the production deployment workflow."""

import json
import os
import subprocess
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[3]
WORKFLOW_PATH = ROOT / ".github/workflows/deploy.yml"
RELEASE_SHA = "a" * 40
RELEASE_BRANCH = "v2.0.0"
RELEASE_REF = f"refs/heads/{RELEASE_BRANCH}"
MANUAL_RUN = {
    "event": "workflow_dispatch",
    "headSha": RELEASE_SHA,
    "headBranch": RELEASE_BRANCH,
    "conclusion": "success",
}

# Supply run-list fixtures without a GitHub connection. Support gh's inline jq
# flag as well as raw JSON so the actual filter can run in either form.
STUB_GH = r"""
gh() {
  local event='' filter=''
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --event) event="$2"; shift ;;
      --jq) filter="$2"; shift ;;
    esac
    shift
  done
  if [ -n "$filter" ]; then
    jq -r --arg event "$event" \
      'map(select($event == "" or .event == $event))' <<< "$GH_RUNS" | jq -r "$filter"
  else
    printf '%s\n' "$GH_RUNS"
  fi
  return "$GH_EXIT_CODE"
}
"""


@pytest.mark.parametrize(
    ("runs", "gh_exit_code", "dispatch_ref", "expected"),
    [
        pytest.param([MANUAL_RUN], 0, RELEASE_REF, 0, id="successful-manual"),
        pytest.param([{**MANUAL_RUN, "event": "push"}], 0, RELEASE_REF, 0, id="successful-push"),
        pytest.param([{**MANUAL_RUN, "headSha": "b" * 40}], 0, RELEASE_REF, 1, id="wrong-sha"),
        pytest.param([{**MANUAL_RUN, "conclusion": "failure"}], 0, RELEASE_REF, 1, id="failed"),
        pytest.param(
            [{**MANUAL_RUN, "conclusion": "cancelled"}], 0, RELEASE_REF, 1, id="cancelled"
        ),
        pytest.param(
            [{**MANUAL_RUN, "event": "pull_request"}], 0, RELEASE_REF, 1, id="pull-request"
        ),
        pytest.param([], 0, RELEASE_REF, 1, id="empty"),
        pytest.param([{**MANUAL_RUN, "headBranch": "main"}], 0, RELEASE_REF, 1, id="wrong-branch"),
        pytest.param([MANUAL_RUN], 1, RELEASE_REF, 1, id="query-error"),
        pytest.param([MANUAL_RUN], 0, "refs/pull/42/merge", 1, id="unmerged-ref"),
    ],
)
def test_ci_gate(
    runs: list[dict[str, str]], gh_exit_code: int, dispatch_ref: str, expected: int
) -> None:
    script = yaml.safe_load(WORKFLOW_PATH.read_text())["jobs"]["ci_gate"]["steps"][0]["run"]
    result = subprocess.run(
        ["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", STUB_GH + script],
        env={
            "PATH": os.environ.get("PATH", os.defpath),
            "GITHUB_REF": dispatch_ref,
            "GITHUB_REF_NAME": RELEASE_BRANCH,
            "GITHUB_SHA": RELEASE_SHA,
            "GH_RUNS": json.dumps(runs),
            "GH_EXIT_CODE": str(gh_exit_code),
        },
        capture_output=True,
        text=True,
        timeout=5,
        check=False,
    )
    assert result.returncode == expected, result.stdout + result.stderr


def test_production_deploy_publishes_the_manifest_worker_image() -> None:
    source = WORKFLOW_PATH.read_text()
    workflow = yaml.load(source, Loader=yaml.BaseLoader)
    assert workflow["on"] == {"workflow_dispatch": ""}
    assert "ghcr.io" not in source

    worker_job = workflow["jobs"]["deploy_worker"]
    build = next(
        step["with"]
        for step in worker_job["steps"]
        if step.get("uses", "").startswith("docker/build-push-action@")
    )
    assert build["push"] == "true"
    tags = build["tags"]
    for key, value in worker_job.get("env", {}).items():
        tags = tags.replace(f"${{{{ env.{key} }}}}", value)

    registry_image = "us-docker.pkg.dev/devorbit-prod/devorbit-registry/temporal-worker"
    assert tags.splitlines() == [
        f"{registry_image}:${{{{ github.sha }}}}",
        f"{registry_image}:latest",
    ]
    deployment = yaml.safe_load((ROOT / "k8s/worker-deployment.yaml").read_text())
    assert (
        deployment["spec"]["template"]["spec"]["containers"][0]["image"]
        == f"{registry_image}:latest"
    )
    kustomization = yaml.safe_load((ROOT / "k8s/kustomization.yaml").read_text())
    assert {"name": registry_image, "newTag": "latest"} in kustomization["images"]


def test_production_deploy_checks_service_health() -> None:
    workflow = yaml.safe_load(WORKFLOW_PATH.read_text())
    verification = workflow["jobs"]["verify_deploy"]
    assert verification["needs"] == ["deploy_web", "deploy_sse_relay", "deploy_worker"]
    script = verification["steps"][0]["run"]
    for probe in (
        'probe "web" "$PROD_WEB_URL/api/health"',
        'probe "api" "$PROD_API_URL/health"',
        'probe "sse-relay" "$PROD_SSE_URL/health"',
        'probe "litellm" "$PROD_LITELLM_URL/health/liveliness"',
        'probe "worker" "$PROD_WORKER_URL/health"',
    ):
        assert probe in script.splitlines()
