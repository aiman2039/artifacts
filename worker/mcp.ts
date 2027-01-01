import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { isAccessToken } from "../shared/accounts";
import { LIMITS } from "../shared/api";
import type { CanvasEvent, UndoResponse } from "../shared/api";
import { blockIdSchema, blockSchema, formFieldSchema } from "../shared/blocks";
import type { Block } from "../shared/blocks";
import type { CanvasDoc } from "../shared/doc";
import { lintCanvas } from "../shared/lint";
import type { LintReport } from "../shared/lint";
import type { Op } from "../shared/ops";
import { hashKey, newCanvasId, newCanvasKey, parseConnectCode, randomToken, signShareToken } from "../shared/tokens";
import { CORS_HEADERS, json, withCors } from "./http";
import { BOOTSTRAP_INSTRUCTIONS, CANVAS_INSTRUCTIONS } from "./docs";
import { callRoom } from "./rooms";
import { signingSecret } from "./env";
import type { Env } from "./env";

const BLOCK_HELP = [
  "Block types:",
  "- heading {text, eyebrow?, level?: 1|2|3}",
  "- text {markdown}",
  "- callout {markdown, tone?: info|success|warn|danger, title?}",
  "- code {code, language?, filename?, caption?}",
  "- stats {items: [{label, value, hint?, delta?, trend?: up|down|flat}]}",
  "- table {columns: [{key, label, align?}], rows: [{<key>: value}], caption?}",
  "- chart {kind: bar|line|area|pie, data: [{label, value}], title?, unit?, caption?}",
  "- image {src (https URL or data:image/...), alt?, caption?}",
  "- graph {nodes: [{id, label, description?, kind?: default|input|output|decision|note, status?: idle|active|done|error, choices?: [{id, label}], emit?}], edges: [{from, to, label?, style?: solid|dashed}], title?, layout?: lr|tb, height?}. Rendered as an interactive node graph with automatic layout.",
  "- html {html, title?, height?, autoHeight?}. Rendered in a sandboxed iframe. Inside it, `window.canvas.emit(name, data)` sends an event back to you.",
  "- options {prompt, choices: [{id, label, description?}], description?, multi?, emit?, submitLabel?}. A question with buttons.",
  "- form {fields: [{name, label, type: text|textarea|number|email|select|toggle|slider, options?, placeholder?, required?, default?, min?, max?, step?}], title?, description?, submitLabel?, emit?}",
  "- actions {buttons: [{id, label, style?: primary|default|danger}], prompt?, emit?}",
  "- steps {items: [{label, status?: pending|active|done|error, detail?}], title?}",
  "- progress {value: 0..1, label?, detail?}",
  "- divider {}",
  "",
  "Every block needs a unique `id` (letters, numbers, _ . : -). Reusing an id replaces that block in place, which is how you update the canvas live.",
  "Blocks with `emit` (or `window.canvas.emit`) send events back to you; read them with canvas_wait.",
].join("\n");

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

function ok(value: unknown): ToolResult {
  return { content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }] };
}

function fail(message: string): ToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

function explain(error: string, message?: string): string {
  switch (error) {
    case "forbidden":
      return (
        message ??
        "This credential does not unlock that canvas: the key is wrong, the connect code expired or was revoked, or it only allows reading. Ask the user for a fresh connect code from the canvas page, or reconnect with the canvas key."
      );
    case "private":
      return "No credential reached the canvas. Point your MCP client at the canvas-scoped url (/mcp/<canvasId>?agent=<code> or ?key=<key>); call canvas_connect on the /mcp server with a connect code to get one.";
    case "not_found":
      return "No canvas with that id — it may have been deleted. Call canvas_create on the /mcp server to make a new one, or ask the user for a fresh connect code.";
    case "rate_limited":
      return message ?? "Rate limited. Wait a minute and try again.";
    case "too_large":
      return message ?? "That is too much content for one canvas. Remove or split blocks, then write again.";
    case "not_configured":
      return message ?? "This deployment cannot do that yet — the operator needs to set SIGNING_SECRET.";
    default:
      return message ?? `The canvas refused the request (${error}). Call canvas_read to see the canvas as it is now before retrying.`;
  }
}

