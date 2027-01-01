import { LIMITS } from "../shared/api";
import type { AgentInfo, AppendOpsResponse, CanvasEvent, ConnectAgentResponse, CreateCanvasResponse, Role, ShareResponse, UndoResponse } from "../shared/api";
import { isValidEmail, normalizeEmail, parseRefreshKey, signAccessToken, userIdForEmail, verifyAccessToken } from "../shared/accounts";
import type { LintReport } from "../shared/lint";
import type { Block } from "../shared/blocks";
import { blocksSchema } from "../shared/blocks";
import type { CanvasDoc } from "../shared/doc";
import { hashKey, newCanvasId, newCanvasKey, signShareToken } from "../shared/tokens";
import { callAccount } from "./accounts";
import { sendConnectCode } from "./email";
import { CORS_HEADERS, clientIp, json, readJson, withCors } from "./http";
import { callRoom, credentialsFrom, roomStub } from "./rooms";
import { isLocalHost, signingSecret } from "./env";
import type { Env } from "./env";

export async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  try {
    return withCors(await route(request, env, url));
  } catch (error) {
    console.error("api error", error);
    return withCors(json({ error: "internal", message: error instanceof Error ? error.message : "Unknown error" }, 500));
  }
}

async function route(request: Request, env: Env, url: URL): Promise<Response> {
  const segments = url.pathname.split("/").filter(Boolean); // api / canvases / :id / :sub
  if (segments[1] === "health" && segments.length === 2) return json({ ok: true });

  if (segments[1] === "auth") {
    if (segments.length === 3) {
      switch (segments[2]) {
        case "connect":
          if (request.method === "POST") return authConnect(request, env, url);
          break;
        case "verify":
          if (request.method === "POST") return authVerify(request, env);
          break;
        case "token":
          if (request.method === "POST") return authToken(request, env, url);
          break;
        case "me":
          if (request.method === "GET") return authMe(request, env, url);
          break;
      }
    }
    return notFound();
  }

  if (segments[1] !== "canvases") return notFound();
  if (segments.length === 2) {
    if (request.method !== "POST") return methodNotAllowed("POST");
    return createCanvas(request, env, url);
  }

  const canvasId = segments[2] as string;
  const sub = segments[3];
  if (!canvasId.startsWith("c_")) return notFound();

  if (segments.length === 3) {
    switch (request.method) {
      case "GET":
        return getCanvas(request, env, url, canvasId);
      case "PUT":
        return putCanvas(request, env, url, canvasId);
      case "DELETE":
        return deleteCanvas(request, env, url, canvasId);
      default:
        return methodNotAllowed("GET, PUT, DELETE");
    }
  }

  if (segments.length === 4) {
    switch (sub) {
      case "ops":
        if (request.method !== "POST") return methodNotAllowed("POST");
        return postOps(request, env, url, canvasId);
      case "undo":
        if (request.method !== "POST") return methodNotAllowed("POST");
        return undoCanvas(request, env, url, canvasId);
      case "lint":
        if (request.method !== "GET") return methodNotAllowed("GET");
        return lintRoom(request, env, url, canvasId);
      case "events":
        if (request.method !== "GET") return methodNotAllowed("GET");
        return getEvents(request, env, url, canvasId);
      case "share":
        if (request.method === "POST") return createShare(request, env, url, canvasId);
        if (request.method === "DELETE") return revokeShare(request, env, url, canvasId);
        return methodNotAllowed("POST, DELETE");
      case "ws":
        if (request.method !== "GET") return methodNotAllowed("GET");
        return webSocket(request, env, url, canvasId);
      case "agents":
        if (request.method === "POST") return createAgent(request, env, url, canvasId);
        if (request.method === "GET") return listAgents(request, env, url, canvasId);
        if (request.method === "DELETE") return revokeAgents(request, env, url, canvasId);
        return methodNotAllowed("GET, POST, DELETE");
      default:
        return notFound();
    }
  }

  return notFound();
}

function notFound(): Response {
  return json(
    {
      error: "not_found",
      message: "No such endpoint. Canvases live at /api/canvases/<canvasId> with /ops, /events, /share, /undo, /lint, /agents and /ws below it, at /mcp for agents, and at /api/auth for the one-time email connect.",
    },
    404,
  );
}

