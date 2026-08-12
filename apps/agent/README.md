# @devorbit/agent — FastAPI worker

Agent execution + Project Brain. Python is managed with **uv** (high-speed
equivalent of Bun on the JS side).

```bash
cd apps/agent
uv sync          # creates .venv, installs deps
uv run uvicorn app.main:app --reload --port 8000
```

- `app/main.py` — app entry, `/health`
- `app/routers/` — HTTP endpoints (brain, triage, runs)
- `app/services/` — RAG, redaction, sandbox, LLM client
- `app/schemas/` — Pydantic models

## WIP — placeholder service stubs
Scaffolding includes runner stubs to keep the repo shape clear. See the
PRD's Architecture section for intended behavior.