# @devorbyx/api — FastAPI Backend & Agent Service

FastAPI backend service responsible for Project Brain (RAG), tool execution loops, secret validation, and core API endpoints.

## Tech Stack

- **Framework**: FastAPI (Python 3.12+)
- **Package Manager**: `uv`
- **Server**: Uvicorn
- **Default Port**: `8000`

## Structure

- `app/main.py`: Application entry point and `/health` probe endpoints.
- `app/core/`: Configuration settings and secrets management (Vault-first with local fallback).
- `app/routers/`: API endpoints and routing logic.
- `app/schemas/`: Pydantic data schemas.
- `app/services/`: Background processing and RAG/Agent services.
- `tests/`: Pytest test suite.

## Local Setup

```bash
# 1. Sync dependencies with uv
uv sync

# 2. Copy environment template
cp .env.example .env.local

# 3. Run development server
uv run uvicorn app.main:app --reload --port 8000

# 4. Run tests
uv run pytest
```