function methodNotAllowed(allow: string): Response {
  return json({ error: "method_not_allowed", message: `Use ${allow} on this endpoint.` }, { status: 405, headers: { allow } });
}

/** Free, anonymous, rate limited, and the only way in. A registered user's access token skips the anonymous limit. */
async function createCanvas(request: Request, env: Env, url: URL): Promise<Response> {
  const cred = credentialsFrom(request, env, url);
  const user = cred.user && cred.secret ? await verifyAccessToken(cred.secret, cred.user) : null;
  if (!user) {
    const limiter = env.LIMITER.get(env.LIMITER.idFromName(clientIp(request)));
    const verdict = await limiter.fetch("https://limiter.internal/check", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: "create", limit: LIMITS.createsPerHour, windowMs: 60 * 60 * 1000 }),
    });
    const allowed = (await verdict.json().catch(() => ({ ok: false }))) as { ok?: boolean };
    if (!allowed.ok) {
      return json(
        { error: "rate_limited", message: `Too many canvases from this address (${LIMITS.createsPerHour} an hour). Try again later, or draw on a canvas that already exists.` },
        { status: 429, headers: { "retry-after": "3600" } },
      );
    }
  }

  const body = await readJson<{ title?: unknown }>(request);
  if (!body.ok) return body.response;
  const title = typeof body.value.title === "string" ? body.value.title.slice(0, 200) : "";

  const id = newCanvasId();
  const key = newCanvasKey();
  const keyHash = await hashKey(key);

  const created = await callRoom(env, id, { action: "init", id, keyHash, title });
  if (!created.ok) return json({ error: created.error, message: created.message }, created.status);

  const origin = url.origin;
  const payload: CreateCanvasResponse = {
    id,
    key,
    canvasUrl: `${origin}/c/${id}#k=${key}`,
    apiUrl: `${origin}/api/canvases/${id}`,
    mcpUrl: `${origin}/mcp/${id}?key=${key}`,
  };
  return json(payload, 201);
}

async function getCanvas(request: Request, env: Env, url: URL, canvasId: string): Promise<Response> {
  const cred = credentialsFrom(request, env, url);
  const result = await callRoom<{ doc: CanvasDoc; role: Role }>(env, canvasId, { action: "get", ...cred });
  if (!result.ok) return json({ error: result.error, message: result.message }, result.status);
  return json(result.data);
}

async function postOps(request: Request, env: Env, url: URL, canvasId: string): Promise<Response> {
  const body = await readJson<{ ops?: unknown }>(request);
  if (!body.ok) return body.response;
  const cred = credentialsFrom(request, env, url);
  const result = await callRoom<AppendOpsResponse>(env, canvasId, {
    action: "ops",
    ...cred,
    ops: body.value.ops,
  });
  if (!result.ok) return json({ error: result.error, message: result.message }, result.status);
  return json(opsReply(result.data));
}

/** Undo the last change: one agent call, or one edit. */
async function undoCanvas(request: Request, env: Env, url: URL, canvasId: string): Promise<Response> {
  const cred = credentialsFrom(request, env, url);
  const result = await callRoom<UndoResponse>(env, canvasId, { action: "undo", ...cred });
  if (!result.ok) return json({ error: result.error, message: result.message }, result.status);
  return json(result.data);
}

/** Convenience: write a whole canvas at once (title + blocks) in one call. */
async function putCanvas(request: Request, env: Env, url: URL, canvasId: string): Promise<Response> {
  const body = await readJson<{ title?: unknown; blocks?: unknown }>(request);
  if (!body.ok) return body.response;
  const cred = credentialsFrom(request, env, url);
  const ops: unknown[] = [];
  if (typeof body.value.title === "string") ops.push({ op: "set_title", title: body.value.title.slice(0, 200) });
  if (body.value.blocks !== undefined) {
    const parsed = blocksSchema.safeParse(body.value.blocks);
    if (!parsed.success) {
      return json(
        {
          error: "bad_request",
          message: `The canvas rejected these blocks; fix them and send again: ${parsed.error.issues.map((i) => `${i.path.join(".") || "blocks"}: ${i.message}`).join("; ")}`,
        },
        400,
      );
    }
    ops.push({ op: "set_blocks", blocks: parsed.data satisfies Block[] });
  }
  if (ops.length === 0) return json({ error: "bad_request", message: "Send a title, blocks, or both." }, 400);

  const result = await callRoom<AppendOpsResponse>(env, canvasId, { action: "ops", ...cred, ops });
  if (!result.ok) return json({ error: result.error, message: result.message }, result.status);
  return json(opsReply(result.data));
}

