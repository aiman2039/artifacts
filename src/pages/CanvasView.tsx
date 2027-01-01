import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Loader2,
  Lock,
  PlugZap,
  RefreshCw,
  Share2,
  Sparkles,
  Trash2,
  Undo2,
  Wifi,
  WifiOff,
} from "lucide-react";
import type { CanvasDoc } from "../../shared/doc";
import { AgentSetup } from "../components/AgentSetup";
import { BlockRenderer } from "../components/BlockRenderer";
import { Button, CodeRow, IconButton, Overlay, Pill } from "../components/ui";
import { createShare, deleteCanvas, renameCanvas, revokeShare } from "../lib/api";
import { cx, relativeTime } from "../lib/format";
import { useCanvasSession } from "../lib/useCanvasSession";
import type { Connection } from "../lib/useCanvasSession";

type CanvasViewProps = {
  canvasId: string;
  canvasKey?: string | null;
  shareToken?: string | null;
  mode: "own" | "share";
};

export function CanvasView({ canvasId, canvasKey, shareToken, mode }: CanvasViewProps) {
  const { doc, role, connection, error, answers, emit, canUndo, undo } = useCanvasSession({
    canvasId,
    key: canvasKey ?? null,
    share: shareToken ?? null,
  });
  const [showAgent, setShowAgent] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const title = doc?.title ?? "Canvas";
  useEffect(() => {
    document.title = `${title} · Canvas`;
  }, [title]);

  const canEdit = mode === "own" && role === "edit";

  const undoLast = async () => {
    setUndoing(true);
    const failure = await undo();
    setUndoing(false);
    if (failure) {
      setNotice(failure);
      window.setTimeout(() => setNotice(null), 5000);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950">
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-zinc-950/80 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-2 px-4 sm:gap-3 sm:px-6">
          <a
            href="/"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-indigo-300 transition hover:bg-white/[0.08]"
            aria-label="Canvas home"
          >
            <Sparkles className="h-4 w-4" />
          </a>

          <div className="min-w-0 flex-1">
            <TitleEditor title={doc?.title ?? ""} editable={canEdit} onRename={(next) => canvasKey && renameCanvas(canvasId, canvasKey, next)} />
          </div>

          {doc?.status ? <StatusPill status={doc.status} /> : null}
          {mode === "share" ? (
            <Pill tone="neutral" className="hidden sm:inline-flex">
              Shared
            </Pill>
          ) : null}
          <ConnectionDot connection={connection} />

          {canEdit ? (
            <>
              {canUndo ? (
                <IconButton label="Undo the last change" onClick={undoLast} disabled={undoing}>
                  {undoing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />}
                </IconButton>
              ) : null}
              <IconButton label="Share this canvas" onClick={() => setShowShare(true)}>
                <Share2 className="h-4 w-4" />
              </IconButton>
              <IconButton label="Connect an agent" onClick={() => setShowAgent(true)}>
                <PlugZap className="h-4 w-4" />
              </IconButton>
            </>
          ) : null}
        </div>
      </header>

      {notice ? (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-rose-400/30 bg-rose-500/15 px-3.5 py-2 text-xs text-rose-100 shadow-lg backdrop-blur">
          {notice}
        </div>
      ) : null}

      <main className="canvas-surface min-h-[calc(100vh-3.5rem)]">
        <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
          <Body
            connection={connection}
            error={error}
            doc={doc}
            answers={answers}
            emit={emit}
            canEdit={canEdit}
            canvasId={canvasId}
            canvasKey={canvasKey ?? null}
            onOpenAgent={() => setShowAgent(true)}
          />
        </div>
      </main>

      <footer className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-10 text-[11px] text-zinc-600 sm:px-6">
        <span className="font-mono">{canvasId}</span>
        {doc ? <span>updated {relativeTime(doc.updatedAt)}</span> : null}
        <span className="ml-auto inline-flex items-center gap-1">
          <Lock className="h-3 w-3" />
          {mode === "own" ? "Private — the link with #k= is the key" : "Shared link — read and answer only"}
        </span>
      </footer>

      {canEdit && canvasKey ? (
        <Overlay open={showAgent} onClose={() => setShowAgent(false)} title="Connect an agent" subtitle="MCP and REST, ready to paste">
          <AgentSetup canvasId={canvasId} canvasKey={canvasKey} origin={window.location.origin} />
        </Overlay>
      ) : null}

      {canEdit && canvasKey ? (
        <ShareOverlay open={showShare} onClose={() => setShowShare(false)} canvasId={canvasId} canvasKey={canvasKey} />
      ) : null}
    </div>
  );
}

function Body({
  connection,
  error,
  doc,
  answers,
  emit,
  canEdit,
  canvasId,
  canvasKey,
  onOpenAgent,
}: {
  connection: Connection;
  error: string | null;
  doc: CanvasDoc | null;
  answers: ReturnType<typeof useCanvasSession>["answers"];
  emit: ReturnType<typeof useCanvasSession>["emit"];
  canEdit: boolean;
  canvasId: string;
  canvasKey: string | null;
  onOpenAgent: () => void;
}) {
  if (connection === "connecting") return <Skeleton />;

  if (connection === "private" || connection === "missing" || connection === "error") {
    const isPrivate = connection === "private";
    return (
      <Notice
        icon={isPrivate ? <Lock className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
        title={isPrivate ? "This canvas is private" : connection === "missing" ? "Canvas not found" : "Something went wrong"}
        body={
          error ??
          "Open the full link your agent gave you — the part after # is the key that unlocks it."
        }
        action={
          <a
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.06] px-3.5 py-2 text-sm font-medium text-zinc-100 transition hover:bg-white/[0.1]"
          >
            Create your own <ArrowUpRight className="h-4 w-4" />
          </a>
        }
      />
    );
  }

  if (!doc) return <Skeleton />;

  if (doc.blocks.length === 0) {
    return (
      <div className="rounded-3xl border border-dashed border-white/10 bg-white/[0.02] p-6 sm:p-8">
        <div className="mx-auto max-w-sm text-center">
          <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-300">
            <Sparkles className="h-5 w-5" />
          </div>
          <h2 className="text-lg font-semibold tracking-tight text-white">Nothing on this canvas yet</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">
            {canEdit
              ? "Connect your agent and it will start drawing here — live, in this tab."
              : "The agent has not drawn anything yet. It will appear here as soon as it does."}
          </p>
          {canEdit && canvasKey ? (
            <Button variant="primary" className="mt-4" onClick={onOpenAgent}>
              <PlugZap className="h-4 w-4" /> Connect an agent
            </Button>
          ) : (
            <div className="mt-5 inline-flex items-center gap-2 text-xs text-zinc-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> waiting for the agent
            </div>
          )}
        </div>
        {canEdit && canvasKey ? (
          <div className="mt-7 border-t border-white/[0.07] pt-6 text-left">
            <AgentSetup canvasId={canvasId} canvasKey={canvasKey} origin={window.location.origin} />
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {doc.blocks.map((block) => (
        <BlockRenderer key={block.id} block={block} answer={answers[block.id]} emit={emit} />
      ))}
      {doc.status?.state === "working" ? <WorkingLine message={doc.status.message} /> : null}
    </div>
  );
}

function WorkingLine({ message }: { message?: string }) {
  return (
    <div className="flex items-center gap-2.5 text-sm text-zinc-400">
      <Loader2 className="h-4 w-4 animate-spin text-indigo-300" />
      {message ?? "Your agent is working…"}
    </div>
  );
}

function Skeleton() {
  return (
    <div className="space-y-5">
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="h-24 animate-pulse rounded-2xl border border-white/[0.06] bg-white/[0.02]"
          style={{ animationDelay: `${i * 120}ms` }}
        />
      ))}
    </div>
  );
}

function Notice({ icon, title, body, action }: { icon: React.ReactNode; title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="rounded-3xl border border-white/10 bg-white/[0.02] p-8 text-center">
      <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-white/[0.06] text-zinc-300">
        {icon}
      </div>
      <h2 className="text-lg font-semibold tracking-tight text-white">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-sm text-sm leading-relaxed text-zinc-400">{body}</p>
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
    </div>
  );
}

function ConnectionDot({ connection }: { connection: Connection }) {
  const isLive = connection === "live";
  const isReconnecting = connection === "reconnecting";
  return (
    <div
      className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium"
      title={isLive ? "Live — updates arrive as your agent writes" : isReconnecting ? "Reconnecting…" : connection}
    >
      {isLive ? (
        <Wifi className="h-3 w-3 text-emerald-400" />
      ) : isReconnecting ? (
        <RefreshCw className="h-3 w-3 animate-spin text-amber-300" />
      ) : (
        <WifiOff className="h-3 w-3 text-zinc-500" />
      )}
      <span className={cx("hidden sm:inline", isLive ? "text-emerald-300" : isReconnecting ? "text-amber-200" : "text-zinc-500")}>
        {isLive ? "Live" : isReconnecting ? "Reconnecting" : connection === "connecting" ? "Connecting" : "Offline"}
      </span>
    </div>
  );
}

function StatusPill({ status }: { status: NonNullable<CanvasDoc["status"]> }) {
  if (status.state === "working") {
    return (
      <Pill tone="accent" className="relative overflow-hidden">
        <Loader2 className="h-3 w-3 animate-spin" />
        <span className="hidden sm:inline">{status.message ?? "Working"}</span>
      </Pill>
    );
  }
  if (status.state === "error") {
    return (
      <Pill tone="danger">
        <AlertTriangle className="h-3 w-3" />
        <span className="hidden sm:inline">{status.message ?? "Error"}</span>
      </Pill>
    );
  }
  return null;
}

function TitleEditor({ title, editable, onRename }: { title: string; editable: boolean; onRename: (title: string) => void }) {
  const [value, setValue] = useState(title);
  useEffect(() => setValue(title), [title]);

  if (!editable) {
    return <h1 className="truncate text-sm font-medium text-zinc-100">{title || "Canvas"}</h1>;
  }

  const commit = () => {
    const next = value.trim();
    if (next && next !== title) onRename(next);
    else setValue(title);
  };

  return (
    <input
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setValue(title);
          event.currentTarget.blur();
        }
      }}
      placeholder="Untitled canvas"
      aria-label="Canvas title"
      className="w-full truncate rounded-md border border-transparent bg-transparent px-1.5 py-1 text-sm font-medium text-zinc-100 transition outline-none hover:border-white/10 focus:border-indigo-400/50 focus:bg-black/40"
    />
  );
}

