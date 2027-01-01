export function json(data: unknown, init?: number | ResponseInit): Response {
  const responseInit = typeof init === "number" ? { status: init } : (init ?? {});
  return new Response(JSON.stringify(data), {
    ...responseInit,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...(responseInit.headers ? Object.fromEntries(new Headers(responseInit.headers)) : {}),
    },
  });
}

export const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
  "access-control-allow-headers": "content-type,authorization,x-canvas-key",
  "access-control-max-age": "86400",
};

export function withCors(response: Response): Response {
  const out = new Response(response.body, response);
  for (const [k, v] of Object.entries(CORS_HEADERS)) out.headers.set(k, v);
  return out;
}

export function clientIp(request: Request): string {
  return request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

export async function readJson<T>(request: Request): Promise<{ ok: true; value: T } | { ok: false; response: Response }> {
  const text = await request.text();
  if (text.length > 2_000_000) {
    return {
      ok: false,
      response: json({ error: "too_large", message: "The request body is over 2 MB. Send fewer blocks per request (canvas_append, canvas_update) and try again." }, 413),
    };
  }
  if (!text) return { ok: true, value: {} as T };
  try {
    return { ok: true, value: JSON.parse(text) as T };
  } catch {
    return { ok: false, response: json({ error: "bad_request", message: "The request body is not valid JSON. Send JSON, with content-type: application/json." }, 400) };
  }
}
