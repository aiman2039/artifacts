import { useCallback, useEffect, useState } from "react";
import { Bot, KeyRound, Plus, RefreshCw, Terminal, Trash2 } from "lucide-react";
import type { AgentInfo, ConnectAgentResponse } from "../../shared/api";
import { createAgent, listAgents, revokeAgents } from "../lib/api";
import { cx, untilTime } from "../lib/format";
import { Button, CodeRow, Pill } from "./ui";

const TOOLS = [
  ["canvas_read / canvas_show", "see the canvas, or draw a whole page of blocks"],
  ["canvas_append / canvas_update / canvas_remove", "change one thing at a time, live"],
  ["canvas_ask", "put a question on the canvas and wait for the answer"],
  ["canvas_wait", "wait for a click, a form or an emitted event"],
  ["canvas_status", "show the “working” pill while it generates"],
  ["canvas_undo", "step back to before its last change"],
  ["canvas_lint", "check its blocks for common mistakes"],
  ["canvas_share", "create a read-and-answer link for someone else"],
];

const TTL_OPTIONS = [
  { label: "1 hour", ms: 60 * 60 * 1000 },
  { label: "4 hours", ms: 4 * 60 * 60 * 1000 },
  { label: "24 hours", ms: 24 * 60 * 60 * 1000 },
];

type Scope = "edit" | "view";

/**
 * Everything an agent needs to draw on this canvas. By default the page mints
 * a connect code — scoped, expiring, revocable — so the canvas key never has to
 * leave this browser. The key itself stays available as a fallback.
 */
