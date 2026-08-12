# orchestration

Home for event-driven workflow logic, kept decoupled from HTTP routes.

- Live feed SSE relay (subscribe Redis → stream to browser)
- Run lifecycle / approval-gate glue
- Whether this eventually wraps **Temporal**, an alternative like **Inngest**,
  or runs natively, the code lives here.

Each workflow gets its own file/namespace so the approval gate (Gate 1) and
outcome gate (Gate 2) stay explicit and testable in isolation.