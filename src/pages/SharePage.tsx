import { Link } from "lucide-react";
import { shareTokenCanvasId } from "../../shared/tokens";
import { CanvasView } from "./CanvasView";

export function SharePage({ token }: { token: string }) {
  const canvasId = shareTokenCanvasId(token);

  if (!canvasId) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-6">
        <div className="max-w-sm text-center">
          <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-white/[0.06] text-zinc-300">
            <Link className="h-5 w-5" />
          </div>
          <h1 className="text-lg font-semibold tracking-tight text-white">This link is not valid</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">
            Share links look like <code className="font-mono text-zinc-300">/s/s1.c_…</code>. Check that you copied the
            whole link, or ask for a new one.
          </p>
          <a
            href="/"
            className="mt-5 inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.06] px-3.5 py-2 text-sm font-medium text-zinc-100 transition hover:bg-white/[0.1]"
          >
            Create your own canvas
          </a>
        </div>
      </div>
    );
  }

  return <CanvasView canvasId={canvasId} shareToken={token} mode="share" />;
}