function ShareOverlay({
  open,
  onClose,
  canvasId,
  canvasKey,
}: {
  open: boolean;
  onClose: () => void;
  canvasId: string;
  canvasKey: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const share = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const response = await createShare(canvasId, canvasKey);
      setUrl(response.url);
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "Could not create a share link.");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    setBusy(true);
    setFailure(null);
    try {
      await revokeShare(canvasId, canvasKey);
      setUrl(null);
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "Could not revoke the link.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await deleteCanvas(canvasId, canvasKey);
      window.location.href = "/";
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "Could not delete the canvas.");
      setBusy(false);
    }
  };

  return (
    <Overlay open={open} onClose={onClose} title="Share" subtitle="A link that can watch and answer, never edit">
      <div className="space-y-5">
        {url ? (
          <>
            <CodeRow label="share link" value={url} />
            <p className="text-xs leading-relaxed text-zinc-500">
              Anyone with this link sees the canvas live and can answer questions and press buttons — their answers come
              back to your agent. They cannot change what is on the canvas. Revoke it and the link dies immediately.
            </p>
            <Button variant="danger" onClick={revoke} disabled={busy}>
              <Trash2 className="h-4 w-4" /> Revoke link
            </Button>
          </>
        ) : (
          <>
            <p className="text-sm leading-relaxed text-zinc-400">
              Sharing creates a read-and-answer link for this canvas. It does not expose your key, so they cannot draw on
              it or delete it.
            </p>
            <Button variant="primary" onClick={share} disabled={busy}>
              {busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
              Create share link
            </Button>
          </>
        )}

        {failure ? <p className="text-xs text-rose-300">{failure}</p> : null}

        <div className="border-t border-white/[0.07] pt-5">
          {confirmDelete ? (
            <div className="space-y-3">
              <p className="text-sm text-zinc-300">Delete this canvas and everything on it? This cannot be undone.</p>
              <div className="flex gap-2">
                <Button variant="danger" onClick={remove} disabled={busy}>
                  Delete permanently
                </Button>
                <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="h-4 w-4" /> Delete this canvas
            </Button>
          )}
        </div>
      </div>
    </Overlay>
  );
}
