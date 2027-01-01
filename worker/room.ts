import { z } from "zod";
import { verifyAccessToken } from "../shared/accounts";
import { LIMITS } from "../shared/api";
import type { CanvasEvent, Role, UndoResponse, WsClientMessage, WsServerMessage } from "../shared/api";
import { blockIdSchema } from "../shared/blocks";
import type { CanvasDoc } from "../shared/doc";
import { applyOps } from "../shared/doc";
import { lintCanvas } from "../shared/lint";
import { DocTooLargeError, assertDocSize, opsSchema } from "../shared/ops";
import { hashConnectCode, hashKey, newConnectCode, newNonce, parseConnectCode, randomToken, timingSafeEqual, verifyShareToken } from "../shared/tokens";
import type { Env, AgentRecord, RoomData, UndoEntry } from "./env";
import { json } from "./http";
import type { Credentials } from "./rooms";

const ROOM_KEY = "room";

/** How long a connect code lives when the canvas page does not say. */
export const DEFAULT_AGENT_TTL_MS = 4 * 60 * 60 * 1000;
const MIN_AGENT_TTL_MS = 60_000;

/**
 * Error messages are written for the caller: an agent reads them and decides
 * what to do next, so every one names the next step instead of just a status.
 */
export const ROOM_MESSAGES = {
  notFound: "No canvas with this id — it may have been deleted, or the link is incomplete. Create a new one, or ask for a fresh link.",
  forbidden:
    "This credential does not unlock this canvas: the key is wrong, or the connect code expired, was revoked, or only allows reading. Ask the canvas owner for a new connect code.",
  private:
    "This canvas is private. Send its key or a connect code (?key= or ?agent=), or Authorization: Bearer <key>.",
} as const;
const EVENT_NAME = z.string().min(1).max(64).regex(/^[A-Za-z0-9_.:-]+$/);

/** How many lint notes a write reply carries. `canvas_lint` returns the full list. */
const MAX_LINT_IN_REPLY = 10;

/** Connect codes are managed by the canvas key holder only, never by another connect code. */
function ownerOnly(): Response {
  return json(
    {
      error: "forbidden",
      message: "Only the canvas key holder can create, list or revoke connect codes. Use the canvas key instead of a connect code for this call.",
    },
    403,
  );
}

const emitMessageSchema = z.object({
  t: z.literal("emit"),
  name: EVENT_NAME,
  blockId: blockIdSchema,
  data: z.unknown().optional(),
});

type Waiter = { after: number; resolve: () => void };

/**
 * One Durable Object per canvas. It is the single writer: the agent's ops, the
 * people watching over WebSockets and the agents long-polling for answers all
 * meet here, so nothing can interleave badly.
 */
export class CanvasRoom implements DurableObject {
  private ctx: DurableObjectState;
  private env: Env;
  private room: RoomData | null = null;
  private loaded = false;
  private waiters = new Set<Waiter>();

  constructor(ctx: DurableObjectState, env: Env) {
    this.ctx = ctx;
    this.env = env;
  }

  // --- state -------------------------------------------------------------

  private async load(): Promise<void> {
    if (this.loaded) return;
    this.room = (await this.ctx.storage.get<RoomData>(ROOM_KEY)) ?? null;
    this.loaded = true;
  }

  private async save(): Promise<void> {
    if (this.room) await this.ctx.storage.put(ROOM_KEY, this.room);
  }

  private doc(): CanvasDoc {
    const room = this.room as RoomData;
    return {
      id: room.id,
      title: room.title,
      blocks: room.blocks,
      status: room.status,
      version: room.version,
      createdAt: room.createdAt,
      updatedAt: room.updatedAt,
    };
  }

  private touch(): void {
    if (!this.room) return;
    const now = Date.now();
    this.room.updatedAt = now;
    this.room.expiresAt = now + LIMITS.idleTtlMs;
    void this.ctx.storage.setAlarm(this.room.expiresAt);
  }