function bearer(request: Request): string | null {
  const auth = request.headers.get("authorization") ?? "";
  return auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : null;
}

export async function handleMcp(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });

  const segments = url.pathname.split("/").filter(Boolean); // mcp | mcp/:canvasId
  const canvasId = segments[1] ?? null;
  const token = bearer(request);
  const keyParam = url.searchParams.get("key");
  const agentParam = url.searchParams.get("agent") ?? (token?.startsWith("cp.") ? token : null);
  const userParam = url.searchParams.get("user") ?? (token && isAccessToken(token) ? token : null);
  const key =
    keyParam ?? (token && !token.startsWith("cp.") && !token.startsWith("s1.") && !isAccessToken(token) ? token : null);
  const cred: CanvasCred | null = agentParam
    ? { agent: agentParam }
    : userParam
      ? { user: userParam }
      : key
        ? { key }
        : null;

  if (canvasId && (!canvasId.startsWith("c_") || !cred)) {
    return withCors(
      json(
        {
          error: "bad_request",
          message: "Use /mcp/<canvasId>?agent=<connect code> or /mcp/<canvasId>?key=<key>. With no canvas id, use /mcp for canvas_create, canvas_connect and canvas_help.",
        },
        400,
      ),
    );
  }

  const server =
    canvasId && cred
      ? canvasServer(env, canvasId, cred, url.origin, signingSecret(env, url))
      : bootstrapServer(env, url.origin);
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await server.connect(transport);
  const response = await transport.handleRequest(request);
  return withCors(response);
}

type CanvasCred = { key?: string; agent?: string; user?: string; secret?: string };

