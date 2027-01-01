import type { BlockOf } from "../../shared/blocks";

export type GraphBlockData = BlockOf<"graph">;
export type GraphNodeData = GraphBlockData["nodes"][number];

/** Node width is fixed so a column of cards lines up; height follows the content. */
export const NODE_W = 236;
export const GAP_X = 76;
export const GAP_Y = 26;

export function estimateHeight(node: GraphNodeData): number {
  let height = 56;
  if (node.description) height += 34;
  if (node.choices?.length) height += Math.ceil(node.choices.length / 2) * 30 + 10;
  return height;
}

/**
 * Where to put each node, without a layout engine.
 *
 * Longest-path layering: a node sits one layer to the right (or below) of the
 * furthest parent that reaches it. Cycles cannot break the layout — whatever is
 * left over stays in layer 0. This is deliberately simple: an agent writing a
 * flowchart gets a readable picture without positioning anything by hand.
 */
export function layoutNodes(block: GraphBlockData): Map<string, { x: number; y: number }> {
  const known = new Set(block.nodes.map((n) => n.id));
  const indegree = new Map<string, number>(block.nodes.map((n) => [n.id, 0]));
  const outgoing = new Map<string, string[]>(block.nodes.map((n) => [n.id, []]));

  for (const edge of block.edges) {
    if (!known.has(edge.from) || !known.has(edge.to) || edge.from === edge.to) continue;
    outgoing.get(edge.from)?.push(edge.to);
    indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1);
  }

  const layer = new Map<string, number>();
  const queue = block.nodes.filter((n) => (indegree.get(n.id) ?? 0) === 0).map((n) => n.id);
  while (queue.length > 0) {
    const id = queue.shift() as string;
    for (const next of outgoing.get(id) ?? []) {
      layer.set(next, Math.max(layer.get(next) ?? 0, (layer.get(id) ?? 0) + 1));
      const remaining = (indegree.get(next) ?? 1) - 1;
      indegree.set(next, remaining);
      if (remaining === 0) queue.push(next);
    }
  }

  const columns: string[][] = [];
  for (const node of block.nodes) {
    const index = layer.get(node.id) ?? 0;
    (columns[index] ??= []).push(node.id);
  }

  const byId = new Map(block.nodes.map((n) => [n.id, n]));
  const heightOf = (id: string) => estimateHeight(byId.get(id) as GraphNodeData);
  const positions = new Map<string, { x: number; y: number }>();

  if ((block.layout ?? "lr") === "lr") {
    columns.forEach((column, columnIndex) => {
      const total = column.reduce((sum, id) => sum + heightOf(id), 0) + GAP_Y * Math.max(0, column.length - 1);
      let y = -total / 2;
      for (const id of column) {
        positions.set(id, { x: columnIndex * (NODE_W + GAP_X), y });
        y += heightOf(id) + GAP_Y;
      }
    });
  } else {
    let rowY = 0;
    columns.forEach((column, columnIndex) => {
      const rowHeight = Math.max(...column.map(heightOf));
      const total = column.length * NODE_W + GAP_X * Math.max(0, column.length - 1);
      let x = -total / 2;
      for (const id of column) {
        positions.set(id, { x, y: rowY });
        x += NODE_W + GAP_X;
      }
      rowY += rowHeight + GAP_Y * 2;
    });
  }

  return positions;
}