/** A write reply; lint notes come along when the page broke a block rule. */
function opsReply(data: AppendOpsResponse): AppendOpsResponse {
  return {
    version: data.version,
    blocks: data.blocks,
    canUndo: data.canUndo,
    ...(data.lint ? { lint: data.lint } : {}),
  };
}

async function deleteCanvas(request: Request, env: Env, url: URL, canvasId: string): Promise<Response> {
  const cred = credentialsFrom(request, env, url);
  const result = await callRoom<Record<string, never>>(env, canvasId, { action: "delete", ...cred });
  if (!result.ok) return json({ error: result.error, message: result.message }, result.status);
  return json({ ok: true });
}

async function getEvents(request: Request, env: Env, url: URL, canvasId: string): Promise<Response> {
  const cred = credentialsFrom(request, env, url);
  const after = Number(url.searchParams.get("after") ?? 0);
  const wait = Number(url.searchParams.get("wait") ?? 0);
  const result = await callRoom<{ events: CanvasEvent[]; cursor: number; role: Role }>(env, canvasId, {
    action: "events",
    ...cred,
    after: Number.isFinite(after) ? after : 0,
    waitMs: Number.isFinite(wait) ? wait : 0,
  });
  if (!result.ok) return json({ error: result.error, message: result.message }, result.status);
  return json({ events: result.data.events, cursor: result.data.cursor });
}

async function createShare(request: Request, env: Env, url: URL, canvasId: string): Promise<Response> {
  const secret = signingSecret(env, url);
  if (!secret) {
    return json(
      {
        error: "not_configured",
        message: "This deployment cannot sign share links yet: set SIGNING_SECRET with `cf secret put SIGNING_SECRET` and deploy again. Drawing on the canvas works without it.",
      },
      500,
    );
  }

  const cred = credentialsFrom(request, env, url);
  const result = await callRoom<{ nonce: string }>(env, canvasId, { action: "share", ...cred });
  if (!result.ok) return json({ error: result.error, message: result.message }, result.status);

  const token = await signShareToken(secret, canvasId, result.data.nonce);
  const payload: ShareResponse = { token, url: `${url.origin}/s/${token}` };
  return json(payload);
}

async function revokeShare(request: Request, env: Env, url: URL, canvasId: string): Promise<Response> {
  const cred = credentialsFrom(request, env, url);
  const result = await callRoom<Record<string, never>>(env, canvasId, { action: "unshare", ...cred });
  if (!result.ok) return json({ error: result.error, message: result.message }, result.status);
  return json({ ok: true });
}

/** Mint a connect code: scoped (edit or read-only), expiring, revocable. Needs the canvas key. */
async function createAgent(request: Request, env: Env, url: URL, canvasId: string): Promise<Response> {
  const body = await readJson<{ scope?: unknown; ttlMs?: unknown; label?: unknown }>(request);
  if (!body.ok) return body.response;
  const cred = credentialsFrom(request, env, url);
  const result = await callRoom<{ id: string; code: string; scope: Role; expiresAt: number }>(env, canvasId, {
    action: "agents.create",
    ...cred,
    scope: body.value.scope,
    ttlMs: body.value.ttlMs,
    label: body.value.label,
  });
  if (!result.ok) return json({ error: result.error, message: result.message }, result.status);
  const { id, code, scope, expiresAt } = result.data;
  const response: ConnectAgentResponse = {
    id,
    code,
    scope,
    expiresAt,
    apiUrl: `${url.origin}/api/canvases/${canvasId}`,
    mcpUrl: `${url.origin}/mcp/${canvasId}?agent=${encodeURIComponent(code)}`,
  };
  return json(response);
}