/** No key yet: this server can make a new canvas, or swap a connect code for a canvas-scoped URL. */
function bootstrapServer(env: Env, origin: string): McpServer {
  const server = new McpServer({ name: "canvas", version: "0.1.0" }, { instructions: BOOTSTRAP_INSTRUCTIONS });

  server.registerTool(
    "canvas_create",
    {
      title: "Create a canvas",
      description:
        "Create a new private canvas and get its links. The returned mcpUrl is canvas-scoped: reconnect to that URL to draw on this canvas. Returned links are secrets — they are the only way in.",
      inputSchema: { title: z.string().max(200).optional().describe("Optional title shown at the top of the canvas.") },
      annotations: WRITE,
    },
    async ({ title }) => {
      const id = newCanvasId();
      const key = newCanvasKey();
      const created = await callRoom(env, id, { action: "init", id, keyHash: await hashKey(key), title: title ?? "" });
      if (!created.ok) return fail(explain(created.error, created.message));
      return ok({
        canvasUrl: `${origin}/c/${id}#k=${key}`,
        mcpUrl: `${origin}/mcp/${id}?key=${key}`,
        apiUrl: `${origin}/api/canvases/${id}`,
        key,
        next: `To draw on it, point your MCP client at mcpUrl. From plain HTTP, send the key as "Authorization: Bearer ${key}".`,
      });
    },
  );

  server.registerTool(
    "canvas_connect",
    {
      title: "Connect with a connect code",
      description:
        "Turn a connect code (cp.…) from the canvas page into canvas-scoped links. The code already names its canvas, its scope (edit or read-only) and when it expires. Then point your MCP client at the returned mcpUrl.",
      inputSchema: { code: z.string().min(1).describe("The connect code, starting with cp.") },
      annotations: READ_ONLY,
    },
    async ({ code }) => {
      const parsed = parseConnectCode(code.trim());
      if (!parsed) {
        return fail("That is not a connect code. Connect codes start with cp. and come from the canvas page (Connect an agent). Ask the user for a fresh one.");
      }
      const verified = await callRoom<{ scope: "view" | "edit"; expiresAt: number }>(env, parsed.canvasId, {
        action: "agents.verify",
        code: code.trim(),
      });
      if (!verified.ok) {
        return fail(
          "This connect code is expired, revoked or not valid for that canvas. Ask the user to open the canvas page and create a new one.",
        );
      }
      const { scope, expiresAt } = verified.data;
      return ok({
        canvasId: parsed.canvasId,
        scope,
        expiresAt,
        apiUrl: `${origin}/api/canvases/${parsed.canvasId}`,
        mcpUrl: `${origin}/mcp/${parsed.canvasId}?agent=${encodeURIComponent(code.trim())}`,
        canvasUrl: `${origin}/c/${parsed.canvasId}`,
        next:
          scope === "edit"
            ? "Point your MCP client at mcpUrl to read and draw on this canvas."
            : "This code is read-only: point your MCP client at mcpUrl to read, answer questions and wait for events.",
      });
    },
  );

  server.registerTool(
    "canvas_help",
    {
      title: "How the canvas works",
      description: "Explain the canvas tools and the block types they accept.",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    async () => ok(`${BLOCK_HELP}\n\nCreate a canvas with canvas_create, or join one with canvas_connect and a connect code, then reconnect to the mcpUrl it returns.`),
  );

  return server;
}

function canvasServer(env: Env, canvasId: string, cred: CanvasCred, origin: string, secret: string | null): McpServer {
  const server = new McpServer({ name: "canvas", version: "0.1.0" }, { instructions: CANVAS_INSTRUCTIONS });

  // The room verifies signed share and user tokens itself, so the signing secret rides along.
  const fullCred: CanvasCred = { ...cred, ...(secret ? { secret } : {}) };
  const call = <T>(body: { action: string; [k: string]: unknown }) => callRoom<T>(env, canvasId, { ...body, ...fullCred });

  const getDoc = async (): Promise<{ doc: CanvasDoc } | { error: string; message?: string }> => {
    const res = await call<{ doc: CanvasDoc }>({ action: "get" });
    return res.ok ? { doc: res.data.doc } : { error: res.error, message: res.message };
  };

  const apply = async (ops: Op[]): Promise<ToolResult> => {
    const res = await call<{ version: number; blocks: number; lint?: LintReport }>({ action: "ops", ops });
    if (!res.ok) return fail(explain(res.error, res.message));
    return ok({ ok: true, blocks: res.data.blocks, version: res.data.version, ...(res.data.lint ? { lint: res.data.lint } : {}) });
  };

  const waitFor = async (after: number, timeoutMs: number) => {
    const capped = Math.max(0, Math.min(Math.floor(timeoutMs) || 0, LIMITS.maxWaitMs));
    const res = await call<{ events: CanvasEvent[]; cursor: number }>({ action: "events", after, waitMs: capped });
    return res.ok ? res.data : null;
  };

  server.registerTool(
    "canvas_read",
    {
      title: "Read the canvas",
      description: "Read what is on the canvas right now: title, status, and the blocks in order with their ids.",
      inputSchema: {
        full: z.boolean().optional().describe("Return every block's full content instead of a summary."),
      },
      annotations: READ_ONLY,
    },
    async ({ full }) => {
      const state = await getDoc();
      if ("error" in state) return fail(explain(state.error, state.message));
      const { doc } = state;
      const blocks = full
        ? doc.blocks
        : doc.blocks.map((b) => ({
            id: b.id,
            type: b.type,
            summary: summarize(b),
          }));
      return ok({ title: doc.title, status: doc.status, blocks, updatedAt: doc.updatedAt });
    },
  );

  server.registerTool(
    "canvas_show",
    {
      title: "Draw a page",
      description: `Replace the whole canvas with these blocks, in order. Use it to present a result, a chart, a document, or a set of questions.\n\n${BLOCK_HELP}`,
      inputSchema: {
        title: z.string().max(200).optional().describe("Canvas title."),
        blocks: z.array(blockSchema).min(1).max(200).describe("Blocks to draw, in order."),
      },
      annotations: WRITE,
    },
    async ({ title, blocks }) => {
      const ops: Op[] = [];
      if (title) ops.push({ op: "set_title", title });
      ops.push({ op: "set_blocks", blocks });
      return apply(ops);
    },
  );

  server.registerTool(
    "canvas_append",
    {
      title: "Add blocks",
      description: "Add blocks to the canvas without touching what is already there. Pass `after` to insert after a specific block, otherwise they go at the end.",
      inputSchema: {
        blocks: z.array(blockSchema).min(1).max(100),
        after: blockIdSchema.optional().describe("Insert after the block with this id."),
      },
      annotations: WRITE,
    },
    async ({ blocks, after }) => {
      let index: number | undefined;
      if (after) {
        const state = await getDoc();
        if ("error" in state) return fail(explain(state.error, state.message));
        const at = state.doc.blocks.findIndex((b) => b.id === after);
        if (at === -1) return fail(`There is no block with id "${after}". Read the canvas to see the ids.`);
        index = at + 1;
      }
      const ops: Op[] = blocks.map((block, i) => ({
        op: "upsert_block",
        block,
        ...(index === undefined ? {} : { index: index + i }),
      }));
      return apply(ops);
    },
  );

  server.registerTool(
    "canvas_update",
    {
      title: "Update one block",
      description:
        "Replace a single block by id, or insert it when the id is new. This is how you stream progress: keep the same id and send a new version of the block.",
      inputSchema: {
        block: blockSchema.describe("The block, including its id."),
        index: z.number().int().min(0).optional().describe("Where to insert it when the id is new."),
      },
      annotations: WRITE,
    },
    async ({ block, index }) => apply([{ op: "upsert_block", block, ...(index === undefined ? {} : { index }) }]),
  );

  server.registerTool(
    "canvas_remove",
    {
      title: "Remove a block",
      description: "Remove the block with this id.",
      inputSchema: { id: blockIdSchema },
      annotations: { ...WRITE, destructiveHint: true },
    },
    async ({ id }) => apply([{ op: "remove_block", id }]),
  );

  server.registerTool(
    "canvas_clear",
    {
      title: "Clear the canvas",
      description: "Remove every block from the canvas.",
      inputSchema: {},
      annotations: { ...WRITE, destructiveHint: true },
    },
    async () => apply([{ op: "clear" }]),
  );

  server.registerTool(
    "canvas_undo",
    {
      title: "Undo the last change",
      description:
        "Put the canvas back the way it was before the last change — your last write, or an edit by the person. One step at a time: call it again to step further back. Returns {undone, blocks, version} and whether more steps remain.",
      inputSchema: {},
      annotations: { ...WRITE, destructiveHint: true },
    },
    async () => {
      const res = await call<UndoResponse>({ action: "undo" });
      if (!res.ok) return fail(explain(res.error, res.message));
      const { undone, doc, canUndo } = res.data;
      if (!undone) {
        return ok({ undone: false, blocks: doc.blocks.length, note: "Nothing to undo: the canvas is at its oldest kept state." });
      }
      return ok({ undone: true, blocks: doc.blocks.length, version: doc.version, more: canUndo });
    },
  );

  server.registerTool(
    "canvas_lint",
    {
      title: "Check the page against the block rules",
      description:
        "Lint the canvas as it is now, or a draft set of blocks before you draw it. Returns {score, violations: [{rule, blockId?, message, suggestion}]} — advice only, nothing is changed. A clean page has score 100 and no violations.",
      inputSchema: {
        blocks: z
          .array(blockSchema)
          .min(1)
          .max(200)
          .optional()
          .describe("Check this draft instead of what is on the canvas (it must be the full page — page-level rules are skipped)."),
      },
      annotations: READ_ONLY,
    },
    async ({ blocks }) => {
      if (blocks) {
        const report = lintCanvas({ blocks }, { draft: true });
        return ok({ ...report, ...(report.violations.length === 0 ? { note: "Clean — nothing to fix." } : {}) });
      }
      const res = await call<LintReport>({ action: "lint" });
      if (!res.ok) return fail(explain(res.error, res.message));
      const { score, violations } = res.data;
      return ok({ score, violations, ...(violations.length === 0 ? { note: "Clean — nothing to fix." } : {}) });
    },
  );

  server.registerTool(
    "canvas_status",
    {
      title: "Show you are working",
      description:
        "Set the pill at the top of the canvas: `working` while you generate, `idle` when done, `error` if something broke. The message is shown next to it.",
      inputSchema: {
        state: z.enum(["working", "idle", "error"]),
        message: z.string().max(200).optional(),
      },
      annotations: WRITE,
    },
    async ({ state, message }) =>
      apply([{ op: "set_status", status: message === undefined ? { state } : { state, message } }]),
  );

  server.registerTool(
    "canvas_ask",
    {
      title: "Ask the person on the canvas",
      description:
        "Put a question on the canvas and wait for the answer. Send `choices` for a button question, or `fields` for a form. Returns {answered, answer} — if answered is false, call canvas_wait to keep waiting.",
      inputSchema: {
        prompt: z.string().min(1).max(400).describe("The question, or the form title."),
        description: z.string().max(600).optional(),
        choices: z
          .array(z.object({ id: z.string().max(64).optional(), label: z.string().max(120), description: z.string().max(300).optional() }))
          .min(2)
          .max(8)
          .optional(),
        fields: z.array(formFieldSchema).min(1).max(20).optional(),
        multi: z.boolean().optional().describe("For choices: allow more than one answer."),
        submitLabel: z.string().max(40).optional(),
        waitMs: z.number().int().min(0).max(LIMITS.maxWaitMs).optional().describe(`How long to wait for the answer. Default 15000, max ${LIMITS.maxWaitMs}.`),
      },
      annotations: WRITE,
    },
    async ({ prompt, description, choices, fields, multi, submitLabel, waitMs }) => {
      if (!choices && !fields) return fail("Send either `choices` (buttons) or `fields` (a form).");
      if (choices && fields) return fail("Send either `choices` or `fields`, not both.");

      const id = `ask_${randomToken(4).replace(/[^A-Za-z0-9_:-]/g, "").slice(0, 12)}`;
      const emit = "answer";
      const block: Block = choices
        ? {
            id,
            type: "options",
            prompt,
            ...(description ? { description } : {}),
            ...(multi ? { multi } : {}),
            ...(submitLabel ? { submitLabel } : {}),
            emit,
            choices: choices.map((c, i) => ({
              id: c.id ?? String.fromCharCode(97 + i),
              label: c.label,
              ...(c.description ? { description: c.description } : {}),
            })),
          }
        : {
            id,
            type: "form",
            ...(description ? { description } : {}),
            ...(submitLabel ? { submitLabel } : {}),
            title: prompt,
            emit,
            fields: fields ?? [],
          };

      const drawn = await apply([{ op: "upsert_block", block }]);
      if (drawn.isError) return drawn;

      const timeout = waitMs ?? 15_000;
      if (timeout <= 0) return ok({ blockId: id, answered: false, asked: true });

      const waited = await waitFor(0, timeout);
      if (!waited) return ok({ blockId: id, answered: false, asked: true, note: "Could not watch for the answer. Call canvas_read to see whether the question is still there, then canvas_wait with after: 0." });
      const answer = waited.events.find((e) => e.blockId === id);
      return ok(
        answer
          ? { blockId: id, answered: true, answer: answer.data, cursor: waited.cursor }
          : {
              blockId: id,
              answered: false,
              asked: true,
              cursor: waited.cursor,
              note: "Nobody answered yet. Call canvas_wait { after: cursor } to keep waiting — do not draw the question again.",
            },
      );
    },
  );

  server.registerTool(
    "canvas_wait",
    {
      title: "Wait for the person",
      description:
        `Wait until the person on the canvas does something (clicks a choice, submits a form, presses a button, or a block calls window.canvas.emit). Returns the events plus a cursor for the next call. Blocks for at most ${LIMITS.maxWaitMs / 1000}s — call it again with the cursor to keep listening.`,
      inputSchema: {
        after: z.number().int().min(0).optional().describe("Cursor from a previous call. Only newer events are returned."),
        timeoutMs: z.number().int().min(0).max(LIMITS.maxWaitMs).optional().describe(`Default ${LIMITS.defaultWaitMs}.`),
      },
      annotations: READ_ONLY,
    },
    async ({ after, timeoutMs }) => {
      const waited = await waitFor(after ?? 0, timeoutMs ?? LIMITS.defaultWaitMs);
      if (!waited) {
        return fail(
          "The canvas did not answer the wait. It may still be reachable: call canvas_read to check, then canvas_wait again with the same after value.",
        );
      }
      return ok({
        events: waited.events.map((e) => ({ seq: e.seq, name: e.name, blockId: e.blockId, data: e.data, ts: e.ts })),
        cursor: waited.cursor,
      });
    },
  );

  server.registerTool(
    "canvas_share",
    {
      title: "Share the canvas",
      description:
        "Create a public link that can watch the canvas and answer its questions, but cannot edit it. Pass revoke: true to kill every share link.",
      inputSchema: { revoke: z.boolean().optional() },
      annotations: WRITE,
    },
    async ({ revoke }) => {
      if (revoke) {
        const res = await call<Record<string, never>>({ action: "unshare" });
        return res.ok ? ok({ ok: true, revoked: true }) : fail(explain(res.error, res.message));
      }
      if (!secret) return fail("This deployment has no SIGNING_SECRET set, so it cannot sign share links. Drawing still works; ask the operator to run `cf secret put SIGNING_SECRET`.");
      const res = await call<{ nonce: string }>({ action: "share" });
      if (!res.ok) return fail(explain(res.error, res.message));
      const token = await signShareToken(secret, canvasId, res.data.nonce);
      const path = `/s/${token}`;
      return ok({ url: `${origin}${path}`, path, token, note: "Anyone with this link can watch and answer questions, not edit." });
    },
  );

  return server;
}

function summarize(block: Block): string {
  switch (block.type) {
    case "heading":
      return block.text;
    case "text":
    case "callout":
      return block.markdown.replace(/\s+/g, " ").slice(0, 120);
    case "code":
      return `${block.language ?? "text"}: ${block.code.split("\n")[0]?.slice(0, 80) ?? ""}`;
    case "stats":
      return block.items.map((i) => `${i.label}=${i.value}`).join(", ");
    case "table":
      return `${block.rows.length} rows × ${block.columns.length} columns`;
    case "chart":
      return `${block.kind} chart, ${block.data.length} points`;
    case "image":
      return block.alt ?? block.caption ?? "image";
    case "graph":
      return `${block.nodes.length} nodes, ${block.edges.length} edges`;
    case "html":
      return `${block.html.length} bytes of HTML`;
    case "options":
      return `${block.prompt} (${block.choices.length} choices)`;
    case "form":
      return `${block.title ?? "form"}: ${block.fields.map((f) => f.name).join(", ")}`;
    case "actions":
      return block.buttons.map((b) => b.label).join(" | ");
    case "steps":
      return block.items.map((i) => `${i.label} (${i.status ?? "pending"})`).join(", ");
    case "progress":
      return `${Math.round(block.value * 100)}% ${block.label ?? ""}`.trim();
    case "divider":
      return "—";
  }
}
