import { useMemo } from "react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Check } from "lucide-react";
import { NODE_W, layoutNodes } from "../lib/graphLayout";
import { cx } from "../lib/format";
import { fingerprintOf } from "../lib/useCanvasSession";
import type { Answer } from "../lib/useCanvasSession";
import type { EmitFn } from "./InteractiveBlocks";

import type { GraphBlockData } from "../lib/graphLayout";

type GraphBlock = GraphBlockData;
type GraphNode = GraphBlock["nodes"][number];

type NodeData = {
  nodeId: string;
  label: string;
  description?: string;
  kind?: string;
  status?: string;
  direction: "lr" | "tb";
  choices?: { id: string; label: string }[];
  answeredChoice?: string;
  answered: boolean;
  onChoose: (choiceId: string) => void;
  onPick: () => void;
};

type CanvasFlowNode = Node<NodeData, "canvas">;

const ACCENTS: Record<string, string> = {
  input: "border-l-emerald-400/70",
  output: "border-l-indigo-400/70",
  decision: "border-l-amber-400/70",
  note: "border-l-sky-400/70",
  default: "border-l-white/20",
};

function CanvasNodeView({ data }: NodeProps<CanvasFlowNode>) {
  const accent = ACCENTS[data.kind ?? "default"] ?? ACCENTS.default;
  return (
    <div
      className={cx(
        "rounded-xl border border-l-4 border-white/10 bg-zinc-900/95 px-3 py-2.5 text-left shadow-lg backdrop-blur",
        "shadow-[0_10px_30px_-12px_rgba(0,0,0,0.9)]",
        accent,
        data.status === "active" && "border-indigo-400/40 ring-1 ring-indigo-400/40",
        data.status === "done" && "border-emerald-400/30",
        data.status === "error" && "border-rose-400/40",
        data.answered && "opacity-90",
      )}
      style={{ width: NODE_W }}
      onClick={() => {
        if (!data.choices?.length) data.onPick();
      }}
    >
      <Handle
        type="target"
        position={data.direction === "tb" ? Position.Top : Position.Left}
        className="!h-1.5 !w-1.5 !border-0 !bg-zinc-600"
      />
      <div className="flex items-start gap-2">
        {data.status ? (
          <span
            className={cx(
              "mt-1.5 h-2 w-2 shrink-0 rounded-full",
              data.status === "active" && "animate-soft-pulse bg-indigo-400",
              data.status === "done" && "bg-emerald-400",
              data.status === "error" && "bg-rose-400",
              data.status === "idle" && "bg-zinc-600",
            )}
          />
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="text-[13px] leading-snug font-medium text-zinc-100">{data.label}</div>
          {data.description ? (
            <div className="mt-0.5 text-[11.5px] leading-snug text-zinc-400">{data.description}</div>
          ) : null}
        </div>
      </div>

      {data.choices?.length ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {data.choices.map((choice) => {
            const isAnswered = data.answeredChoice === choice.id;
            return (
              <button
                key={choice.id}
                type="button"
                disabled={data.answered}
                onClick={(event) => {
                  event.stopPropagation();
                  data.onChoose(choice.id);
                }}
                className={cx(
                  "rounded-md border px-2 py-1 text-[11px] font-medium transition",
                  isAnswered
                    ? "border-indigo-400/60 bg-indigo-500/20 text-indigo-100"
                    : "border-white/10 bg-white/[0.05] text-zinc-200 hover:border-indigo-400/40 hover:bg-white/[0.1]",
                  data.answered && !isAnswered && "opacity-40",
                )}
              >
                {isAnswered ? <Check className="mr-1 inline h-3 w-3" /> : null}
                {choice.label}
              </button>
            );
          })}
        </div>
      ) : null}

      <Handle
        type="source"
        position={data.direction === "tb" ? Position.Bottom : Position.Right}
        className="!h-1.5 !w-1.5 !border-0 !bg-zinc-600"
      />
    </div>
  );
}

const nodeTypes = { canvas: CanvasNodeView };

export function GraphBlockView({
  block,
  answer,
  emit,
}: {
  block: GraphBlock;
  answer?: Answer;
  emit: EmitFn;
}) {
  const emitName = block.emit ?? "action";
  const answeredNode =
    answer && typeof answer.data === "object" && answer.data !== null ? (answer.data as { node?: unknown }).node : undefined;
  const answeredChoice =
    answer && typeof answer.data === "object" && answer.data !== null ? (answer.data as { choice?: unknown }).choice : undefined;

  const { nodes, edges } = useMemo(() => {
    const positions = layoutNodes(block);
    const known = new Set(block.nodes.map((n) => n.id));
    const fingerprint = fingerprintOf(block);

    const emitFor = (node: GraphNode | undefined, data: Record<string, unknown>) => {
      emit(node?.emit ?? emitName, block.id, data, fingerprint);
    };

    const flowNodes: CanvasFlowNode[] = block.nodes.map((node) => ({
      id: node.id,
      type: "canvas",
      draggable: false,
      connectable: false,
      selectable: false,
      position: positions.get(node.id) ?? { x: 0, y: 0 },
      data: {
        nodeId: node.id,
        label: node.label,
        ...(node.description ? { description: node.description } : {}),
        ...(node.kind ? { kind: node.kind } : {}),
        ...(node.status ? { status: node.status } : {}),
        direction: block.layout ?? "lr",
        ...(node.choices ? { choices: node.choices } : {}),
        ...(typeof answeredChoice === "string" ? { answeredChoice } : {}),
        answered: Boolean(answer),
        onChoose: (choiceId: string) => emitFor(node, { node: node.id, choice: choiceId }),
        onPick: () => emitFor(node, { node: node.id }),
      } satisfies NodeData,
    }));

    const flowEdges: Edge[] = block.edges
      .filter((edge) => known.has(edge.from) && known.has(edge.to))
      .map((edge, index) => ({
        id: `edge-${index}-${edge.from}-${edge.to}`,
        source: edge.from,
        target: edge.to,
        type: "smoothstep",
        ...(edge.label ? { label: edge.label } : {}),
        animated: edge.style === "dashed",
        style: { stroke: "rgba(255,255,255,0.22)", strokeWidth: 1.5 },
        labelStyle: { fill: "#a1a1aa", fontSize: 11 },
        labelBgStyle: { fill: "#09090b" },
        labelBgPadding: [6, 3] as [number, number],
        labelBgBorderRadius: 4,
        markerEnd: { type: MarkerType.ArrowClosed, color: "rgba(255,255,255,0.3)", width: 16, height: 16 },
      }));

    return { nodes: flowNodes, edges: flowEdges };
  }, [block, answer, answeredChoice, emit, emitName]);

  return (
    <figure className="overflow-hidden rounded-2xl border border-white/10 bg-black/40">
      {block.title ? (
        <figcaption className="border-b border-white/[0.07] px-4 py-2.5 text-sm font-medium text-zinc-300">
          {block.title}
        </figcaption>
      ) : null}
      <div style={{ height: block.height ?? 440 }} className="[&_.react-flow\_\_controls]:!bottom-3 [&_.react-flow\_\_controls]:!left-3">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.25, maxZoom: 1 }}
          minZoom={0.2}
          maxZoom={1.6}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          proOptions={{ hideAttribution: false }}
          style={{ background: "transparent", colorScheme: "dark" }}
        >
          <Background gap={18} size={1} color="rgba(255,255,255,0.07)" />
          <Controls showInteractive={false} className="!rounded-lg !border-white/10 !bg-zinc-900/90 !shadow-lg" />
        </ReactFlow>
      </div>
      {block.caption ? <figcaption className="border-t border-white/[0.07] px-4 py-2 text-xs text-zinc-500">{block.caption}</figcaption> : null}
    </figure>
  );
}
