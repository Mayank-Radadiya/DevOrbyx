# @devorbyx/contracts

Types and API specs shared across the **TypeScript** services (web + api).

- `src/index.ts` — shared TS shapes (event logs, run snapshots, work plans)
- `openapi/agent-service.openapi.yaml` — the HTTP/OpenAPI contract between **api (Bun)** and **agent (FastAPI)**

**Scope & independence:** this package exists for the TS side only. The Python
agent does **not** depend on it — it mirrors its own Pydantic schemas in
`apps/agent/app/schemas`, and its wire interface is pinned by the OpenAPI spec
above. Do not add Python concerns here.

**Layering:** web never talks to the DB and owns no backend logic — it calls
`api` (Bun), which is the sole in-app backend and the only owner of the
database. Only `api` depends on this package's data shapes plus the OpenAPI
contract when calling the agent.
