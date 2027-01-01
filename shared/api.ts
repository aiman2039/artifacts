import type { CanvasDoc } from "./doc";
import type { LintReport } from "./lint";
import type { Op } from "./ops";
import type { Block } from "./blocks";

export type Role = "edit" | "view";

/** Something the person on the canvas did — the agent's inbox. */
export type CanvasEvent = {
  seq: number;
  name: string;
  blockId: string;
  data: unknown;
  ts: number;
  /**
   * The block as it was when the event was sent (`JSON.stringify`). Lets a
   * reloaded page tell whether an old answer still applies to the block it is
   * showing, or whether the agent has since rewritten it.
   */
  fp?: string;
};

export type CanvasInfo = {
  id: string;
  title: string;
  version: number;
  createdAt: number;
  updatedAt: number;
  shared: boolean;
};

export type CreateCanvasResponse = {
  id: string;
  key: string;
  canvasUrl: string;
  apiUrl: string;
  mcpUrl: string;
};

export type GetCanvasResponse = { doc: CanvasDoc; role: Role; canUndo?: boolean };
export type AppendOpsResponse = { version: number; blocks: number; canUndo?: boolean; lint?: LintReport };
/** Result of undoing the last change. `doc` is always the canvas as it is now. */
export type UndoResponse = { ok: true; undone: boolean; doc: CanvasDoc; canUndo: boolean };

export type ShareResponse = { token: string; url: string };
export type EventsResponse = { events: CanvasEvent[]; cursor: number };

export type WsClientMessage =
  | { t: "emit"; name: string; blockId: string; data?: unknown }
  | { t: "ping" };

export type WsServerMessage =
  | { t: "sync"; doc: CanvasDoc; role: Role; canUndo?: boolean }
  | { t: "ops"; version: number; ops: Op[]; canUndo?: boolean }
  /** The whole document was replaced (an undo): take it as it is. */
  | { t: "doc"; doc: CanvasDoc; canUndo?: boolean }
  | { t: "event"; event: CanvasEvent }
  | { t: "pong" }
  | { t: "error"; message: string };

export type ApiError = { error: string; message?: string };

export const LIMITS = {
  /** Longest an agent may block waiting for the next event. */
  maxWaitMs: 25_000,
  defaultWaitMs: 25_000,
  /** Events kept in a canvas's inbox. */
  maxEvents: 100,
  /** Largest single emitted payload. */
  maxEventBytes: 8_000,
  /** Largest request body accepted by the API. */
  maxBodyBytes: 2_000_000,
  /** Canvases one IP can create per hour. */
  createsPerHour: 20,
  /** Connect emails one IP can ask for per hour. */
  connectEmailsPerHour: 10,
  /** How many past states one canvas keeps for undo. */
  maxUndo: 20,
  /** Total bytes the undo stack may hold before the oldest entries are dropped. */
  maxUndoBytes: 1_500_000,
  /** Agent connect codes a canvas may have alive at once. */
  maxAgents: 10,
  /** Longest an agent connect code may live. */
  maxAgentTtlMs: 24 * 60 * 60 * 1000,
  /** A canvas nobody touches for this long is deleted. */
  idleTtlMs: 60 * 24 * 60 * 60 * 1000,
} as const;

export type CreateCanvasRequest = { title?: string };
export type OpsRequest = { ops: Op[] };
export type SetCanvasRequest = { title?: string; blocks?: Block[] };
export type ConnectAgentResponse = {
  id: string;
  /** Short-lived, scoped credential. Shown once, on the canvas page. */
  code: string;
  scope: Role;
  expiresAt: number;
  apiUrl: string;
  mcpUrl: string;
};

/** A live connect code, without its secret. */
export type AgentInfo = { id: string; scope: Role; label?: string; createdAt: number; expiresAt: number };

export type ListAgentsResponse = { agents: AgentInfo[] };

export type WaitRequest = { after?: number; timeoutMs?: number };

// --- one-time email connect ---

/** POST /api/auth/connect — on localhost the code comes back as `devCode`. */
export type AuthConnectResponse = { ok: true; email: string; expiresAt: number; sent: boolean; devCode?: string };
/** POST /api/auth/verify — `key` is saved in ~/.artifacts/credentials.json and used as the refresh token. */
export type AuthVerifyResponse = { ok: true; email: string; userId: string; key: string };
/** POST /api/auth/token — a short-lived access token for the API and MCP. */
export type AuthTokenResponse = { ok: true; token: string; expiresAt: number; userId: string; email: string };
/** GET /api/auth/me */
export type AuthMeResponse = { ok: true; userId: string; email: string; createdAt: number };
