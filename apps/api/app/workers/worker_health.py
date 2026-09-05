"""Stdlib HTTP health sidecar for the Temporal worker (Task 152).

Exposes GET /health on $WORKER_HEALTH_PORT (default 8080) reporting whether
the worker is actively polling the Temporal cluster. No third-party deps:
uses http.server in a daemon thread so `worker.run()` stays blocking.

Payload contains only high-level status (no connection strings or traces).
"""

import json
import logging
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

logger = logging.getLogger("devorbyx.workers.health")

# A stale heartbeat means the poll loop is wedged: report 503.
HEARTBEAT_STALE_AFTER_SECONDS = 60

_state = {
    "polling": False,
    "task_queue": "",
    "temporal_address": "",
    "started_at": 0.0,
    "last_heartbeat": 0.0,
}

_server: HTTPServer | None = None


def mark_polling(task_queue: str, temporal_address: str) -> None:
    now = time.time()
    _state["polling"] = True
    _state["task_queue"] = task_queue
    _state["temporal_address"] = temporal_address
    if not _state["started_at"]:
        _state["started_at"] = now
    _state["last_heartbeat"] = now


def mark_heartbeat() -> None:
    _state["last_heartbeat"] = time.time()


def mark_stopped() -> None:
    _state["polling"] = False


def health_snapshot() -> dict:
    now = time.time()
    polling = _state["polling"]
    fresh = (now - _state["last_heartbeat"]) < HEARTBEAT_STALE_AFTER_SECONDS
    healthy = polling and fresh
    return {
        "status": "ok" if healthy else "error",
        "service": "temporal-worker",
        "polling": polling,
        "task_queue": _state["task_queue"],
        "uptime_seconds": int(now - _state["started_at"]) if _state["started_at"] else 0,
    }


class _Handler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        if self.path != "/health":
            self.send_response(404)
            self.end_headers()
            return
        snapshot = health_snapshot()
        body = json.dumps(snapshot).encode()
        self.send_response(200 if snapshot["status"] == "ok" else 503)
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
    resolved = port or int(os.getenv("WORKER_HEALTH_PORT", "8080"))
    _server = HTTPServer(("0.0.0.0", resolved), _Handler)
    thread = threading.Thread(target=_server.serve_forever, daemon=True)
    thread.start()
    logger.info("Worker health sidecar listening on :%d/health", resolved)
    return resolved
