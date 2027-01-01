import { describe, expect, it } from "vitest";
import { GAP_X, NODE_W, layoutNodes } from "./graphLayout";
import type { GraphBlockData } from "./graphLayout";

const node = (id: string, extra: Partial<GraphBlockData["nodes"][number]> = {}) => ({ id, label: id, ...extra });

const block = (nodes: GraphBlockData["nodes"], edges: GraphBlockData["edges"], layout?: "lr" | "tb"): GraphBlockData => ({
  id: "g",
  type: "graph",
  nodes,
  edges,
  ...(layout ? { layout } : {}),
});

describe("layoutNodes", () => {
  it("puts a parent to the left of its child", () => {
    const positions = layoutNodes(block([node("a"), node("b")], [{ from: "a", to: "b" }]));
    expect(positions.get("a")!.x).toBe(0);
    expect(positions.get("b")!.x).toBe(NODE_W + GAP_X);
    expect(positions.get("b")!.x).toBeGreaterThan(positions.get("a")!.x);
  });

  it("uses the longest path, not the shortest", () => {
    // a -> b -> c and a -> c: c must sit after b, not beside a.
    const positions = layoutNodes(
      block([node("a"), node("b"), node("c")], [{ from: "a", to: "c" }, { from: "a", to: "b" }, { from: "b", to: "c" }]),
    );
    expect(positions.get("c")!.x).toBe(2 * (NODE_W + GAP_X));
  });

  it("stacks siblings in a column without overlapping", () => {
    const positions = layoutNodes(block([node("a"), node("b"), node("c")], [{ from: "a", to: "b" }, { from: "a", to: "c" }]));
    const b = positions.get("b")!;
    const c = positions.get("c")!;
    expect(b.x).toBe(c.x);
    expect(c.y).toBeGreaterThan(b.y);
    expect(c.y - b.y).toBeGreaterThanOrEqual(56);
  });

  it("puts a gap after a node, and gives taller nodes more room", () => {
    const tall = node("c", { description: "with a line", choices: [{ id: "x", label: "go" }, { id: "y", label: "stop" }] });
    const positions = layoutNodes(
      block([node("a"), node("b"), tall, node("d")], [{ from: "a", to: "b" }, { from: "a", to: "c" }, { from: "a", to: "d" }]),
    );
    const b = positions.get("b")!;
    const c = positions.get("c")!;
    const d = positions.get("d")!;
    // A plain node is 56 tall, so its sibling starts one gap below that.
    expect(c.y - b.y).toBe(56 + 26);
    // c carries a description and two choices, so d is pushed further down.
    expect(d.y - c.y).toBeGreaterThan(100);
  });

  it("places every node exactly once, even with cycles and dangling edges", () => {
    const nodes = [node("a"), node("b"), node("c"), node("d")];
    const edges = [
      { from: "a", to: "b" },
      { from: "b", to: "c" },
      { from: "c", to: "a" }, // cycle
      { from: "c", to: "ghost" }, // unknown target
      { from: "ghost", to: "d" }, // unknown source
      { from: "a", to: "a" }, // self loop
    ];
    const positions = layoutNodes(block(nodes, edges));
    expect(positions.size).toBe(4);
    for (const n of nodes) expect(positions.get(n.id)).toBeDefined();
    // The cycle does not send anything to infinity.
    expect(Math.abs(positions.get("a")!.x)).toBeLessThanOrEqual(2 * (NODE_W + GAP_X));
    // d has no incoming edge from a known node, so it starts in layer 0.
    expect(positions.get("d")!.x).toBe(0);
  });

  it("stacks layers vertically in tb layout and centres each row", () => {
    const positions = layoutNodes(block([node("a"), node("b"), node("c")], [{ from: "a", to: "c" }, { from: "b", to: "c" }], "tb"));
    const a = positions.get("a")!;
    const b = positions.get("b")!;
    const c = positions.get("c")!;
    expect(a.y).toBe(0);
    expect(b.y).toBe(0);
    expect(c.y).toBeGreaterThan(a.y);
    expect(a.x).not.toBe(b.x);
    // The single node in row 2 is centred between a and b.
    expect(c.x).toBeCloseTo((a.x + b.x) / 2, 5);
  });
});
