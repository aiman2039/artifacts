import { useState } from "react";
import { ArrowRight, Bot, Eye, Loader2, MousePointerClick, Server, Sparkles } from "lucide-react";
import { createCanvas } from "../lib/api";
import { navigate } from "../lib/router";
import { CodeRow } from "../components/ui";

const FEATURES = [
  {
    icon: <Bot className="h-4 w-4" />,
    title: "Your agent draws",
    body: "Any MCP client — Claude Code, Desktop, Cursor — or a plain curl. The canvas is the agent's output surface, not a chat log.",
  },
  {
    icon: <MousePointerClick className="h-4 w-4" />,
    title: "And it hears back",
    body: "Questions, forms and buttons on the canvas send answers back to the agent. It waits, you click, it continues.",
  },
  {
    icon: <Eye className="h-4 w-4" />,
    title: "Share without editing",
    body: "A private link for whoever you choose. They watch live and can answer — they cannot change or delete the canvas.",
  },
];

export function Landing() {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const start = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const canvas = await createCanvas();
      navigate(`/c/${canvas.id}#k=${canvas.key}`);
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "Could not create a canvas.");
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-[38rem] bg-[radial-gradient(60%_50%_at_50%_0%,rgba(99,102,241,0.16),transparent_70%)]" />

      <header className="relative mx-auto flex h-16 max-w-5xl items-center gap-3 px-6">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-indigo-300">
          <Sparkles className="h-4 w-4" />
        </div>
        <span className="text-sm font-semibold tracking-tight">Canvas</span>
        <a
          href="https://github.com"
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-zinc-300 transition hover:bg-white/[0.07]"
        >
          <Server className="h-3.5 w-3.5" /> Self-hosted
        </a>
      </header>

      <main className="relative mx-auto max-w-5xl px-6">
        <section className="pt-14 pb-16 sm:pt-20 sm:pb-24">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-xs text-zinc-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Free API and MCP · runs on your Cloudflare account
          </div>

          <h1 className="mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
            A canvas your agent can draw on,
            <span className="text-zinc-500"> and talk to you through.</span>
          </h1>

          <p className="mt-5 max-w-xl text-base leading-relaxed text-zinc-400">
            Your agent sends blocks — text, charts, diagrams, code, a question — and they appear live on a private page.
            You click. It gets the answer. Share the page with a link that lets people look and respond, never edit.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={start}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-3 text-sm font-semibold text-white shadow-[0_10px_40px_-12px_rgba(99,102,241,0.9)] transition hover:bg-indigo-400 disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              Create a canvas
              {busy ? null : <ArrowRight className="h-4 w-4" />}
            </button>
            <a
              href="#how"
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-5 py-3 text-sm font-medium text-zinc-200 transition hover:bg-white/[0.07]"
            >
              See how it connects
            </a>
          </div>

          {failure ? <p className="mt-4 text-sm text-rose-300">{failure}</p> : null}
          <p className="mt-4 text-xs text-zinc-500">
            No sign-up. Connect once with your email — the key stays in <code className="font-mono">~/.artifacts</code> on
            your machine.
          </p>
        </section>

        <section className="grid gap-4 pb-16 sm:grid-cols-3">
          {FEATURES.map((feature) => (
            <div key={feature.title} className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300">
                {feature.icon}
              </div>
              <h2 className="mt-4 text-sm font-semibold text-zinc-100">{feature.title}</h2>
              <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-400">{feature.body}</p>
            </div>
          ))}
        </section>

        <section id="how" className="scroll-mt-10 pb-24">
          <h2 className="text-2xl font-semibold tracking-tight">How it connects</h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-zinc-400">
            Connect once with your email, then give an agent this canvas. The canvas becomes a tool it can use:{" "}
            <code className="font-mono text-zinc-300">canvas_show</code>,{" "}
            <code className="font-mono text-zinc-300">canvas_ask</code>,{" "}
            <code className="font-mono text-zinc-300">canvas_wait</code>.
          </p>

          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <CodeRow label="1 · connect once (emails you a code)" value={`npx -y artifacts connect --host https://canvas.example.com`} />
            <CodeRow label="2 · add the agent" value={`claude mcp add artifacts -- \\\n  npx -y artifacts mcp --canvas c_…`} />
            <CodeRow
              className="sm:col-span-2"
              label="3 · ask for a page"
              value={`> draw me how our auth flow works\n\n⏺ canvas_show(...)  →  6 blocks live on your canvas`}
            />
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.02] p-5">
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-zinc-100">Ready when you are</h3>
              <p className="mt-1 text-[13px] text-zinc-400">One click, no sign-up, empty canvas waiting for your agent.</p>
            </div>
            <button
              type="button"
              onClick={start}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-400 disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Create a canvas
            </button>
          </div>
        </section>
      </main>

      <footer className="relative mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/[0.07] px-6 py-6 text-xs text-zinc-600">
        <span>Canvas — blocks, links and events on Cloudflare Workers and Durable Objects.</span>
      </footer>
    </div>
  );
}
