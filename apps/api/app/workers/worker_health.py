"""HTTP liveness and readiness probes for the Temporal worker."""

import json
import logging
import os
import threading
from collections.abc import Iterable
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from time import monotonic
from typing import Literal, TypedDict

logger = logging.getLogger("devorbyx.workers.health")

HEARTBEAT_STALE_AFTER_SECONDS = 60
_ScheduleStatus = Literal["pending", "registered", "failed"]


@dataclass
class _WorkerHealth:
    running: bool = False
    polling: bool = False
    started_at: float | None = None
    last_heartbeat: float = 0.0
    schedules: dict[str, _ScheduleStatus] = field(default_factory=dict)


class _HealthSnapshot(TypedDict):
    status: str
    service: str
    live: bool
    ready: bool
    polling: bool
    uptime_seconds: int
    schedules: dict[str, dict[str, str | None]]


_state = _WorkerHealth()
_state_lock = threading.Lock()
_server: ThreadingHTTPServer | None = None


def mark_started(required_schedule_ids: Iterable[str]) -> None:
    """Start the health lifecycle with the worker's fixed schedule IDs."""
    global _state
    with _state_lock:
        now = monotonic()
        _state = _WorkerHealth(
            running=True,
            started_at=now,
            last_heartbeat=now,
            schedules=dict.fromkeys(required_schedule_ids, "pending"),
        )


def mark_heartbeat(*, polling: bool) -> None:
    """Record event-loop progress and the current SDK polling state."""
    with _state_lock:
        _state.last_heartbeat = monotonic()
        _state.polling = polling


def mark_schedule_result(schedule_id: str, *, registered: bool) -> None:
    """Record a schedule's outcome using its ID and a fixed status."""
    with _state_lock:
        _state.schedules[schedule_id] = "registered" if registered else "failed"


def mark_stopped() -> None:
    """Mark the worker as stopped and retain its last schedule outcomes."""
    with _state_lock:
        _state.running = False
        _state.polling = False


def health_snapshot() -> _HealthSnapshot:
    """Return a consistent, sanitized snapshot for the HTTP probe thread."""
    with _state_lock:
        now = monotonic()
        live = _state.running and now - _state.last_heartbeat < HEARTBEAT_STALE_AFTER_SECONDS
        ready = (
            live
            and _state.polling
            and all(status == "registered" for status in _state.schedules.values())
        )
        return {
            "status": "ok" if ready else "error",
            "service": "temporal-worker",
            "live": live,
            "ready": ready,
            "polling": _state.polling,
            "uptime_seconds": int(now - _state.started_at) if _state.started_at is not None else 0,
            "schedules": {
                schedule_id: {
                    "status": status,
                    "reason": "registration_failed" if status == "failed" else None,
                }
                for schedule_id, status in _state.schedules.items()
            },
        }


class _Handler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        """Serve liveness or readiness, with legacy /health using readiness."""
        if self.path not in ("/health", "/health/live", "/health/ready"):
            self.send_response(404)
            self.end_headers()
            return
        snapshot = health_snapshot()
        healthy = snapshot["live"] if self.path == "/health/live" else snapshot["ready"]
        snapshot["status"] = "ok" if healthy else "error"
        body = json.dumps(snapshot).encode()
        self.send_response(200 if healthy else 503)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        # Keep worker logs clean; health probes are noisy.
        pass


def start_health_server(port: int | None = None) -> int:
    """Starts the sidecar once per process; returns the bound port."""
    global _server
    if _server is not None:
        return _server.server_address[1]
    resolved = port if port is not None else int(os.getenv("WORKER_HEALTH_PORT", "8080"))
    _server = ThreadingHTTPServer(("0.0.0.0", resolved), _Handler)
    thread = threading.Thread(target=_server.serve_forever, daemon=True)
    thread.start()
    bound_port = _server.server_address[1]
    logger.info("Worker health sidecar listening on :%d/health", bound_port)
    return bound_port
