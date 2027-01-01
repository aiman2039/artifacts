import { LIMITS } from "../shared/api";
import { MAX_BLOCKS, MAX_DOC_BYTES } from "../shared/ops";
import { CANVAS_SKILL } from "../shared/skill";

/**
 * What an agent reads before it knows anything about us: `/llms.txt` at the
 * root, plus the short instructions MCP clients show next to the tool list.
 * Everything here is written for the model that will call the tools, so it
 * names the next step, not just the feature.
 */

const TOOLS = [
  ["canvas_create", "make a new canvas (bootstrap server /mcp only)"],
  ["canvas_connect", "trade a connect code for a canvas-scoped MCP url (bootstrap server /mcp only)"],
  ["canvas_help", "the block vocabulary and how the tools fit together"],
  ["canvas_read", "what is on the canvas right now: title, status, blocks with ids"],
  ["canvas_show", "replace the whole page with a set of blocks"],
  ["canvas_append", "add blocks at the end, or after a given block id"],
  ["canvas_update", "upsert one block by id — the live-patch path"],
  ["canvas_remove", "remove one block by id"],
  ["canvas_clear", "remove every block"],
  ["canvas_status", "the working / idle / error pill at the top"],
  ["canvas_ask", "put a question on the canvas and wait for the answer"],
  ["canvas_wait", "wait for the next click, form or emitted event"],
  ["canvas_undo", "undo your last write"],
  ["canvas_share", "create (or revoke) a read-and-answer share link"],
  ["canvas_lint", "check the page against the block rules"],
];

const BLOCKS = [
  "heading", "text", "callout", "code", "stats", "table", "chart", "image",
  "graph", "html", "options", "form", "actions", "steps", "progress", "divider",
];

export const BOOTSTRAP_INSTRUCTIONS =
  "Canvas is a private page you draw on with blocks, and the person answers back. " +
  "With no canvas yet: call canvas_create, then reconnect your MCP client to the mcpUrl it returns. " +
  "If the user has a connect code from a canvas page, call canvas_connect with it and reconnect to the mcpUrl you get back. " +
  "Call canvas_help for the block vocabulary and the rules that keep a canvas readable.";

export const CANVAS_INSTRUCTIONS =
  "You are connected to one canvas. Draw with canvas_show / canvas_append / canvas_update (stable block ids let you revise in place), " +
  "put canvas_status working before a multi-step pass and idle when done, ask with canvas_ask only for decisions that are the user's, " +
  "and call canvas_read before you claim done. Call canvas_help for the block vocabulary and the rules.";

export function llmsTxt(origin: string): string {
  return [
    "# Canvas",
    "",
    "> A private, shareable canvas an agent draws on. The agent writes blocks — text, charts, tables, code, a flowchart, a question — over MCP or REST; the person sees them live in the browser and answers back with clicks, forms and events. A link holds the key, and the deployment owner connects once by email so agents need no secret in their config.",
    "",
    "A canvas is one page of blocks with stable ids. Reusing an id replaces that block in place, so an agent can stream progress and revise its answer without redrawing the page. Interactive blocks and `window.canvas.emit` send events back to the agent, which waits for them with a long-poll.",
    "",
    "## MCP",
    "",
    `- [Universal MCP endpoint](${origin}/mcp): add once. Tools: canvas_create, canvas_connect, canvas_help.`,
    `- [Canvas-scoped MCP](${origin}/mcp/<canvasId>?agent=<code>): \`canvas_connect\` returns this url. A connect code is scoped (edit or read-only) and expires; a canvas key gives permanent full access.`,
    `- [CLI](${origin}/llms-full.txt): \`npx -y artifacts connect --host ${origin}\` once (emails a code, saves the key in ~/.artifacts), then \`npx -y artifacts mcp --canvas <canvasId>\` for any agent.`,
    "",
    "## Accounts",
    "",
    `- \`POST ${origin}/api/auth/connect { email }\` emails a six-digit code (in local development, without a mail key, the response returns it as \`devCode\`).`,
    `- \`POST ${origin}/api/auth/verify { email, code }\` registers the email and returns the refresh \`key\` (saved in ~/.artifacts/credentials.json by the CLI).`,
    `- \`POST ${origin}/api/auth/token\` with \`Authorization: Bearer <key>\` returns a short-lived access token (\`at1.…\`, one hour).`,
    "- Send that access token as `Authorization: Bearer <token>` (or `?user=<token>`) on the REST API and `/mcp/<canvasId>`: it works like the canvas key on every canvas of this deployment.",
    "- The first email to connect owns the deployment; a different email is refused.",
    "",
    "## API",
    "",
    `- Base: \`${origin}/api/canvases/<canvasId>\`. Credential: \`Authorization: Bearer <key, connect code or access token>\`, or \`?key=\` / \`?agent=\` / \`?user=\`.`,
    "- `POST /api/canvases` creates one (rate limited per IP; an access token skips the limit). `GET` reads, `PUT` writes the page, `POST /ops` applies ops, `DELETE` deletes.",
    "- `GET /events?after=N&wait=MS` is the inbox: the person's answers and clicks, long-polled.",
    "- `POST /undo` steps back one change; `GET /lint` checks the page against the block rules.",
    "- `POST /share` makes a read-and-answer link; `DELETE /share` revokes it.",
    "- `GET/POST/DELETE /agents` (canvas key only) list, mint and revoke connect codes.",
    "",
    "## Tools on a canvas-scoped server",
    "",
    ...TOOLS.filter(([name]) => !["canvas_create", "canvas_connect"].includes(name as string)).map(([name, what]) => `- \`${name}\`: ${what}`),
    "",
    "## Blocks",
    "",
    BLOCKS.map((b) => `\`${b}\``).join(", "),
    "",
    "## Optional",
    "",
    `- [Full text](${origin}/llms-full.txt): the agent guide — rules, block vocabulary, workflow, errors.`,
    `- [Skill](${origin}/skill.md): the same guide as a skill file to drop into an agent.`,
    "",
    "## Limits",
    "",
    `- ${MAX_BLOCKS} blocks and ${MAX_DOC_BYTES / 1000} KB of content per canvas; ${LIMITS.maxEventBytes} bytes per event.`,
    `- Waits last at most ${LIMITS.maxWaitMs / 1000} s; ${LIMITS.maxEvents} events are kept per canvas.`,
    `- ${LIMITS.createsPerHour} canvases per IP per hour; a canvas untouched for ${Math.round(LIMITS.idleTtlMs / 86_400_000)} days is deleted.`,
    "",
  ].join("\n");
}

export function llmsFullTxt(origin: string): string {
  return [
    CANVAS_SKILL.trim(),
    "",
    "---",
    "",
    "## Endpoints for this deployment",
    "",
    `- Universal MCP: ${origin}/mcp`,
    `- Canvas MCP: ${origin}/mcp/<canvasId>?agent=<code> or ?key=<key> (or Authorization: Bearer <access token>)`,
    `- REST: ${origin}/api/canvases/<canvasId>`,
    `- Connect once: \`npx -y artifacts connect --host ${origin}\`, then \`npx -y artifacts mcp --canvas <canvasId>\``,
    "",
  ].join("\n");
}

export function skillMarkdown(): string {
  return CANVAS_SKILL;
}