async function listAgents(request: Request, env: Env, url: URL, canvasId: string): Promise<Response> {
  const cred = credentialsFrom(request, env, url);
  const result = await callRoom<{ agents: AgentInfo[] }>(env, canvasId, { action: "agents.list", ...cred });
  if (!result.ok) return json({ error: result.error, message: result.message }, result.status);
  return json({ agents: result.data.agents });
}

/** Check the canvas against the block rules. Advice for agents; never changes anything. */
async function lintRoom(request: Request, env: Env, url: URL, canvasId: string): Promise<Response> {
  const result = await callRoom<LintReport>(env, canvasId, { action: "lint", ...credentialsFrom(request, env, url) });
  if (!result.ok) return json({ error: result.error, message: result.message }, result.status);
  return json({ score: result.data.score, violations: result.data.violations });
}

/** Revoke one connect code (`?agent=<id>`), or every code when no id is given. */
async function revokeAgents(request: Request, env: Env, url: URL, canvasId: string): Promise<Response> {
  const cred = credentialsFrom(request, env, url);
  const result = await callRoom<{ removed: number; agents: number }>(env, canvasId, {
    action: "agents.revoke",
    ...cred,
    id: url.searchParams.get("agent"),
  });
  if (!result.ok) return json({ error: result.error, message: result.message }, result.status);
  return json({ ok: true, removed: result.data.removed, agents: result.data.agents });
}

async function webSocket(request: Request, env: Env, url: URL, canvasId: string): Promise<Response> {
  const cred = credentialsFrom(request, env, url);
  const target = new URL("https://room.internal/ws");
  if (cred.key) target.searchParams.set("key", cred.key);
  if (cred.share) target.searchParams.set("share", cred.share);
  if (cred.agent) target.searchParams.set("agent", cred.agent);
  if (cred.user) target.searchParams.set("user", cred.user);
  if (cred.secret) target.searchParams.set("secret", cred.secret);
  // Pass the upgrade headers straight through; the room answers 101 or an error.
  return roomStub(env, canvasId).fetch(new Request(target, { headers: request.headers }));
}

// --- one-time email connect -------------------------------------------------

const OWNER_MESSAGE =
  "This Artifacts deployment is already registered to a different email. Connect with that email instead.";

/** The deployment belongs to the first email that connects. */
async function ownerConflict(env: Env, userId: string): Promise<Response | null> {
  const owner = await callAccount<{ owner: { userId: string } | null }>(env, "owner", { action: "owner.get" });
  if (owner.ok && owner.data.owner && owner.data.owner.userId !== userId) {
    return json({ error: "forbidden", message: OWNER_MESSAGE }, 403);
  }
  return null;
}

/** POST /api/auth/connect { email } — send a six-digit code. Localhost returns it as devCode. */
async function authConnect(request: Request, env: Env, url: URL): Promise<Response> {
  const body = await readJson<{ email?: unknown }>(request);
  if (!body.ok) return body.response;
  const email = typeof body.value.email === "string" ? normalizeEmail(body.value.email) : "";
  if (!isValidEmail(email)) {
    return json({ error: "bad_request", message: "Send a valid email address: { email }." }, 400);
  }

  const limiter = env.LIMITER.get(env.LIMITER.idFromName(`auth:${clientIp(request)}`));
  const verdict = await limiter.fetch("https://limiter.internal/check", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key: "connect", limit: LIMITS.connectEmailsPerHour, windowMs: 60 * 60 * 1000 }),
  });
  const allowed = (await verdict.json().catch(() => ({ ok: false }))) as { ok?: boolean };
  if (!allowed.ok) {
    return json(
      { error: "rate_limited", message: `Too many connect emails from this address (${LIMITS.connectEmailsPerHour} an hour). Try again later.` },
      { status: 429, headers: { "retry-after": "3600" } },
    );
  }

  const userId = await userIdForEmail(email);
  const conflict = await ownerConflict(env, userId);
  if (conflict) return conflict;

  const created = await callAccount<{ code: string; expiresAt: number }>(env, userId, {
    action: "code.create",
    userId,
    email,
  });
  if (!created.ok) return json({ error: created.error, message: created.message }, created.status);

  const minutes = Math.max(1, Math.round((created.data.expiresAt - Date.now()) / 60_000));
  const sent = await sendConnectCode(env, email, created.data.code, minutes);
  if (!sent && !isLocalHost(url.hostname)) {
    return json(
      {
        error: "not_configured",
        message:
          "This deployment cannot send email yet: set RESEND_API_KEY with `cf secret put RESEND_API_KEY` and deploy again. On localhost the code comes back in the response instead.",
      },
      500,
    );
  }
  return json({
    ok: true,
    email,
    expiresAt: created.data.expiresAt,
    sent,
    ...(sent ? {} : { devCode: created.data.code }),
  });
}

