import { useEffect, useMemo, useRef, useState } from "react";
import { Frame } from "lucide-react";
import type { BlockOf } from "../../shared/blocks";
import { injectBridge, isIframeMessage } from "../../shared/bridge";
import { fingerprintOf } from "../lib/useCanvasSession";
import type { EmitFn } from "./InteractiveBlocks";

const MIN_HEIGHT = 80;
const MAX_HEIGHT = 8000;

/**
 * The escape hatch: arbitrary HTML from the agent, in an iframe with an opaque
 * origin (no allow-same-origin), so it cannot read our storage or cookies. The
 * injected bridge gives it two abilities back: resize, and emit an event.
 */
export function HtmlBlock({ block, emit }: { block: BlockOf<"html">; emit: EmitFn }) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(() => Math.max(MIN_HEIGHT, block.height ?? 360));
  const autoHeight = block.autoHeight ?? true;
  const srcDoc = useMemo(() => injectBridge(block.html), [block.html]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return;
      const data: unknown = event.data;
      if (!isIframeMessage(data)) return;
      if (data.t === "resize" && autoHeight) {
        const next = Math.round(Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, data.h)));
        setHeight((prev) => (Math.abs(prev - next) > 4 ? next : prev));
      } else if (data.t === "emit") {
        emit(data.name, block.id, data.data ?? null, fingerprintOf(block));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [block, autoHeight, emit]);

  return (
    <figure className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.02]">
      <div className="flex items-center gap-2 border-b border-white/[0.07] bg-white/[0.02] px-3.5 py-2">
        <Frame className="h-3.5 w-3.5 text-zinc-500" />
        <span className="truncate text-xs text-zinc-400">{block.title ?? "Embedded HTML"}</span>
        <span className="ml-auto shrink-0 rounded-full border border-white/10 px-2 py-0.5 text-[10px] text-zinc-500">
          sandboxed
        </span>
      </div>
      <iframe
        ref={frameRef}
        title={block.title ?? "Canvas HTML block"}
        srcDoc={srcDoc}
        sandbox="allow-scripts allow-forms allow-popups allow-modals"
        className="block w-full border-0 bg-white"
        style={{ height }}
      />
    </figure>
  );
}
