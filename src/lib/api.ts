import type { ConnectAgentResponse, CreateCanvasResponse, EventsResponse, GetCanvasResponse, ListAgentsResponse, OpsRequest, ShareResponse, UndoResponse } from "../../shared/api";
import type { Op } from "../../shared/ops";

export class ApiFailure extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message?: string) {
    super(message ?? code);
    this.status = status;
    this.code = code;
  }
}

type Credential = { key?: string | null; share?: string | null };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const payload = (await response.json().catch(() => null)) as (T & { error?: string; message?: string }) | null;
  if (!response.ok) {
    throw new ApiFailure(response.status, payload?.error ?? "internal", payload?.message);
  }
  return payload as T;
}

function authHeaders(cred: Credential): Record<string, string> {
  if (cred.key) return { authorization: `Bearer ${cred.key}` };
  if (cred.share) return { authorization: `Bearer ${cred.share}` };
  return {};
}

function query(cred: Credential): string {
  if (cred.key) return `?key=${encodeURIComponent(cred.key)}`;
  if (cred.share) return `?share=${encodeURIComponent(cred.share)}`;
  return "";
}

export function createCanvas(title?: string): Promise<CreateCanvasResponse> {
  return request<CreateCanvasResponse>("/api/canvases", {
    method: "POST",
    body: JSON.stringify(title ? { title } : {}),
  });
}

export function getCanvas(canvasId: string, cred: Credential): Promise<GetCanvasResponse> {
  return request<GetCanvasResponse>(`/api/canvases/${canvasId}${query(cred)}`, { headers: authHeaders(cred) });
}

export function postOps(canvasId: string, key: string, ops: Op[]): Promise<{ version: number; blocks: number }> {
  const body: OpsRequest = { ops };
  return request(`/api/canvases/${canvasId}/ops?key=${encodeURIComponent(key)}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function getEvents(canvasId: string, cred: Credential, after = 0): Promise<EventsResponse> {
  const separator = query(cred) ? "&" : "?";
  return request<EventsResponse>(`/api/canvases/${canvasId}/events${query(cred)}${separator}after=${after}`, {
    headers: authHeaders(cred),
  });
}

export function createShare(canvasId: string, key: string): Promise<ShareResponse> {
  return request<ShareResponse>(`/api/canvases/${canvasId}/share?key=${encodeURIComponent(key)}`, { method: "POST" });
}

export function revokeShare(canvasId: string, key: string): Promise<{ ok: true }> {
  return request(`/api/canvases/${canvasId}/share?key=${encodeURIComponent(key)}`, { method: "DELETE" });
}

export function deleteCanvas(canvasId: string, key: string): Promise<{ ok: true }> {
  return request(`/api/canvases/${canvasId}?key=${encodeURIComponent(key)}`, { method: "DELETE" });
}

export function renameCanvas(canvasId: string, key: string, title: string): Promise<{ version: number }> {
  return postOps(canvasId, key, [{ op: "set_title", title }]);
}

/** Undo the last change made to the canvas (one agent call, or one edit). */
export function undoCanvas(canvasId: string, key: string): Promise<UndoResponse> {
  return request<UndoResponse>(`/api/canvases/${canvasId}/undo?key=${encodeURIComponent(key)}`, { method: "POST" });
}

export type ConnectOptions = { scope?: "edit" | "view"; ttlMs?: number; label?: string };

/** Mint a scoped, expiring connect code for one agent. The code comes back once. */
export function createAgent(canvasId: string, key: string, options: ConnectOptions = {}): Promise<ConnectAgentResponse> {
  return request<ConnectAgentResponse>(`/api/canvases/${canvasId}/agents?key=${encodeURIComponent(key)}`, {
    method: "POST",
    body: JSON.stringify(options),
  });
}

/** Live connect codes for this canvas (never their secrets). */
export function listAgents(canvasId: string, key: string): Promise<ListAgentsResponse> {
  return request<ListAgentsResponse>(`/api/canvases/${canvasId}/agents?key=${encodeURIComponent(key)}`);
}

/** Revoke one connect code by id, or all of them when id is omitted. */
export function revokeAgents(canvasId: string, key: string, id?: string): Promise<{ ok: true; removed: number; agents: number }> {
  const suffix = id ? `&agent=${encodeURIComponent(id)}` : "";
  return request(`/api/canvases/${canvasId}/agents?key=${encodeURIComponent(key)}${suffix}`, { method: "DELETE" });
}
