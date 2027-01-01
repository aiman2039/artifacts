import { isAccessToken } from "../shared/accounts";
import { signingSecret } from "./env";
import type { Env } from "./env";

export type Credentials = {
  key?: string | null;
  share?: string | null;
  agent?: string | null;
  /** Signed access token for the registered user (from `artifacts connect`). */
  user?: string | null;
  secret?: string | null;
};

/**
 * Pull whatever credential the caller presented. Agents normally use a bearer
 * token, `?key=` or a connect code (`cp.…`, accepted as `?agent=` or as the
 * bearer token); the CLI's agents use the signed-in user's access token
 * (`at1.…`); browsers use a query parameter on the WebSocket, since they
 * cannot set headers there.
 */
export function credentialsFrom(request: Request, env: Env, url: URL): Credentials {
  const auth = request.headers.get("authorization") ?? "";
  const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  const share = url.searchParams.get("share") ?? (bearer.startsWith("s1.") ? bearer : null);
  const agent = url.searchParams.get("agent") ?? (bearer.startsWith("cp.") ? bearer : null);
  const user = url.searchParams.get("user") ?? (isAccessToken(bearer) ? bearer : null);
  const key =
    url.searchParams.get("key") ??
    request.headers.get("x-canvas-key") ??
    (bearer && !bearer.startsWith("s1.") && !bearer.startsWith("cp.") && !isAccessToken(bearer) ? bearer : null);
  return { key, share, agent, user, secret: signingSecret(env, url) };
}

export function roomStub(env: Env, canvasId: string): DurableObjectStub {
  return env.CANVAS.get(env.CANVAS.idFromName(canvasId));
}

export type RoomResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: string; message?: string };

export type RoomBody = { action: string; [key: string]: unknown };

/** Call an action on a canvas room. Never throws — errors come back as values. */
export async function callRoom<T>(env: Env, canvasId: string, body: RoomBody): Promise<RoomResult<T>> {
  const response = await roomStub(env, canvasId).fetch("https://room.internal/r", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok || !payload) {
    return {
      ok: false,
      status: response.status,
      error: typeof payload?.error === "string" ? payload.error : "internal",
      message:
        typeof payload?.message === "string"
          ? payload.message
          : response.status >= 500
            ? "The canvas did not answer. It may still have applied the change: read the canvas before retrying."
            : undefined,
    };
  }
  return { ok: true, status: response.status, data: payload as T };
}