  private async resolveRole(cred: Credentials): Promise<Role | null> {
    const room = this.room;
    if (!room) return null;
    if (cred.user && cred.secret) {
      const verified = await verifyAccessToken(cred.secret, cred.user);
      if (verified) return "edit";
    }
    if (cred.key) {
      const matches = timingSafeEqual(await hashKey(cred.key), room.keyHash);
      if (matches) return "edit";
    }
    if (cred.share && room.share) {
      const secret = cred.secret;
      if (!secret) return null;
      const parsed = await verifyShareToken(secret, cred.share);
      if (parsed && parsed.canvasId === room.id && timingSafeEqual(parsed.nonce, room.share.nonce)) return "view";
    }
    if (cred.agent) {
      const resolved = await this.resolveAgent(cred.agent);
      if (resolved) return resolved.record.scope;
    }
    return null;
  }

  /** Find a live connect code. Expired codes and unknown codes both resolve to null. */
  private async resolveAgent(code: string): Promise<{ record: AgentRecord } | null> {
    const room = this.room;
    if (!room?.agents?.length) return null;
    const parsed = parseConnectCode(code);
    if (!parsed || parsed.canvasId !== room.id) return null;
    const hash = await hashConnectCode(code);
    const now = Date.now();
    const record = room.agents.find((candidate) => timingSafeEqual(candidate.codeHash, hash));
    if (!record || record.expiresAt <= now) return null;
    return { record };
  }

  /** Only the holder of the canvas key (or the registered user) may mint, list or revoke connect codes. */
  private async isOwner(cred: Credentials): Promise<boolean> {
    const room = this.room;
    if (!room?.keyHash) return false;
    if (cred.user && cred.secret && (await verifyAccessToken(cred.secret, cred.user))) return true;
    if (!cred.key) return false;
    return timingSafeEqual(await hashKey(cred.key), room.keyHash);
  }

  private activeAgents(): AgentRecord[] {
    const now = Date.now();
    return (this.room?.agents ?? []).filter((agent) => agent.expiresAt > now);
  }

  private async authorize(cred: Credentials, need: "edit" | "view"): Promise<Role | Response> {
    if (!this.room) return json({ error: "not_found", message: ROOM_MESSAGES.notFound }, 404);
    const role = await this.resolveRole(cred);
    if (!role) {
      return cred.key || cred.share || cred.agent || cred.user
        ? json({ error: "forbidden", message: ROOM_MESSAGES.forbidden }, 403)
        : json({ error: "private", message: ROOM_MESSAGES.private }, 401);
    }
    if (need === "edit" && role !== "edit") {
      return json(
        { error: "forbidden", message: "This credential can read the canvas but not change it. Connecting with an edit-scope code or the canvas key allows writes." },
        403,
      );
    }
    return role;
  }

  // --- requests ----------------------------------------------------------

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/ws") return this.handleWebSocket(url);

    if (url.pathname !== "/r" || request.method !== "POST") {
      return json({ error: "not_found", message: "This is a canvas room reachable only through the Canvas API." }, 404);
    }

    const body = (await request.json().catch(() => null)) as {
      action?: string;
      key?: string | null;
      share?: string | null;
      secret?: string | null;
      agent?: string | null;
      user?: string | null;
      [k: string]: unknown;
    } | null;
    if (!body || typeof body.action !== "string") return json({ error: "bad_request", message: "Send { action: string, ... }." }, 400);

    await this.load();
    const cred: Credentials = {
      key: body.key ?? null,
      share: body.share ?? null,
      secret: body.secret ?? null,
      agent: body.agent ?? null,
      user: body.user ?? null,
    };

