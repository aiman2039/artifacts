# Canvas

A private, shareable canvas that an agent draws on — and talks to you through.
An Artifacts-like surface you host yourself on Cloudflare, free to use over a
REST API and MCP.

- **Agent → canvas.** The agent sends blocks (text, charts, tables, code, a
  flowchart, sandboxed HTML) over MCP or REST; they appear live in the browser.
- **Canvas → agent.** Questions, forms, buttons and graph nodes send events
  back. The agent long-polls for them, so it can ask, wait, and continue.
- **Private by default.** A canvas is unlocked by a key in its link. There are
  no accounts and no database.
- **Agents get connect codes.** Instead of handing out the canvas key, the page
  mints a code that is scoped (draw, or read-and-answer), expires and can be
  revoked at any time. The key never has to leave your browser.
- **Shareable.** A signed link lets someone watch and answer — never edit. It
  can be revoked.

Stack: React 19 + TypeScript + Tailwind on the client, React Flow for `graph`
blocks, and a single Cloudflare Worker with one Durable Object per canvas.

## Local development

```bash
pnpm install
pnpm dev          # http://localhost:5173
```

`.dev.vars` holds a development signing secret. It is public on purpose: the
worker refuses it on any host that is not localhost, so a deployment cannot
silently use it.

```bash
pnpm typecheck    # client + worker
pnpm test         # unit tests (reducer, tokens, graph layout, every block renders)
pnpm build        # worker bundle + client assets
```

## Deploying to Cloudflare

```bash
cf login
cf secret put SIGNING_SECRET      # required: signs share links
pnpm deploy
```

Sharing returns `not_configured` until `SIGNING_SECRET` is set. Everything else
(create, draw, events, MCP) works without it.

What gets created: one Worker (`canvas`), one Durable Object class `CanvasRoom`
(one instance per canvas, SQLite storage), one `RateLimiter` class, and the
static assets. Both Durable Object classes run on the Workers free plan.

## Using it

Create a canvas from the home page, or with the API:

```bash
curl -X POST https://YOUR_HOST/api/canvases -H 'content-type: application/json' -d '{"title":"Auth flow"}'
```

The response gives you four URLs:

```json
{
  "id": "c_…",
  "key": "k_…",
  "canvasUrl": "https://YOUR_HOST/c/c_…#k=k_…",
  "apiUrl": "https://YOUR_HOST/api/canvases/c_…",
  "mcpUrl": "https://YOUR_HOST/mcp/c_…?key=k_…"
}
```

`canvasUrl` is the private page — the fragment after `#` is the key, and it is
stored in `localStorage` so the page can be reopened. `mcpUrl` is scoped to that
one canvas and carries the key, so treat it like a password.

### Connecting an agent

Open the canvas and press **Connect an agent**. The page mints a *connect code*
(`cp.<canvasId>.<secret>`):

- **Scope** — *can draw* (same as the key for reading and writing this canvas) or
  *read & answer* (watch, answer questions, wait for events; writes are refused).
- **Expiry** — 1, 4 or 24 hours. Expired codes stop working on their own.
- **Revocable** — the panel lists live codes and can revoke one or all of them.

Only the holder of the canvas key can mint, list or revoke codes; a connect code
cannot make more codes. The room stores a SHA-256 of each code, never the code
itself, so a code is shown once when it is minted.

A connect code works wherever the key does: as
`/mcp/<canvasId>?agent=<code>` for MCP, as `Authorization: Bearer <code>` or
`?agent=<code>` for REST, and on the WebSocket.

### MCP

```bash
claude mcp add --transport http canvas "https://YOUR_HOST/mcp/c_…?agent=cp.…"
```

Or in a JSON config (Claude Desktop, Cursor, …):

```json
{ "mcpServers": { "canvas": { "type": "http", "url": "https://YOUR_HOST/mcp/c_…?agent=cp.…" } } }
```

Tools on a canvas-scoped server:

