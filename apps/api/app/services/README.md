# services

Non-HTTP business logic. Planned, per PRD:

- `rag.py` / `index.py` — Project Brain: chunking, embeddings, pgvector
- `redactor.py` — local secret/PII scan before any prompt egress
- `sandbox.py` — E2B/Modal run execution wrapper
- `litellm_client.py` — model routing + budget-hook integration