/** POST /api/auth/verify { email, code } — register the email and return the key for the home dir. */
async function authVerify(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ email?: unknown; code?: unknown }>(request);
  if (!body.ok) return body.response;
  const email = typeof body.value.email === "string" ? normalizeEmail(body.value.email) : "";
  const code =
    typeof body.value.code === "string" || typeof body.value.code === "number" ? String(body.value.code).trim() : "";
  if (!isValidEmail(email) || !/^\d{6}$/.test(code)) {
    return json({ error: "bad_request", message: "Send { email, code } with the six-digit code from the email." }, 400);
  }

  const userId = await userIdForEmail(email);
  const conflict = await ownerConflict(env, userId);
  if (conflict) return conflict;

  const verified = await callAccount<{ key: string; userId: string; email: string }>(env, userId, {
    action: "code.verify",
    email,
    code,
  });
  if (!verified.ok) return json({ error: verified.error, message: verified.message }, verified.status);

  const claimed = await callAccount<{ owner: { userId: string; email: string } }>(env, "owner", {
    action: "owner.claim",
    userId,
    email,
  });
  if (!claimed.ok) return json({ error: claimed.error, message: claimed.message }, claimed.status);

  return json({ ok: true, email, userId, key: verified.data.key });
}

/** POST /api/auth/token — exchange the key in the home dir for a short-lived access token. */
async function authToken(request: Request, env: Env, url: URL): Promise<Response> {
  const auth = request.headers.get("authorization") ?? "";
  const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  const parsed = parseRefreshKey(bearer);
  if (!parsed) {
    return json(
      {
        error: "bad_request",
        message:
          "Send your saved key as Authorization: Bearer <key> (~/.artifacts/credentials.json). Run `artifacts connect` to make one.",
      },
      400,
    );
  }

  const verified = await callAccount<{ userId: string; email: string }>(env, parsed.userId, {
    action: "refresh.verify",
    key: bearer,
  });
  if (!verified.ok) return json({ error: verified.error, message: verified.message }, verified.status);

  const secret = signingSecret(env, url);
  if (!secret) {
    return json(
      {
        error: "not_configured",
        message: "This deployment cannot sign access tokens yet: set SIGNING_SECRET with `cf secret put SIGNING_SECRET` and deploy again.",
      },
      500,
    );
  }

  const { token, expiresAt } = await signAccessToken(secret, verified.data.userId);
  return json({ ok: true, token, expiresAt, userId: verified.data.userId, email: verified.data.email });
}

/** GET /api/auth/me — who the access token belongs to. */
async function authMe(request: Request, env: Env, url: URL): Promise<Response> {
  const cred = credentialsFrom(request, env, url);
  const secret = signingSecret(env, url);
  const verified = cred.user && secret ? await verifyAccessToken(secret, cred.user) : null;
  if (!verified) {
    return json(
      { error: "forbidden", message: "Send a valid access token as Authorization: Bearer <token>. Get one from POST /api/auth/token with your key." },
      403,
    );
  }
  const account = await callAccount<{ userId: string; email: string; createdAt: number }>(env, verified.userId, {
    action: "get",
  });
  if (!account.ok) return json({ error: account.error, message: account.message }, account.status);
  return json({ ok: true, userId: account.data.userId, email: account.data.email, createdAt: account.data.createdAt });
}