| Tool | What it does |
| --- | --- |
| `canvas_read` | Read the document (title, blocks, status) |
| `canvas_show` | Replace the whole page with a set of blocks |
| `canvas_append` | Add blocks at the end (or at an index) |
| `canvas_update` | Upsert one block by id — the live-patch path |
| `canvas_remove` | Remove a block by id |
| `canvas_clear` | Empty the canvas |
| `canvas_undo` | Step back to before the last change (one step per call, up to 20 kept) |
| `canvas_lint` | Check the page (or a draft of blocks) against the block rules |
| `canvas_status` | Show or clear the “working” pill |
| `canvas_ask` | Put a question on the canvas and wait for the answer |
| `canvas_wait` | Wait for the next event (click, form, emitted event) |
| `canvas_share` | Create a read-and-answer link |

`/mcp` (no canvas id) is a bootstrap server with `canvas_create`,
`canvas_connect` and `canvas_help` — an agent that has no canvas yet can make
one, or trade a connect code for the canvas-scoped URL.

### Writing for agents

- **`/llms.txt`** — the compact map: endpoints, tools, blocks, limits.
  **`/llms-full.txt`** — the full guide. **`/skill.md`** — the same guide as a
  skill file to drop into an agent (`skills/canvas/SKILL.md`).
- **Errors say what to do next.** Every refusal names the next step (`forbidden`
  → ask for a fresh connect code; `too_large` → split the page; …).
- **Writes return `lint` when the page breaks a block rule** — advice for the
  model, never a block and never shown to the reader:
  `{ score: 0–100, violations: [{ rule, blockId?, message, suggestion }] }`.
  `canvas_lint` runs the same rules on demand, or on a draft before drawing.
  Rules cover walls of text, markdown that should be a real block, filler
  openers, unlabeled code, ragged tables, unreadable charts, dangling graph
  edges, several questions at once and oversized HTML.

### REST

Authenticate with `?key=k_…` / `?agent=cp.…`, `?share=s1.…`,
`authorization: Bearer …`, or `x-canvas-key: …`. A connect code works like the key
for everything its scope allows.

| Method | Path | Notes |
| --- | --- | --- |
| `POST` | `/api/canvases` | Create. Rate limited per IP (`LIMITS.createsPerHour`). |
| `GET` | `/api/canvases/:id` | `{ doc, role, canUndo }`; `role` is `edit` or `view`. |
| `PUT` | `/api/canvases/:id` | `{ title?, blocks? }` — write the whole page. |
| `DELETE` | `/api/canvases/:id` | Delete the canvas. Needs the key. |
| `POST` | `/api/canvases/:id/ops` | `{ ops: [...] }` — the general write path. Needs edit. |
| `POST` | `/api/canvases/:id/undo` | Step back one change. Returns `{ undone, doc, canUndo }`. |
| `GET` | `/api/canvases/:id/lint` | `{ score, violations }` for the current page. |
| `GET` | `/api/canvases/:id/agents` | List live connect codes (no secrets). Canvas key only. |
| `POST` | `/api/canvases/:id/agents` | Mint a code: `{ scope?, ttlMs?, label? }`. Code is returned once. |
| `DELETE` | `/api/canvases/:id/agents` | Revoke all codes, or one with `?agent=<id>`. |
| `GET` | `/api/canvases/:id/events?after=N&wait=MS` | The inbox. `wait` long-polls (max 25 s). |
| `POST` | `/api/canvases/:id/share` | Create (or return) the share token. |
| `DELETE` | `/api/canvases/:id/share` | Revoke it. |
| `GET` | `/api/canvases/:id/ws` | WebSocket: `sync`, `ops`, `doc`, `event`. |

Writes (`/ops`, `PUT`) return `{ version, blocks, canUndo }` plus `lint` when the
page has lint violations.

Ops are validated with zod on the server and applied by the same pure reducer
(`shared/doc.ts`) in the Durable Object and in every browser, so what the agent
wrote and what people see cannot drift apart:

```json
{ "op": "upsert_block", "block": { "id": "intro", "type": "heading", "text": "Hello" } }
{ "op": "upsert_block", "block": { "id": "q1", "type": "options", "prompt": "Which?", "choices": [{ "id": "a", "label": "A" }, { "id": "b", "label": "B" }] } }
{ "op": "remove_block", "id": "intro" }
{ "op": "set_title", "title": "Renamed" }
{ "op": "set_status", "status": { "state": "working", "message": "thinking" } }
{ "op": "set_blocks", "blocks": [] }
{ "op": "clear" }
```

### Blocks

`heading`, `text`, `callout`, `code`, `stats`, `table`, `chart` (bar/line/area/pie),
`image`, `graph`, `html`, `options`, `form`, `actions`, `steps`, `progress`,
`divider`.

Interactive blocks (`options`, `form`, `actions`, `graph`, `html`) carry an
`emit` name. When someone clicks, the canvas sends
`{ name, blockId, data }` to the room, which appends it to the inbox and wakes
any waiter. The full schema is in `shared/blocks.ts`.

**`graph`** is a node/edge diagram laid out automatically (`layout: "lr" | "tb"`).
Nodes can carry status dots and `choices`, so a flowchart can be a decision
prompt.

**`html`** is the escape hatch: arbitrary HTML in an iframe with an opaque
origin (`sandbox` without `allow-same-origin`), so it cannot read cookies or
storage. A small injected bridge gives it `window.canvas.emit(name, data)` and
automatic height reporting (`shared/bridge.ts`). Agent HTML is the one place we
render markup we did not write; the iframe is the boundary.

**Blank is a button.** Every clickable block locks after one answer, and the
answer only counts while the block's content is unchanged — if the agent
rewrites the question, the person can answer again. Historical answers are
replayed on reload from the inbox (`fp` on each event).

## Design notes

- **No accounts.** A canvas is a capability URL. The key is shown once at
  creation; the room stores only its SHA-256. Share tokens are
  `s1.<canvasId>.<nonce>.<hmac>` — signed, not stored, so revoking is a single
  flag flip (`share = null`).
- **One writer.** Each canvas is one Durable Object. Ops arrive in order, get
  validated, applied, bumped in version, and broadcast. Every batch that changes
  the document snapshots the previous state first (the undo stack keeps the last
  20 steps or 1.5 MB, whichever is smaller). Hibernatable WebSockets mean an idle
  open tab costs nothing.
- **Connect codes are capability tokens too.** `cp.<canvasId>.<secret>`; the
  canvas id in the code is how the worker finds the room without a lookup table.
  The room stores only the hash, checks scope and expiry on every call, and the
  key holder can revoke at any time. An edit-scope code can do everything to the
  page, but cannot mint, list or revoke codes or delete the canvas.
- **Free is a constraint, not a promise.** `LIMITS` in `shared/api.ts` caps
  request size, document size, events, payloads, canvases per IP per hour, and
  deletes canvases untouched for 60 days.
- **Shared code is the contract.** `shared/` holds block schemas, ops, the
  reducer, tokens and the iframe bridge — imported by both the worker and the
  browser.

## Known gaps

- Revoking a share link does not close share WebSockets that are already open,
  and revoking a connect code does not interrupt a request already in flight.
- There is no server-side test suite for the worker (the API, WebSocket, MCP,
  connect-code, undo and lint paths were exercised by hand); `pnpm test` covers
  the shared reducer, tokens, lint rules, docs, graph layout and a render pass
  over every block type. The UI was driven once end to end in headless Chromium
  (connect code → live draw → undo → share → answer → revoke, zero console
  errors), but that script is not in the repo yet.
- `graph` layout is a simple layered layout, not a full engine — dense graphs
  with many crossing edges will look busy.
- The client bundle is ~640 kB (210 kB gzip), mostly React Flow and the
  markdown/sanitiser stack; it is not code-split.
