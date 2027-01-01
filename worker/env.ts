import type { Block } from "../shared/blocks";

export interface Env {
  CANVAS: DurableObjectNamespace;
  LIMITER: DurableObjectNamespace;
  ACCOUNTS: DurableObjectNamespace;
  ASSETS: Fetcher;
  SIGNING_SECRET?: string;
  /** Resend API key. Without it, email codes are returned in the response on localhost. */
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
}

/**
 * The value checked in to `.dev.vars`. It is public on purpose: it is only
 * accepted on localhost, so a deployment that forgets to set a real secret
 * refuses to sign or verify share links instead of using this one.
 */
export const DEV_SIGNING_SECRET = "local-development-only-not-a-real-secret";

export function isLocalHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname.endsWith(".localhost");
}

export function signingSecret(env: Env, url: URL): string | null {
  const local = isLocalHost(url.hostname);
  const secret = env.SIGNING_SECRET;
  if (secret && (secret !== DEV_SIGNING_SECRET || local)) return secret;
  if (!secret && local) return DEV_SIGNING_SECRET;
  return null;
}

/** Everything a canvas room keeps, under one storage key. */
export type RoomData = {
  id: string;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
  keyHash: string;
  title: string;
  blocks: Block[];
  status: { state: "idle" | "working" | "error"; message?: string } | null;
  version: number;
  seq: number;
  share: { nonce: string; createdAt: number } | null;
  events: import("../shared/api").CanvasEvent[];
  /** States the canvas was in before each change, newest last. One entry = one agent call. */
  history?: UndoEntry[];
  /** Live agent connect codes. Only the hash of a code is kept. */
  agents?: AgentRecord[];
};

export type AgentRecord = {
  id: string;
  codeHash: string;
  scope: "edit" | "view";
  label?: string;
  createdAt: number;
  expiresAt: number;
};

export type UndoEntry = {
  at: number;
  title: string;
  blocks: Block[];
  status: RoomData["status"];
};
