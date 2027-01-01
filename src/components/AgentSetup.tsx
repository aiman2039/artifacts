import { Bot, Terminal } from "lucide-react";
import { CodeRow } from "./ui";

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

/**
 * Instructions only — no button to press and nothing that can fail to connect.
 * The person connects once by email (the key lands in ~/.artifacts), then the
 * agent command hands this canvas to any MCP client. No secret is in the page:
 * the key stays in the CLI's home-dir file and is refreshed as needed.
 */
export function AgentSetup({ canvasId, origin }: { canvasId: string; origin: string }) {
  const connect = `npx -y artifacts connect --host ${origin}`;
  const mcp = `npx -y artifacts mcp --canvas ${canvasId}`;
  const claude = `claude mcp add artifacts -- ${mcp}`;
  const desktop = JSON.stringify(
    { mcpServers: { artifacts: { command: "npx", args: ["-y", "artifacts", "mcp", "--canvas", canvasId] } } },
    null,
    2,
  );

  return (
    <div className="space-y-5">
      <p className="text-sm leading-relaxed text-zinc-400">
        Connect once with your email — it takes a six-digit code and saves a key in{" "}
        <code className="font-mono text-zinc-300">~/.artifacts/credentials.json</code>. After that your agents can use
        Artifacts, including this canvas.
      </p>

      <section className="space-y-2">
        <h3 className="flex items-center gap-2 text-xs font-semibold tracking-wide text-zinc-300 uppercase">
          <Terminal className="h-3.5 w-3.5 text-indigo-300" /> 1 · Connect once
        </h3>
        <p className="text-xs leading-relaxed text-zinc-500">
          Paste this into your terminal (or ask your agent to run it). It emails you a code, registers the email, and
          saves your key — one time per machine.
        </p>
        <CodeRow label="connect this machine" value={connect} />
      </section>

      <section className="space-y-2">
        <h3 className="flex items-center gap-2 text-xs font-semibold tracking-wide text-zinc-300 uppercase">
          <Bot className="h-3.5 w-3.5 text-indigo-300" /> 2 · Give an agent this canvas
        </h3>
        <p className="text-xs leading-relaxed text-zinc-500">
          Paste one of these into your agent. The command reads your key from the home dir and refreshes it when
          needed, so the agent never holds a secret.
        </p>
        <CodeRow label="Claude Code" value={claude} />
        <CodeRow label="Claude Desktop / Cursor" value={desktop} />
        <CodeRow label="agent command" value={mcp} />
      </section>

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
        The key in your home dir is the refresh token; the CLI exchanges it for short-lived access tokens as needed. If
        you connect again with the same email, the old key stops working. Sharing gives other people a separate
        read-and-answer link that cannot edit.
      </p>
    </div>
  );
}