    try {
      switch (body.action) {
        case "init":
          return await this.init(String(body.id ?? ""), String(body.keyHash ?? ""), String(body.title ?? ""));
        case "get": {
          const role = await this.authorize(cred, "view");
          if (role instanceof Response) return role;
          return json({ ok: true, doc: this.doc(), role, canUndo: this.canUndo() });
        }
        case "ops": {
          const role = await this.authorize(cred, "edit");
          if (role instanceof Response) return role;
          return await this.applyClientOps(body.ops);
        }
        case "undo": {
          const role = await this.authorize(cred, "edit");
          if (role instanceof Response) return role;
          return await this.undo();
        }
        case "lint": {
          const role = await this.authorize(cred, "view");
          if (role instanceof Response) return role;
          return json({ ok: true, ...lintCanvas(this.doc()) });
        }
        case "events": {
          const role = await this.authorize(cred, "view");
          if (role instanceof Response) return role;
          return await this.readEvents(Number(body.after ?? 0), Number(body.waitMs ?? 0), role);
        }
        case "share": {
          const role = await this.authorize(cred, "edit");
          if (role instanceof Response) return role;
          if (!this.room) return json({ error: "not_found", message: ROOM_MESSAGES.notFound }, 404);
          this.room.share ??= { nonce: newNonce(), createdAt: Date.now() };
          await this.save();
          return json({ ok: true, nonce: this.room.share.nonce });
        }
        case "unshare": {
          const role = await this.authorize(cred, "edit");
          if (role instanceof Response) return role;
          if (!this.room) return json({ error: "not_found", message: ROOM_MESSAGES.notFound }, 404);
          this.room.share = null;
          await this.save();
          return json({ ok: true });
        }
        case "agents.create": {
          const role = await this.authorize(cred, "edit");
          if (role instanceof Response) return role;
          if (!(await this.isOwner(cred))) return ownerOnly();
          return await this.createAgent(body);
        }
        case "agents.list": {
          const role = await this.authorize(cred, "edit");
          if (role instanceof Response) return role;
          if (!(await this.isOwner(cred))) return ownerOnly();
          const agents = this.activeAgents().map((agent) => ({
            id: agent.id,
            scope: agent.scope,
            ...(agent.label ? { label: agent.label } : {}),
            createdAt: agent.createdAt,
            expiresAt: agent.expiresAt,
          }));
          return json({ ok: true, agents });
        }
        case "agents.revoke": {
          const role = await this.authorize(cred, "edit");
          if (role instanceof Response) return role;
          if (!(await this.isOwner(cred))) return ownerOnly();
          return await this.revokeAgents(typeof body.id === "string" ? body.id : null);
        }
        case "agents.verify": {
          const resolved = await this.resolveAgent(String(body.code ?? ""));
          if (!resolved) return json({ error: "forbidden", message: ROOM_MESSAGES.forbidden }, 403);
          return json({ ok: true, scope: resolved.record.scope, expiresAt: resolved.record.expiresAt });
        }
        case "delete": {
          const role = await this.authorize(cred, "edit");
          if (role instanceof Response) return role;
          if (!(await this.isOwner(cred))) {
            return json(
              {
                error: "forbidden",
                message: "Only the canvas key holder can delete a canvas. Ask them to delete it from the canvas page's Share panel.",
              },
              403,
            );
          }
          await this.ctx.storage.deleteAll();
          this.room = null;
          return json({ ok: true });
        }
        default:
          return json({ error: "bad_request", message: `Unknown action “${body.action}”.` }, 400);
      }
    } catch (error) {
      if (error instanceof DocTooLargeError) return json({ error: "too_large", message: error.message }, 413);
      console.error("room error", error);
      return json({ error: "internal", message: error instanceof Error ? error.message : "Unknown error" }, 500);
    }
  }

  private async init(id: string, keyHash: string, title: string): Promise<Response> {
    if (this.room) return json({ ok: true, existing: true });
    const now = Date.now();
    this.room = {
      id,
      createdAt: now,
      updatedAt: now,
      expiresAt: now + LIMITS.idleTtlMs,
      keyHash,
      title: title || "Untitled canvas",
      blocks: [],
      status: null,
      version: 0,
      seq: 0,
      share: null,
      events: [],
      history: [],
    };
    await this.save();
    await this.ctx.storage.setAlarm(this.room.expiresAt);
    return json({ ok: true, existing: false });
  }

  private async applyClientOps(rawOps: unknown): Promise<Response> {
    if (!this.room) return json({ error: "not_found", message: ROOM_MESSAGES.notFound }, 404);
    const parsed = opsSchema.safeParse(rawOps);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "ops"}: ${i.message}`).join("; ");
      return json({ error: "bad_request", message: `The canvas rejected this write; fix these fields and send it again: ${issues}` }, 400);
    }
    const room = this.room;
    const before: CanvasDoc = this.doc();
    const after = applyOps(before, parsed.data);
    assertDocSize(after.blocks);

    // One call = one undo step. A batch that changes nothing adds no step.
    if (after !== before) this.pushHistory(before);

    room.blocks = after.blocks;
    room.title = after.title;
    room.status = after.status;
    room.version = after.version;
    this.touch();
    await this.save();

    this.broadcast({ t: "ops", version: after.version, ops: parsed.data, canUndo: this.canUndo() });
    const report = after.blocks.length > 0 ? lintCanvas(after) : null;
    const lint = report && report.violations.length > 0 ? { score: report.score, violations: report.violations.slice(0, MAX_LINT_IN_REPLY) } : undefined;
    return json({
      ok: true,
      version: after.version,
      blocks: after.blocks.length,
      canUndo: this.canUndo(),
      ...(lint ? { lint } : {}),
    });
  }

  private canUndo(): boolean {
    return (this.room?.history?.length ?? 0) > 0;
  }

  private pushHistory(before: CanvasDoc): void {
    const room = this.room as RoomData;
    const stack = (room.history ??= []);
    stack.push({
      at: Date.now(),
      title: before.title,
      blocks: structuredClone(before.blocks),
      status: before.status ? { ...before.status } : null,
    });

    while (stack.length > LIMITS.maxUndo) stack.shift();
    let bytes = stack.reduce((sum, entry) => sum + JSON.stringify(entry).length, 0);
    // Always keep at least the newest step, however large it is.
    while (stack.length > 1 && bytes > LIMITS.maxUndoBytes) {
      const dropped = stack.shift() as UndoEntry;
      bytes -= JSON.stringify(dropped).length;
    }
  }

  /** Put the canvas back the way it was before the last change. */
  private async undo(): Promise<Response> {
    const room = this.room as RoomData;
    const entry = room.history?.pop();
    if (!entry) {
      const response: UndoResponse = { ok: true, undone: false, doc: this.doc(), canUndo: false };
      return json(response);
    }

    room.blocks = entry.blocks;
    room.title = entry.title;
    room.status = entry.status;
    room.version += 1;
    this.touch();
    await this.save();

    const doc = this.doc();
    const canUndo = this.canUndo();
    this.broadcast({ t: "doc", doc, canUndo });
    const response: UndoResponse = { ok: true, undone: true, doc, canUndo };
    return json(response);
  }

  /** Mint a scoped, expiring connect code. Only the caller and the agent ever see it. */
  private async createAgent(body: Record<string, unknown>): Promise<Response> {
    const room = this.room as RoomData;
    const now = Date.now();
    const live = this.activeAgents();
    if (live.length >= LIMITS.maxAgents) {
      return json(
        {
          error: "forbidden",
          message: `This canvas already has ${LIMITS.maxAgents} live connect codes. Revoke one (or wait for it to expire), then try again.`,
        },
        409,
      );
    }

    const scope: AgentRecord["scope"] = body.scope === "view" ? "view" : "edit";
    const requested = Number(body.ttlMs);
    const ttl = Number.isFinite(requested)
      ? Math.min(LIMITS.maxAgentTtlMs, Math.max(MIN_AGENT_TTL_MS, Math.round(requested)))
      : DEFAULT_AGENT_TTL_MS;
    const label = typeof body.label === "string" && body.label.trim() ? body.label.trim().slice(0, 60) : undefined;

    const code = newConnectCode(room.id);
    const record: AgentRecord = {
      id: `a_${randomToken(6)}`,
      codeHash: await hashConnectCode(code),
      scope,
      ...(label ? { label } : {}),
      createdAt: now,
      expiresAt: now + ttl,
    };
    room.agents = [...live, record];
    await this.save();

    return json({ ok: true, id: record.id, code, scope: record.scope, expiresAt: record.expiresAt });
  }

  /** Revoke one connect code by id, or every code when no id is given. */
  private async revokeAgents(id: string | null): Promise<Response> {
    const room = this.room as RoomData;
    const now = Date.now();
    const before = room.agents ?? [];
    const kept = id === null ? [] : before.filter((agent) => agent.expiresAt > now && agent.id !== id);
    const removed = before.length - kept.length;
    room.agents = kept;
    if (removed > 0) await this.save();
    return json({ ok: true, removed, agents: kept.length });
  }

  private eventsAfter(after: number): CanvasEvent[] {
    const events = this.room?.events ?? [];
    return events.filter((e) => e.seq > after);
  }

  private async readEvents(after: number, waitMs: number, role: Role): Promise<Response> {
    const capped = Math.max(0, Math.min(Math.floor(waitMs) || 0, LIMITS.maxWaitMs));
    const immediate = this.eventsAfter(after);
    if (immediate.length === 0 && capped > 0) {
      await new Promise<void>((resolve) => {
        const waiter: Waiter = { after, resolve };
        this.waiters.add(waiter);
        setTimeout(() => {
          if (this.waiters.delete(waiter)) resolve();
        }, capped);
      });
    }
    const events = this.eventsAfter(after);
    const cursor = events.at(-1)?.seq ?? Math.max(after, this.room?.seq ?? 0);
    return json({ ok: true, events, cursor, role });
  }

  private notifyWaiters(): void {
    for (const waiter of [...this.waiters]) {
      if (this.eventsAfter(waiter.after).length === 0) continue;
      this.waiters.delete(waiter);
      waiter.resolve();
    }
  }

  private broadcast(message: WsServerMessage): void {
    const payload = JSON.stringify(message);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(payload);
      } catch {
        // a socket that is going away; the close handler will clean it up
      }
    }
  }

  // --- websocket (hibernatable) ------------------------------------------

  private async handleWebSocket(url: URL): Promise<Response> {
    await this.load();
    const cred: Credentials = {
      key: url.searchParams.get("key"),
      share: url.searchParams.get("share"),
      secret: url.searchParams.get("secret"),
      agent: url.searchParams.get("agent"),
      user: url.searchParams.get("user"),
    };
    if (!this.room) return json({ error: "not_found", message: ROOM_MESSAGES.notFound }, 404);
    const role = await this.resolveRole(cred);
    if (!role) {
      return cred.key || cred.share || cred.agent || cred.user
        ? json({ error: "forbidden", message: ROOM_MESSAGES.forbidden }, 403)
        : json({ error: "private", message: ROOM_MESSAGES.private }, 401);
    }

    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    this.ctx.acceptWebSocket(server, [role]);
    server.send(JSON.stringify({ t: "sync", doc: this.doc(), role, canUndo: this.canUndo() } satisfies WsServerMessage));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string") return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(message);
    } catch {
      return;
    }
    await this.load();
    if (!this.room) return;

    const asPing = parsed as Partial<WsClientMessage> | null;
    if (asPing?.t === "ping") {
      ws.send(JSON.stringify({ t: "pong" } satisfies WsServerMessage));
      return;
    }

    const emit = emitMessageSchema.safeParse(parsed);
    if (!emit.success) return;
    const data = emit.data.data ?? null;
    if (JSON.stringify(data).length > LIMITS.maxEventBytes) {
      ws.send(JSON.stringify({ t: "error", message: "That payload is too large to send." } satisfies WsServerMessage));
      return;
    }

    const room = this.room;
    const block = room.blocks.find((candidate) => candidate.id === emit.data.blockId);
    const event: CanvasEvent = {
      seq: ++room.seq,
      name: emit.data.name,
      blockId: emit.data.blockId,
      data,
      ts: Date.now(),
      ...(block ? { fp: JSON.stringify(block) } : {}),
    };
    room.events.push(event);
    if (room.events.length > LIMITS.maxEvents) room.events = room.events.slice(-LIMITS.maxEvents);
    this.touch();
    await this.save();
    this.broadcast({ t: "event", event });
    this.notifyWaiters();
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {
      // already closed
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    try {
      ws.close(1011, "error");
    } catch {
      // already closed
    }
  }

  async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
    this.room = null;
    this.loaded = true;
  }
}

/**
 * Per-IP creation limit, so a free public endpoint is not a free database for
 * whoever finds it. One small object per IP, no shared bottleneck.
 */
export class RateLimiter implements DurableObject {
  private ctx: DurableObjectState;

  constructor(ctx: DurableObjectState, _env: Env) {
    this.ctx = ctx;
  }

  async fetch(request: Request): Promise<Response> {
    const body = (await request.json().catch(() => null)) as { key?: string; limit?: number; windowMs?: number } | null;
    if (!body?.key || !body.limit || !body.windowMs) return json({ ok: true, remaining: 1 });
    const now = Date.now();
    const bucket = (await this.ctx.storage.get<{ start: number; count: number }>(body.key)) ?? { start: now, count: 0 };
    const fresh = now - bucket.start >= body.windowMs;
    const next = fresh ? { start: now, count: 1 } : { start: bucket.start, count: bucket.count + 1 };
    await this.ctx.storage.put(body.key, next);
    if (fresh) await this.ctx.storage.setAlarm(now + body.windowMs);
    return json({ ok: next.count <= body.limit, remaining: Math.max(0, body.limit - next.count) });
  }

  async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}
