import { handleApi } from "./api";
import { AccountRoom } from "./accounts";
import { llmsFullTxt, llmsTxt, skillMarkdown } from "./docs";
import type { Env } from "./env";
import { handleMcp } from "./mcp";
import { RateLimiter, CanvasRoom } from "./room";

export { AccountRoom, CanvasRoom, RateLimiter };

function text(body: string, type: string): Response {
  return new Response(body, {
    headers: {
      "content-type": `${type}; charset=utf-8`,
      "cache-control": "public, max-age=300",
      "access-control-allow-origin": "*",
    },
  });
}

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      return handleApi(request, env, url);
    }
    if (url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")) {
      return handleMcp(request, env, url);
    }

    // Agent-facing docs, written for the model that will call the tools.
    if (url.pathname === "/llms.txt") return text(llmsTxt(url.origin), "text/plain");
    if (url.pathname === "/llms-full.txt") return text(llmsFullTxt(url.origin), "text/plain");
    if (url.pathname === "/skill.md") return text(skillMarkdown(), "text/markdown");

    // Everything else is the single-page app (with SPA fallback from wrangler.jsonc).
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
