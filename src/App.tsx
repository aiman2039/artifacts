import { Compass } from "lucide-react";
import { useRoute } from "./lib/router";
import { CanvasPage } from "./pages/CanvasPage";
import { Landing } from "./pages/Landing";
import { SharePage } from "./pages/SharePage";

export function App() {
  const route = useRoute();

  switch (route.name) {
    case "home":
      return <Landing />;
    case "canvas":
      return <CanvasPage canvasId={route.id} />;
    case "share":
      return <SharePage token={route.token} />;
    default:
      return (
        <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-6">
          <div className="max-w-sm text-center">
            <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-white/[0.06] text-zinc-300">
              <Compass className="h-5 w-5" />
            </div>
            <h1 className="text-lg font-semibold tracking-tight text-white">Nothing here</h1>
            <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">
              That page does not exist. Canvas links look like <code className="font-mono text-zinc-300">/c/c_…</code>.
            </p>
            <a
              href="/"
              className="mt-5 inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.06] px-3.5 py-2 text-sm font-medium text-zinc-100 transition hover:bg-white/[0.1]"
            >
              Go home
            </a>
          </div>
        </div>
      );
  }
}
