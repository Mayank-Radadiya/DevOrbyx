# Persistent Chat History & Sessions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Persist repo chat conversations server-side with a session sidebar, session URLs (`chat/[sessionId]`), auto-titling, and cross-reload history. All chats forced through sessions.

**Architecture:** Two new tables (`chat_sessions`, `chat_messages`). Session CRUD API under existing chat API. Existing POST `/chat` requires `sessionId`: persists last user message before streaming, assistant message in `streamText.onFinish` (AI SDK v4). UI: layout-level sidebar (client-fetch), `[sessionId]` page hydrates `useChat({ initialMessages })`, `/chat` becomes welcome page with New Chat button. Delete via dropdown menu.

**Tech Stack:** Drizzle ORM + drizzle-zod, Next.js App Router, Vercel AI SDK v4 (`ai@^4.1.0`), shadcn/ui (`dropdown-menu`), bun:test spies.

**Spec:** Task 113 brief (persistent chat history & sessions).

## Global Constraints

- **Paths follow ACTUAL monorepo convention** (brief's `[orgSlug]`/`[repoSlug]` are wrong): web root `apps/web/src/app`; dashboard routes `dashboard/[slug]/repos/[repoId]/chat/...`; API `api/orgs/[orgId]/repos/[repoId]/chat/...`.
- Sessions are private per `(repo_id, user_id)` — every query filters both. Cross-user access → 404.
- Cascade deletes (`repo_id → repos`, `user_id → users`, `session_id → chat_messages`) — privacy purge compatible.
- RAG context stays fresh-per-request (already true in Task 112 route — do NOT cache/store).
- Audit trail in POST `/chat` untouched.
- AI SDK v4 semantics: `streamText.onFinish` receives `{ text }`; `useChat` accepts `initialMessages` + `body`.
- Before writing route code, skim `node_modules/next/dist/docs` re: dynamic `params` (Promise vs plain) — mirror existing route patterns.
- Workflow: TDD, conventional commits, run tests + lint + typecheck, push branch at end.

---

### Task 1: DB schema + migration

**Files:**

- Modify: `packages/db/src/schema.ts` (add tables near other feature tables; zod schemas + relations + types in bottom sections following file conventions)
- Create: `packages/db/src/migrations/0042_chat_history.sql` (via generator)

- [ ] **Step 1: Add schema tables**

Follow exact file conventions (uuid pk `gen_random_uuid()`, timestamps `withTimezone mode:"date"` defaultNow notNull, array-style indexes):

```ts
export const chatMessageRoleEnum = pgEnum("chat_message_role", ["user", "assistant", "system"]);

export const chatSessions = pgTable(
  "chat_sessions",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 255 }).notNull().default("New Conversation"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [index("chat_sessions_user_repo_idx").on(t.userId, t.repoId, t.updatedAt)]
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    role: chatMessageRoleEnum("role").notNull(),
    content: text("content").notNull(),
    contextUsed: jsonb("context_used").$type<string[]>(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [index("chat_messages_session_idx").on(t.sessionId, t.createdAt)]
);

export const chatSessionsRelations = relations(chatSessions, ({ one, many }) => ({
  repo: one(repos, { fields: [chatSessions.repoId], references: [repos.id] }),
  user: one(users, { fields: [chatSessions.userId], references: [users.id] }),
  messages: many(chatMessages),
}));

export const chatMessagesRelations = relations(chatMessages, ({ one }) => ({
  session: one(chatSessions, { fields: [chatMessages.sessionId], references: [chatSessions.id] }),
}));
```

Bottom sections: `insertChatSessionSchema`/`selectChatSessionSchema`/`insertChatMessageSchema`/`selectChatMessageSchema` via drizzle-zod + `InferSelectModel` types (`ChatSession`, `NewChatSession`, `ChatMessage`, `NewChatMessage`).

- [ ] **Step 2: Generate migration**

Run: `cd packages/db && bun run db:generate`
Expected: new `0042_*.sql` with both CREATE TABLE + enum + indexes; journal updated.

- [ ] **Step 3: Verify + commit**

Run: `cd packages/db && bun run typecheck && bun run lint && bun test`
Attempt `bun run db:migrate` — if no DATABASE_URL locally, note blocker (CI applies).
Commit: `feat(db): add chat_sessions and chat_messages tables`

---

### Task 2: Session CRUD API

**Files:**

- Create: `apps/web/src/app/api/orgs/[orgId]/repos/[repoId]/chat/sessions/route.ts` (GET, POST)
- Create: `apps/web/src/app/api/orgs/[orgId]/repos/[repoId]/chat/sessions/[sessionId]/route.ts` (GET, DELETE)
- Test: `apps/web/tests/chat-sessions-api.test.ts`

**Interfaces:**

- Consumes: `withRole` from `@/lib/api-middlewares` (ctx `{ user, session, orgId, userRole, params }`), `db` from `@/db`, tables/types from `@devorbyx/db`, param-resolution pattern from existing chat route (`resolveTargetRepoId`, `isValidUuid`).
- Produces: `GET sessions → { sessions: ChatSession[] }` (orderBy updatedAt desc); `POST → 201 { session }`; `GET [sessionId] → { session, messages: ChatMessage[] }` (messages asc); `DELETE → { success: true }`. All non-owned/nonexistent → 404 JSON `{ error }`.

Shared guard (inline in each handler, mirroring no-go-zones DELETE pattern): validate UUIDs → single select innerJoin repos `eq(repos.orgId, orgId)` + `eq(repos.isActive, true)` → 404 if missing. Every sessions query additionally `eq(chatSessions.userId, user.id)`.

- [ ] **Step 1: Write failing tests** (`chat-sessions-api.test.ts`) — spy patterns copied from `tests/chat-api.test.ts`: `spyOn(authApi, "getSession")`, `spyOn(db, "select"/"insert"/"delete")` chainable mocks, handlers invoked directly `route.GET(req, { params: Promise.resolve({...}) })`.

Cases:

1. GET list returns sessions filtered by userId+repoId (assert `.where` received eq on both)
2. GET list repo-not-in-org → 404
3. POST inserts `{ repoId, userId: user.id }` → 201 `{ session }`
4. GET one returns `{ session, messages }` ordered asc
5. **Ownership:** User B GETs User A's session (where-filter yields []) → 404
6. DELETE owned → calls delete → `{ success: true }`
7. DELETE not-owned → 404, delete not called

- [ ] **Step 2: Run tests → FAIL** — `cd apps/web && bun test tests/chat-sessions-api.test.ts`

- [ ] **Step 3: Implement both route files** (guard + queries above; `logAuditAction` on DELETE mirroring no-go-zones).

- [ ] **Step 4: Run tests → PASS**; also `bun test tests/chat-api.test.ts` (no regression)

- [ ] **Step 5: Commit** — `feat(api): add chat session CRUD endpoints`

---

### Task 3: Persistence in chat route (sessionId required)

**Files:**

- Modify: `apps/web/src/app/api/orgs/[orgId]/repos/[repoId]/chat/route.ts`
- Modify: `apps/web/src/lib/validations/chat.ts` — add `sessionId: z.string().uuid()` (required) to `chatRequestSchema`
- Test: extend `apps/web/tests/chat-api.test.ts` + create `apps/web/tests/chat-persistence.test.ts`

**Interfaces:**

- Consumes: Task 2 tables/types; Task 112 route flow unchanged up to streamText.
- Produces: persisted messages; title rule — if `session.title === "New Conversation"`, set `generateSessionTitle(lastUserMsg)` = first line trimmed, truncated to 60 chars (`slice(0,57) + "..."`).

Route changes:

1. After zod parse + quota: look up session `eq(id, sessionId), eq(repoId), eq(userId, user.id)` → 404 if missing.
2. Insert user message BEFORE `streamText`: only the LAST user message (client sends full history incl. hydrated messages — persisting all would duplicate).
3. Add `onFinish: async ({ text }) => {...}`: insert assistant message `{ sessionId, role: "assistant", content: text, contextUsed: citedFilepaths }` (citedFilepaths = unique citationLabels already computed); update session `updatedAt: new Date()`; conditional title set. Wrap non-fatally (try/catch log) so audit/stream unaffected.

- [ ] **Step 1: Failing tests**: existing valid payloads gain `sessionId`; new cases — missing sessionId → 400; unknown/foreign sessionId → 404; pre-stream insert called once w/ role user + last-message content; invoke captured `onFinish({ text: "answer" })` → assistant insert values include `contextUsed`, session update called; title generated when previous title default (spy update `.set` arg).
- [ ] **Step 2: FAIL**
- [ ] **Step 3: Implement**
- [ ] **Step 4: PASS** (`bun test`)
- [ ] **Step 5: Commit** — `feat(api): persist chat messages to sessions`

---

### Task 4: UI — sidebar, session page, forced sessions

**Files:**

- Create: `apps/web/src/components/repos/session-sidebar.tsx` (client)
- Create: `apps/web/src/components/repos/new-chat-button.tsx` (client)
- Create: `apps/web/src/app/dashboard/[slug]/repos/[repoId]/chat/layout.tsx` (server)
- Create: `apps/web/src/app/dashboard/[slug]/repos/[repoId]/chat/[sessionId]/page.tsx` (server)
- Modify: `apps/web/src/components/repos/repo-chat-view.tsx` (props + useChat)
- Modify: `apps/web/src/app/dashboard/[slug]/repos/[repoId]/chat/page.tsx` (welcome page, no chat input)
- Test: `apps/web/tests/chat-history-ui.test.ts`

**Interfaces:**

- Consumes: Task 2 endpoints; shadcn `dropdown-menu`, `button`, `scroll-area`; `useRouter`/`usePathname` from `next/navigation`.
- Produces:
  - `SessionSidebar({ orgId, repoId }: { orgId: string; repoId: string })`
  - `NewChatButton({ orgId, repoId }: { orgId: string; repoId: string })` — POST `/api/orgs/${orgId}/repos/${repoId}/chat/sessions` → `router.push(\`./${session.id}\`)`
  - `RepoChatView` props become `{ orgId, repoId, repoFullName, userRole, sessionId, initialMessages }` (sessionId/initialMessages required); `useChat({ api, initialMessages, body: { sessionId } })`.

Layout (server): flex row `<div className="flex h-full">` → `<SessionSidebar orgId repoId />` (hidden below md) → `<div className="flex-1 min-w-0">{children}</div>`.

SessionSidebar behavior: fetch sessions on mount; loading skeleton rows; error → muted retry line; each row = Link `./${id}` (title + relative time via `Intl.RelativeTimeFormat`) + `DropdownMenu` (trigger: ellipsis/more icon) containing Delete item (destructive) → DELETE endpoint → refetch. Active link highlighted via `usePathname`.

`[sessionId]/page.tsx`: replicate existing page's auth chain (getServerSession → sign-in redirect; org by slug notFound; membership redirect; repo notFound) + session ownership select (id+repoId+userId → notFound) + messages asc → map `{ id, role, content, createdAt }` → render RepoChatView with sessionId + initialMessages.

`chat/page.tsx`: keep auth chain; replace RepoChatView with centered welcome card (repoFullName heading, explainer copy, `<NewChatButton/>`).

- [ ] **Step 1: Failing UI tests** (renderToString pattern): NewChatButton renders; SessionSidebar renders loading state; `[sessionId]` page exports exist (smoke); formatRelativeTime-equivalent logic asserted via Intl usage in rendered output where feasible.
- [ ] **Step 2: FAIL**
- [ ] **Step 3: Implement all files**
- [ ] **Step 4: PASS + manual sanity via dev server if available**
- [ ] **Step 5: Commit** — `feat(web): add chat session sidebar and history view`

---

### Task 5: Full verification + push

- [ ] `cd packages/db && bun run typecheck && bun test`
- [ ] `cd apps/web && bun run test && bun run lint && bun run typecheck`
- [ ] Root build/typecheck if configured (turbo)
- [ ] Push current branch: `git push origin HEAD`

## Self-Review

- Spec coverage: tables+migration (T1), session CRUD+ownership (T2), persistence+auto-title+stale-context-fresh (T3), sidebar/new-chat/history/delete-dropdown/forced-sessions (T4) ✓
- Types consistent: `sessionId` prop ↔ request field ↔ column ✓
- Edge cases: cross-user 404, cascade deletes, duplicate-persist avoided (last-msg-only), onFinish failure non-fatal ✓