export function AgentSetup({ canvasId, canvasKey, origin }: { canvasId: string; canvasKey: string; origin: string }) {
  const [scope, setScope] = useState<Scope>("edit");
  const [ttlMs, setTtlMs] = useState(TTL_OPTIONS[1]!.ms);
  const [label, setLabel] = useState("");
  const [minted, setMinted] = useState<ConnectAgentResponse | null>(null);
  const [agents, setAgents] = useState<AgentInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await listAgents(canvasId, canvasKey);
      setAgents(response.agents);
    } catch {
      // Listing is a convenience; a failure must not block minting a code.
    }
  }, [canvasId, canvasKey]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const mint = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const response = await createAgent(canvasId, canvasKey, {
        scope,
        ttlMs,
        ...(label.trim() ? { label: label.trim() } : {}),
      });
      setMinted(response);
      setLabel("");
      await refresh();
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "Could not create a connect code.");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id?: string) => {
    setBusy(true);
    setFailure(null);
    try {
      await revokeAgents(canvasId, canvasKey, id);
      if (minted && (!id || minted.id === id)) setMinted(null);
      await refresh();
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "Could not revoke the connect code.");
    } finally {
      setBusy(false);
    }
  };

  const mcpUrl = minted?.mcpUrl ?? `${origin}/mcp/${canvasId}?key=${canvasKey}`;

  return (
    <div className="space-y-5">
      <p className="text-sm leading-relaxed text-zinc-400">
        Connect an agent with a short-lived code scoped to this canvas. The canvas updates live in this tab while it
        draws, and you can revoke the code at any time.
      </p>

      <section className="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
        <h3 className="flex items-center gap-2 text-xs font-semibold tracking-wide text-zinc-300 uppercase">
          <Plus className="h-3.5 w-3.5 text-indigo-300" /> New connect code
        </h3>

        <div className="flex flex-wrap gap-2">
          <div className="inline-flex rounded-lg border border-white/10 bg-black/30 p-0.5" role="group" aria-label="Scope">
            {(["edit", "view"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setScope(option)}
                aria-pressed={scope === option}
                className={cx(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition",
                  scope === option ? "bg-indigo-500/25 text-indigo-100" : "text-zinc-400 hover:text-zinc-200",
                )}
              >
                {option === "edit" ? "Can draw" : "Read & answer"}
              </button>
            ))}
          </div>

          <select
            value={ttlMs}
            onChange={(event) => setTtlMs(Number(event.target.value))}
            aria-label="Expires after"
            className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-indigo-400/50"
          >
            {TTL_OPTIONS.map((option) => (
              <option key={option.ms} value={option.ms} className="bg-zinc-900">
                expires in {option.label}
              </option>
            ))}
          </select>

          <input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Label (optional)"
            aria-label="Connect code label"
            maxLength={60}
            className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-indigo-400/50"
          />
        </div>

        <Button variant="primary" onClick={mint} disabled={busy}>
          {busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          Create connect code
        </Button>
        {failure ? <p className="text-xs text-rose-300">{failure}</p> : null}
      </section>

      {minted ? <MintedCode minted={minted} /> : null}

      {agents.length > 0 ? (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold tracking-wide text-zinc-300 uppercase">Live connect codes</h3>
            <Button variant="ghost" className="h-7 px-2 py-1 text-xs" onClick={() => revoke()} disabled={busy}>
              Revoke all
            </Button>
          </div>
          <ul className="divide-y divide-white/[0.06] rounded-xl border border-white/10 bg-white/[0.02]">
            {agents.map((agent) => (
              <li key={agent.id} className="flex items-center gap-2 px-3 py-2 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-zinc-200">{agent.label ?? agent.id}</div>
                  <div className="text-zinc-500">expires {untilTime(agent.expiresAt)}</div>
                </div>
                <Pill tone={agent.scope === "edit" ? "accent" : "neutral"}>{agent.scope === "edit" ? "draw" : "read"}</Pill>
                <Button
                  variant="ghost"
                  className="h-7 px-2 py-1 text-xs"
                  onClick={() => revoke(agent.id)}
                  disabled={busy}
                  aria-label={`Revoke ${agent.label ?? agent.id}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {minted ? null : (
        <section className="space-y-2">
          <h3 className="flex items-center gap-2 text-xs font-semibold tracking-wide text-zinc-300 uppercase">
            <Bot className="h-3.5 w-3.5 text-indigo-300" /> MCP & REST
          </h3>
          <p className="text-xs leading-relaxed text-zinc-500">
            Create a connect code above and the exact URLs, CLI command and config appear here. Or{" "}
            <button
              type="button"
              onClick={() => setShowKey((value) => !value)}
              className="inline-flex items-center gap-1 text-indigo-300 underline-offset-2 hover:underline"
            >
              <KeyRound className="h-3 w-3" /> {showKey ? "hide the canvas key" : "use the canvas key instead"}
            </button>
            .
          </p>

          {showKey ? (
            <>
              <CodeRow label="canvas-scoped MCP url (full key)" value={mcpUrl} />
              <CodeRow label="Claude Code" value={`claude mcp add --transport http canvas "${mcpUrl}"`} />
              <p className="text-xs leading-relaxed text-amber-200/80">
                This link carries the canvas key — the only permanent way in. Anyone holding it can draw here and manage
                share links, so treat it like a password.
              </p>
            </>
          ) : null}
        </section>
      )}

      {minted ? (
        <section className="space-y-2">
          <h3 className="flex items-center gap-2 text-xs font-semibold tracking-wide text-zinc-300 uppercase">
            <Terminal className="h-3.5 w-3.5 text-indigo-300" /> REST with this code
          </h3>
          <CodeRow
            label="write a block"
            value={[
              `curl -X POST "${minted.apiUrl}/ops" \\`,
              `  -H "authorization: Bearer ${minted.code}" \\`,
              `  -H 'content-type: application/json' \\`,
              `  -d '{"ops":[{"op":"upsert_block","block":{"id":"hello","type":"heading","text":"Hello from your agent"}}]}'`,
            ].join("\n")}
          />
          <CodeRow label="read the canvas" value={`curl "${minted.apiUrl}?agent=${minted.code}"`} />
          <CodeRow
            label="wait for an answer"
            value={`curl "${minted.apiUrl}/events?agent=${minted.code}&after=0&wait=20000"`}
          />
        </section>
      ) : null}

      <section className="space-y-2">
        <h3 className="text-xs font-semibold tracking-wide text-zinc-300 uppercase">What the agent can do</h3>
        <ul className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
          {TOOLS.map(([tool, description]) => (
            <li key={tool} className="flex flex-col gap-0.5 text-xs sm:flex-row sm:gap-2">
              <code className="shrink-0 font-mono text-indigo-300">{tool}</code>
              <span className="text-zinc-500">{description}</span>
            </li>
          ))}
        </ul>
      </section>

      <p className="text-xs leading-relaxed text-zinc-500">
        Connect codes are scoped to this canvas, expire on their own and can be revoked here at any time. A read-only
        code can watch, answer questions and wait for events, but cannot change the canvas. Sharing gives other people a
        separate read-and-answer link that cannot edit.
      </p>
    </div>
  );
}

function MintedCode({ minted }: { minted: ConnectAgentResponse }) {
  return (
    <section className="space-y-2 rounded-xl border border-indigo-400/25 bg-indigo-500/[0.06] p-3.5">
      <div className="flex items-center gap-2">
        <h3 className="text-xs font-semibold tracking-wide text-indigo-200 uppercase">Connect code ready</h3>
        <Pill tone="accent">{minted.scope === "edit" ? "can draw" : "read & answer"}</Pill>
        <span className="ml-auto text-[11px] text-zinc-400">expires {untilTime(minted.expiresAt)}</span>
      </div>
      <CodeRow label="connect code" value={minted.code} />
      <CodeRow label="canvas-scoped MCP url" value={minted.mcpUrl} />
      <CodeRow label="Claude Code" value={`claude mcp add --transport http canvas "${minted.mcpUrl}"`} />
      <CodeRow
        label="Claude Desktop / Cursor"
        value={JSON.stringify({ mcpServers: { canvas: { type: "http", url: minted.mcpUrl } } }, null, 2)}
      />
      <p className="text-[11px] leading-relaxed text-indigo-100/70">
        Shown only now: the server keeps a hash of the code, not the code itself. Ask for a new one when this expires.
      </p>
    </section>
  );
}
